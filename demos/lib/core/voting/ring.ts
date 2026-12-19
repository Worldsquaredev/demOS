/** @jest-environment node — pure TS, Node + Hermes. ADR 046: linkable
 *  ring signatures (LSAG) over secp256k1 for the built-in global polls.
 *
 *  Each answer is signed as "one of these N poll-key holders" without
 *  revealing which. The linkability tag I = x·H_p is stable for a signer
 *  per poll, so a re-answer REPLACES the earlier one at tally time.
 *
 *  Encodings: compressed points (33-byte hex, no 0x), scalars 32-byte
 *  big-endian hex and must be < n — non-canonical encodings rejected.
 */
import { secp256k1, hashToCurve } from '@noble/curves/secp256k1';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes, randomBytes, utf8ToBytes } from '@noble/hashes/utils';
import { canonicalJson } from '../identity/link';
import { cryptoCache } from '../records/crypto-cache';

// Pure verify memoized on the exact argument bytes — replays would
// otherwise re-pay the scalar multiplications per pass.
const ringMemo = cryptoCache<boolean>();

export type RingPoint = InstanceType<typeof secp256k1.ProjectivePoint>;

const Point = secp256k1.ProjectivePoint;
const BASE = Point.BASE;
const ZERO = BigInt(0), EIGHT = BigInt(8), FF = BigInt(0xff);
const n = secp256k1.CURVE.n;

const TAG_DST = 'demos-gpoll-tag-v1';
const LSAG_DST = 'demos-gpoll-lsag-v1';
const HEX64 = /^[0-9a-fA-F]{64}$/;
/** Canonical SEC1 encoding: lowercase compressed point, 33 bytes.
 *  One encoding per point — anything else (uppercase, uncompressed,
 *  hybrid) is rejected so a tag/key string is unique per person. */
const POINT_HEX = /^0[23][0-9a-f]{64}$/;
export const isCanonicalPointHex = (s: unknown): s is string =>
  typeof s === 'string' && POINT_HEX.test(s);

const mod = (x: bigint): bigint => ((x % n) + n) % n;

function bytesToBig(b: Uint8Array): bigint {
  let r = ZERO;
  for (const byte of b) r = (r << EIGHT) | BigInt(byte);
  return r;
}

function bigToBytes(x: bigint): Uint8Array {
  const out = new Uint8Array(32);
  let v = x;
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(v & FF);
    v >>= EIGHT;
  }
  return out;
}

function scalarFromHex(hex: string): bigint {
  if (!/^[0-9a-fA-F]+$/.test(hex)) throw new Error('bad scalar hex');
  return bytesToBig(hexToBytes(hex.replace(/^0x/, '')));
}

const comp = (p: RingPoint): Uint8Array => p.toRawBytes(true);

/** Per-poll base point H_p = hashToCurve(utf8(pollId)) — the tag base. */
export function pollTagBase(pollId: string): RingPoint {
  return hashToCurve(utf8ToBytes(pollId), { DST: TAG_DST }) as unknown as RingPoint;
}

/** Fresh poll secret x (32-byte hex, 0 < x < n). Per person, not device. */
export function newPollSecret(): string {
  for (;;) {
    const x = bytesToBig(randomBytes(32));
    if (x > ZERO && x < n) return bytesToHex(bigToBytes(x));
  }
}

/** Compressed poll public key P = x·G (hex). */
export function pollPublicKey(secretHex: string): string {
  return bytesToHex(secp256k1.getPublicKey(hexToBytes(secretHex.replace(/^0x/, '')), true));
}

/** Linkability tag I = x·H_p (compressed hex): stable per (secret, poll),
 *  unlinkable across polls. */
export function pollTag(secretHex: string, pollId: string): string {
  return bytesToHex(comp(pollTagBase(pollId).multiply(scalarFromHex(secretHex))));
}

export interface RingMessage {
  pollId: string;
  choice: unknown;
  ring: string[];
  tag: string;
  ballotKey: string;
}

/** m = sha256(utf8(canonicalJson({v:1, …}))) — sorted keys, no whitespace. */
export function ringMessage({ pollId, choice, ring, tag, ballotKey }: RingMessage): Uint8Array {
  return sha256(utf8ToBytes(canonicalJson({ v: 1, pollId, choice, ring, tag, ballotKey })));
}

/** Hs(L,R) = sha256(utf8(DST) ‖ m ‖ L ‖ R) mod n — L,R compressed bytes. */
function challenge(m: Uint8Array, L: Uint8Array, R: Uint8Array): bigint {
  const h = sha256.create();
  h.update(utf8ToBytes(LSAG_DST));
  h.update(m);
  h.update(L);
  h.update(R);
  return bytesToBig(h.digest()) % n;
}

/** s·B + c·P via the unsafe combo (public inputs only — see module note).
 *  X.multiplyAndAddUnsafe(Q, a, b) = a·X + b·Q, so B.multiplyAndAddUnsafe(P, s, c)
 *  yields s·B + c·P. Returns undefined if the result is the point at infinity. */
const mulAdd = (B: RingPoint, P: RingPoint, s: bigint, c: bigint): RingPoint | undefined =>
  B.multiplyAndAddUnsafe(P, s, c);

export interface RingSig { c0: string; s: string[] }

/**
 * Sign `choice` for `pollId` as an anonymous member of `ring`.
 * `secretHex` must be the poll secret of one ring key; the ring is
 * normalized (ascending-sorted, deduped) inside so the signature always
 * verifies under the validator's sorted/unique rule.
 * `rand` is injectable ONLY for deterministic test vectors.
 */
export function ringSign(
  { pollId, choice, ring, ballotKey, secretHex }:
    { pollId: string; choice: unknown; ring: string[]; ballotKey: string; secretHex: string },
  rand?: () => bigint,
): { tag: string; ringSig: RingSig } {
  const x = scalarFromHex(secretHex);
  if (x <= ZERO || x >= n) throw new Error('bad secret');
  const next = (): bigint => {
    if (rand) return mod(rand());
    for (;;) {
      const r = bytesToBig(randomBytes(32));
      if (r > ZERO && r < n) return r;
    }
  };
  // The caller writes exactly the ring that is signed: it must already be
  // canonical, ascending-sorted and unique — no silent normalization.
  if (!Array.isArray(ring) || !ring.every(isCanonicalPointHex)) {
    throw new Error('ring keys not canonical');
  }
  for (let i = 1; i < ring.length; i++) {
    if (ring[i - 1] >= ring[i]) throw new Error('ring not sorted/unique');
  }
  const pubs = ring;
  const points = pubs.map((k) => Point.fromHex(k));
  const myPub = pollPublicKey(secretHex);
  const pi = pubs.indexOf(myPub);
  if (pi < 0) throw new Error('secret not in ring');
  const N = points.length;
  const Hp = pollTagBase(pollId);
  const I = Hp.multiply(x);
  const tag = bytesToHex(comp(I));
  const m = ringMessage({ pollId, choice, ring: pubs, tag, ballotKey });
  const c: bigint[] = new Array(N).fill(ZERO);
  const s: bigint[] = new Array(N).fill(ZERO);
  const alpha = next();
  c[(pi + 1) % N] = challenge(m, comp(BASE.multiply(alpha)), comp(Hp.multiply(alpha)));
  for (let step = 1; step < N; step++) {
    const i = (pi + step) % N;
    s[i] = next();
    const L = mulAdd(BASE, points[i], s[i], c[i]);
    const R = mulAdd(Hp, I, s[i], c[i]);
    if (!L || !R) throw new Error('ring arithmetic failed');
    c[(i + 1) % N] = challenge(m, comp(L), comp(R));
  }
  s[pi] = mod(alpha - c[pi] * x);
  return { tag, ringSig: { c0: bytesToHex(bigToBytes(c[0])), s: s.map((v) => bytesToHex(bigToBytes(v))) } };
}

/**
 * Verify an LSAG signature. NEVER throws — every malformed input
 * (bad hex, scalar ≥ n, invalid/identity point, length mismatch) is
 * simply false.
 */
export function ringVerify(
  { pollId, choice, ring, tag, ballotKey, ringSig }:
    { pollId: unknown; choice: unknown; ring: unknown; tag: unknown; ballotKey: unknown; ringSig: unknown },
): boolean {
  const key = `ring|${JSON.stringify([pollId, choice, ring, tag, ballotKey, ringSig])}`;
  const hit = ringMemo.get(key);
  if (hit !== undefined) return hit;
  const ok = ringVerifyInner({ pollId, choice, ring, tag, ballotKey, ringSig });
  ringMemo.set(key, ok);
  return ok;
}

function ringVerifyInner(
  { pollId, choice, ring, tag, ballotKey, ringSig }:
    { pollId: unknown; choice: unknown; ring: unknown; tag: unknown; ballotKey: unknown; ringSig: unknown },
): boolean {
  try {
    if (typeof pollId !== 'string' || typeof tag !== 'string' || typeof ballotKey !== 'string') return false;
    if (!Array.isArray(ring) || !Array.isArray((ringSig as RingSig | undefined)?.s)) return false;
    const sig = ringSig as RingSig;
    if (ring.length !== sig.s.length || ring.length === 0) return false;
    if (!HEX64.test(sig.c0)) return false;
    const c0 = bytesToBig(hexToBytes(sig.c0));
    if (c0 >= n) return false;
    const scalars: bigint[] = [];
    for (const s of sig.s) {
      if (typeof s !== 'string' || !HEX64.test(s)) return false;
      const v = bytesToBig(hexToBytes(s));
      if (v >= n) return false;
      scalars.push(v);
    }
    const points: RingPoint[] = [];
    for (const k of ring) {
      if (!isCanonicalPointHex(k)) return false;
      const p = Point.fromHex(k);
      p.assertValidity();
      if (p.equals(Point.ZERO)) return false;
      points.push(p);
    }
    if (!isCanonicalPointHex(tag)) return false;
    const I = Point.fromHex(tag);
    I.assertValidity();
    if (I.equals(Point.ZERO)) return false;
    const Hp = pollTagBase(pollId);
    const m = ringMessage({ pollId, choice, ring: ring as string[], tag, ballotKey });
    let c = c0;
    for (let i = 0; i < points.length; i++) {
      const L = mulAdd(BASE, points[i], scalars[i], c);
      const R = mulAdd(Hp, I, scalars[i], c);
      if (!L || !R) return false;
      c = challenge(m, comp(L), comp(R));
    }
    return c === c0;
  } catch {
    return false;
  }
}
