/**
 * M3c — private-community sealed records (D39) + minimal-share helpers.
 *
 * A record authored inside a private community is sealed into a
 * `private-envelope`: the plaintext {data, previousCid, vectorClock, ts}
 * is encrypted with a per-community-per-epoch XChaCha20-Poly1305 content
 * key. Envelopes are ciphertext — any node may hold and forward them
 * (D39), and only members holding a `community-key` wrap can open them.
 *
 * Key wrapping: the community content key is sealed independently per
 * member device with an EPHEMERAL secp256k1 ECDH wrap —
 *   shared = sha256(secp256k1.getSharedSecret(ephPriv, memberPub))
 *   wrappedKey = XChaCha20-Poly1305(shared, wrapNonce, aad=accountId)(contentKey)
 * The wrap is self-contained ({ephPub, wrapNonce, wrappedKey}): the member
 * recomputes the shared secret with its own device private key. Device
 * public keys are recovered from the EIP-191 signature of any record the
 * device signed (recoverSignerPubKey below) — sigchains store only
 * addresses, so the record itself is the key-transport proof.
 *
 * Disclosed per D39 (repeated here so it is never "discovered" later):
 *  - metadata stays visible: that a private group exists, its member
 *    accountIds (the wraps list), record count, sizes and timing;
 *  - a compromised or removed member's key decrypts all history sealed
 *    under epochs that member could read — forward secrecy ends at
 *    epoch rotation only;
 *  - from 0.1.7 (T-019), envelopes sealing protocol records (vote tokens,
 *    tally shares, stage polls) carry a cleartext `duty: true` marker, so
 *    anyone holding them can tell protocol traffic from member posts.
 */
import { xchacha20poly1305 } from '@noble/ciphers/chacha';
import { secp256k1 } from '@noble/curves/secp256k1';
import { sha256 } from '@noble/hashes/sha256';
import { keccak_256 } from '@noble/hashes/sha3';
import { bytesToHex, hexToBytes, randomBytes, utf8ToBytes, bytesToUtf8 } from '@noble/hashes/utils';
import { hashMessage, recoverPublicKey } from 'viem';
import type { SignedObject } from '../../hybrid/storage/types';
import { cryptoCache } from './crypto-cache';

// Pure results memoized on the exact input bytes — backlog replays and
// repeated verdicts would otherwise re-pay an ECDH/recovery per record.
const signerMemo = cryptoCache<string | null>();
// Holds unwrapped content keys — secret material: keyed on the hash of
// the member private key, never the key itself, and cleared on lock.
const unwrapMemo = cryptoCache<string | null>();

/** Drop every cache whose keys or values are secret material (the
 *  unwrap memo holds content-key hex keyed by the member's private
 *  key hash). Called from the device-lock hooks so locking a node
 *  leaves no private keys or plaintext content keys in memory. */
export function clearSecretCaches(): void {
  unwrapMemo.clear();
}

/** Test-only: entries in the secret unwrap memo. */
export function secretCacheSize(): number {
  return unwrapMemo.size;
}

/* ---------------------------- content keys ---------------------------- */

export const CONTENT_KEY_HEX = /^[0-9a-fA-F]{64}$/;
const HEX = /^[0-9a-fA-F]+$/;

/** Random 32-byte content key, hex. */
export function generateContentKey(): string {
  return bytesToHex(randomBytes(32));
}

export interface SealedPayload {
  /** inner record data (the plaintext record that never touches disk) */
  d: Record<string, any>;
  /** previousCid of the inner version chain (an envelope cid) */
  p: string | null;
  /** vectorClock of the inner version */
  v: Record<string, number>;
  /** inner logical timestamp (ms) — timing is disclosed anyway (D39) */
  ts: number;
  /** inner record signature + signer address + cid — members verify
   *  authorship of the sealed record itself, not just the envelope. */
  s?: string;
  pk?: string;
  c?: string;
}

/** AAD binds the ciphertext to its community+epoch — header tampering
 *  fails decryption instead of silently re-keying a record. */
function aad(communityId: string, epoch: number): Uint8Array {
  return utf8ToBytes(JSON.stringify({ communityId, epoch }));
}

/** Seal an inner record. Returns the envelope's {nonce, ciphertext} (hex). */
export function sealPayload(
  contentKeyHex: string,
  communityId: string,
  epoch: number,
  payload: SealedPayload,
): { nonce: string; ciphertext: string } {
  const nonce = randomBytes(24);
  const ct = xchacha20poly1305(hexToBytes(contentKeyHex), nonce, aad(communityId, epoch))
    .encrypt(utf8ToBytes(JSON.stringify(payload)));
  return { nonce: bytesToHex(nonce), ciphertext: bytesToHex(ct) };
}

/** Open an envelope's {nonce, ciphertext}. Null on wrong key/tamper. */
export function openPayload(
  contentKeyHex: string,
  envelope: { communityId: string; epoch: number; nonce: string; ciphertext: string },
): SealedPayload | null {
  try {
    const pt = xchacha20poly1305(
      hexToBytes(contentKeyHex), hexToBytes(envelope.nonce),
      aad(envelope.communityId, envelope.epoch),
    ).decrypt(hexToBytes(envelope.ciphertext));
    const parsed = JSON.parse(bytesToUtf8(pt));
    if (typeof parsed?.d !== 'object' || parsed.d === null) return null;
    return parsed as SealedPayload;
  } catch {
    return null;
  }
}

/* ------------------------------ key wrap ------------------------------ */

export interface KeyWrap {
  /** member account this wrap targets */
  accountId: string;
  /** ephemeral secp256k1 public key (uncompressed SEC1 hex, no 0x) */
  ephPub: string;
  /** XChaCha20 nonce, 24-byte hex */
  wrapNonce: string;
  /** sealed content key, hex */
  wrappedKey: string;
}

function sharedKey(privHex: string, pubHex: string): Uint8Array {
  const priv = hexToBytes(privHex.replace(/^0x/, ''));
  const shared = secp256k1.getSharedSecret(priv, pubHex.replace(/^0x/, ''), true);
  return sha256(shared);
}

/** Ethereum address (lowercase 0x…) of a SEC1 public key — used to match
 *  a recovered signer pubkey against sigchain device addresses. */
export function pubKeyToAddress(pubHex: string): string {
  const raw = secp256k1.ProjectivePoint.fromHex(pubHex.replace(/^0x/, '')).toRawBytes(false);
  return `0x${bytesToHex(keccak_256(raw.slice(1)).slice(-20))}`;
}

/**
 * Seal `contentKeyHex` to a member device's secp256k1 public key.
 * `memberPubHex` is a 33- or 65-byte SEC1 pubkey hex (0x02/0x03/0x04…),
 * recovered via recoverSignerPubKey.
 */
export function wrapContentKey(
  accountId: string,
  memberPubHex: string,
  contentKeyHex: string,
): KeyWrap {
  const ephPriv = randomBytes(32);
  const ephPub = bytesToHex(secp256k1.getPublicKey(ephPriv, false));
  const nonce = randomBytes(24);
  const key = sharedKey(bytesToHex(ephPriv), memberPubHex);
  const ct = xchacha20poly1305(key, nonce, utf8ToBytes(accountId))
    .encrypt(hexToBytes(contentKeyHex));
  return { accountId, ephPub, wrapNonce: bytesToHex(nonce), wrappedKey: bytesToHex(ct) };
}

/** Unwrap a content key with the member's device private key.
 *  Null when this wrap is not for us (or tampered). */
export function unwrapContentKey(
  memberPrivHex: string,
  accountId: string,
  wrap: KeyWrap,
): string | null {
  const privHash = bytesToHex(sha256(utf8ToBytes(memberPrivHex)));
  const key = `unwrap|${privHash}|${accountId}|${wrap.ephPub}|${wrap.wrapNonce}|${wrap.wrappedKey}`;
  const hit = unwrapMemo.get(key);
  if (hit !== undefined) return hit;
  const hex = unwrapContentKeyInner(memberPrivHex, accountId, wrap);
  unwrapMemo.set(key, hex);
  return hex;
}

function unwrapContentKeyInner(
  memberPrivHex: string,
  accountId: string,
  wrap: KeyWrap,
): string | null {
  try {
    const key = sharedKey(memberPrivHex, wrap.ephPub);
    const pt = xchacha20poly1305(key, hexToBytes(wrap.wrapNonce), utf8ToBytes(accountId))
      .decrypt(hexToBytes(wrap.wrappedKey));
    const hex = bytesToHex(pt);
    return CONTENT_KEY_HEX.test(hex) ? hex : null;
  } catch {
    return null;
  }
}

/* ------------------------ signer pubkey recovery ----------------------- */

/**
 * Recover the full secp256k1 public key (uncompressed 0x04… hex) that
 * signed a SignedObject — the EIP-191 signature over the same
 * JSON.stringify preimage CryptoUtilsViem.signData used. Returns null on
 * any mismatch; the caller MUST still check the recovered key's address
 * against the object's claimed publicKey (it matches by construction of
 * the check in hybrid crypto — done here too for standalone use).
 */
export async function recoverSignerPubKey(obj: SignedObject<any>): Promise<string | null> {
  // The recovered pubkey is a pure function of the signed preimage +
  // signature; key on both so a tampered signature under a cached cid
  // still misses the cache.
  const key = `sig|${obj.cid}|${obj.signature}`;
  const hit = signerMemo.get(key);
  if (hit !== undefined) return hit;
  const pub = await recoverSignerPubKeyInner(obj);
  signerMemo.set(key, pub);
  return pub;
}

async function recoverSignerPubKeyInner(obj: SignedObject<any>): Promise<string | null> {
  try {
    const preimage = {
      data: obj.data,
      publicKey: obj.publicKey,
      timestamp: obj.timestamp,
      vectorClock: obj.vectorClock ?? {},
      previousCid: obj.previousCid,
      cid: obj.cid,
    };
    const hash = hashMessage(JSON.stringify(preimage));
    const pub = await recoverPublicKey({ hash, signature: obj.signature as `0x${string}` });
    return pub;
  } catch {
    return null;
  }
}

/* ----------------------------- share split ---------------------------- */

/** D31 minimal-share modulus: a node holds ~1/SHARE_MOD of foreign
 *  public records (alpha value 4). DEMOS_SHARE_MOD overrides it (proof
 *  tests pin 1 → every share matches); absent/invalid → 4. */
export const SHARE_MOD: number = (() => {
  const v = typeof process !== 'undefined' ? Number(process.env?.DEMOS_SHARE_MOD) : NaN;
  return Number.isInteger(v) && v >= 1 ? v : 4;
})();

/** FNV-1a 32-bit — deterministic across JS engines, no deps. */
export function fnv1a32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Deterministic share index 0..SHARE_MOD-1 from a node's did:ethr
 *  address — any node computes the same index for a peer it knows. */
export function shareIndex(nodeDid: string): number {
  return fnv1a32(String(nodeDid).toLowerCase()) % SHARE_MOD;
}

/** Whether a foreign record (by cid) belongs to `idx`'s share. */
export function inShare(cid: string, idx: number): boolean {
  return fnv1a32(cid) % SHARE_MOD === idx;
}

/** ADR 085: overlapping shares by group. Every record of one group falls in
 *  the same share, so the devices holding that share keep the group whole
 *  and anyone can tell, from a device's network DID, whether it holds it. */
export function groupShare(communityId: string): number {
  return fnv1a32(`group:${communityId}`) % SHARE_MOD;
}
