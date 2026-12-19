/**
 * M4b-4 multi-hop ballot relay (ADR 037): onion encryption for
 * anon-ballot / anon-reveal submission. Each record travels ≥2 relay
 * hops before any node stores or serves it, so a directly connected
 * peer cannot tell that the anonymous record originated on the voter's
 * device.
 *
 * Wire format (per layer):
 *   { v:1, eph, nonce, ct }
 *     eph   — ephemeral secp256k1 public key (compressed SEC1 hex)
 *     nonce — 24-byte XChaCha20 nonce (hex)
 *     ct    — XChaCha20-Poly1305 ciphertext (base64 — hex would double
 *             the padded payload past the 64 KiB body cap)
 *   key = HKDF-SHA256(ECDH(eph, hopPub), salt=ephPub, info='demos-relay-v1')
 *
 * Layer plaintext:
 *   { v:1, exp:<ms>, next?: { origin, did }, inner?: OnionMsg,
 *     deliver?: SignedObject, pad?: string }
 * Exactly one of (next+inner) / deliver. A hop peeling {next, inner}
 * forwards `inner` to next.origin; {deliver} is the exit's record.
 *
 * Size: the innermost plaintext is padded so its JSON encoding fills
 * whole PAYLOAD_BUCKET-byte buckets; outer layers add constant overhead,
 * so a message at a given hop position has the same wire size whatever
 * the ballot.
 */
import { xchacha20poly1305 } from '@noble/ciphers/chacha';
import { secp256k1 } from '@noble/curves/secp256k1';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes, randomBytes, utf8ToBytes } from '@noble/hashes/utils';
import { bytesToBase64, base64ToBytes } from '../identity/link';
import type { SignedObject } from '../../hybrid/storage/types';

export const RELAY_INFO = 'demos-relay-v1';
/** Innermost plaintext encoding is a multiple of this many bytes. */
export const PAYLOAD_BUCKET = 16384;
/** Hard cap on a wire message the endpoint accepts. */
export const MAX_WIRE_BYTES = 64 * 1024;

export interface RelayHop { did: string; publicKey: string; origin: string }

export interface OnionMsg { v: 1; eph: string; nonce: string; ct: string }

interface LayerPlain {
  v: 1;
  exp: number;
  next?: { origin: string; did: string };
  inner?: OnionMsg;
  deliver?: SignedObject<any>;
  pad?: string;
}

const enc = new TextEncoder();

function layerKey(ephPub: Uint8Array, shared: Uint8Array): Uint8Array {
  return hkdf(sha256, shared, ephPub, utf8ToBytes(RELAY_INFO), 32);
}

/** secp256k1 public key (compressed SEC1 hex) for a node private key —
 *  what /api/relay/key advertises. */
export function relayPubKey(privHex: string): string {
  return bytesToHex(secp256k1.getPublicKey(hexToBytes(privHex.replace(/^0x/, '')), true));
}

function seal(plain: LayerPlain, hopPubHex: string): OnionMsg {
  const ephPriv = randomBytes(32);
  const ephPub = secp256k1.getPublicKey(ephPriv, true);
  const shared = secp256k1.getSharedSecret(ephPriv, hexToBytes(hopPubHex.replace(/^0x/, '')), true);
  const key = layerKey(ephPub, shared);
  const nonce = randomBytes(24);
  const ct = xchacha20poly1305(key, nonce).encrypt(enc.encode(JSON.stringify(plain)));
  return { v: 1, eph: bytesToHex(ephPub), nonce: bytesToHex(nonce), ct: bytesToBase64(ct) };
}

/** Pad a plaintext's JSON encoding to a whole number of PAYLOAD_BUCKET
 *  bytes by growing the `pad` string field. */
function padToBucket(plain: LayerPlain): LayerPlain {
  const base = enc.encode(JSON.stringify(plain)).length;
  const bucket = Math.max(PAYLOAD_BUCKET, Math.ceil(base / PAYLOAD_BUCKET) * PAYLOAD_BUCKET);
  return { ...plain, pad: '0'.repeat(bucket - base) };
}

/** Hour granularity for layer expiries — see buildOnion. */
const HOUR = 3600_000;

/**
 * Wrap `record` in `route.length` onion layers, outermost first:
 * the returned message is POSTed to route[0]; each hop peels one layer
 * and forwards the inner message to `next.origin`.
 *
 * Each layer's expiry is coarse — the whole-hour boundary ≥ 6h out for
 * the outermost layer, +1h per layer inward — so two hops (or anyone
 * holding two layers) cannot correlate them by a shared timestamp.
 */
export function buildOnion(
  record: SignedObject<any>, route: RelayHop[], now = Date.now(),
): OnionMsg {
  if (!route.length) throw new Error('empty relay route');
  // Innermost layer: the deliver payload, padded to whole buckets.
  const innerExp = Math.ceil((now + 6 * HOUR) / HOUR) * HOUR + (route.length - 1) * HOUR;
  let msg = seal(padToBucket({ v: 1, exp: innerExp, deliver: record }),
    route[route.length - 1].publicKey);
  // Outer layers, innermost-last: hop i peels to {next: route[i+1], inner}.
  for (let i = route.length - 2; i >= 0; i--) {
    const exp = Math.ceil((now + 6 * HOUR) / HOUR) * HOUR + i * HOUR;
    msg = seal({
      v: 1, exp,
      next: { origin: route[i + 1].origin, did: route[i + 1].did },
      inner: msg,
    }, route[i].publicKey);
  }
  return msg;
}

export type PeelResult =
  | { next: { origin: string; did: string }; inner: OnionMsg }
  | { deliver: SignedObject<any> };

/** Peel one layer with this node's private key. Throws on a wrong key,
 *  tampering, malformed layer, or expiry. */
export function peelOnion(msg: OnionMsg, nodePrivHex: string, now = Date.now()): PeelResult {
  if (msg?.v !== 1 || typeof msg.eph !== 'string' ||
      typeof msg.nonce !== 'string' || typeof msg.ct !== 'string') {
    throw new Error('malformed-onion');
  }
  const shared = secp256k1.getSharedSecret(
    hexToBytes(nodePrivHex.replace(/^0x/, '')), hexToBytes(msg.eph), true);
  const key = layerKey(hexToBytes(msg.eph), shared);
  const pt = xchacha20poly1305(key, hexToBytes(msg.nonce)).decrypt(base64ToBytes(msg.ct));
  const plain = JSON.parse(new TextDecoder().decode(pt)) as LayerPlain;
  if (plain?.v !== 1) throw new Error('bad-layer');
  if (typeof plain.exp !== 'number' || now > plain.exp) throw new Error('expired-layer');
  if (plain.deliver && !plain.next && !plain.inner) {
    if (typeof plain.deliver !== 'object' || plain.deliver === null) throw new Error('bad-deliver');
    return { deliver: plain.deliver };
  }
  if (plain.next && plain.inner && !plain.deliver) {
    if (typeof plain.next.origin !== 'string' || typeof plain.next.did !== 'string' ||
        plain.inner?.v !== 1) throw new Error('bad-next');
    return { next: { origin: plain.next.origin, did: plain.next.did }, inner: plain.inner };
  }
  throw new Error('bad-layer');
}
