/** @jest-environment node — pure TS, Node + Hermes. ADR 037: blind BLS12-381
 * anonymous-voting tokens. min-sig scheme: signatures in G1, public keys in
 * G2 (chosen over min-pk: blind is ~4× faster and verifyToken ~1.7× faster
 * on the Node benchmark — see scripts/bench-voting.mjs).
 *
 * Security note: verifyToken aggregates public keys for the SAME message — it
 * is only safe when every pk has previously passed verifyPop (proof of
 * possession). Without that check a rogue key can cancel an honest signature.
 */
import { bls12_381 } from '@noble/curves/bls12-381';
import { bytesToHex, hexToBytes, randomBytes, utf8ToBytes } from '@noble/hashes/utils';
import { cryptoCache } from '../records/crypto-cache';

// Pure crypto results memoized on the exact input bytes — a backlog
// replay otherwise re-pays a pairing per record per validation pass.
const popMemo = cryptoCache<boolean>();
const tokenMemo = cryptoCache<boolean>();
const issueMemo = cryptoCache<boolean>();

const ZERO = BigInt(0), EIGHT = BigInt(8);

export const TOKEN_DST = 'DEMOS-TOKEN-V1_BLS12381G1_XMD:SHA-256_SSWU_RO_';
export const POP_DST = 'DEMOS-POP-V1_BLS12381G1_XMD:SHA-256_SSWU_RO_';

const Fr = bls12_381.fields.Fr;
const G1Point = bls12_381.G1.ProjectivePoint;
const G2Point = bls12_381.G2.ProjectivePoint;
const hashMemo = cryptoCache<InstanceType<typeof G1Point>>(64);
const aggregatePkMemo = cryptoCache<InstanceType<typeof G2Point>>(128);

export function tokenMessage(pollId: string, ballotPubKey: string): Uint8Array {
  return utf8ToBytes(`demos-token-v1|${pollId}|${ballotPubKey.toLowerCase()}`);
}

export function panelKeygen(): { sk: Uint8Array; pk: string; pop: string } {
  const sk = bls12_381.utils.randomPrivateKey();
  const pkBytes = bls12_381.getPublicKeyForShortSignatures(sk);
  const popBytes = bls12_381.signShortSignature(pkBytes, sk, { DST: POP_DST });
  return { sk, pk: bytesToHex(pkBytes), pop: bytesToHex(popBytes) };
}

export function verifyPop(pk: string, pop: string): boolean {
  const key = `pop|${pk}|${pop}`;
  const hit = popMemo.get(key);
  if (hit !== undefined) return hit;
  let ok = false;
  try {
    ok = bls12_381.verifyShortSignature(hexToBytes(pop), hexToBytes(pk), hexToBytes(pk), { DST: POP_DST });
  } catch { /* stays false */ }
  popMemo.set(key, ok);
  return ok;
}

function randomScalar(): bigint {
  for (;;) {
    const b = randomBytes(32);
    let r = ZERO;
    for (const byte of b) r = (r << EIGHT) | BigInt(byte);
    if (r > ZERO && r < Fr.ORDER) return r;
  }
}

function hashToken(msg: Uint8Array): InstanceType<typeof G1Point> {
  const key = bytesToHex(msg);
  const hit = hashMemo.get(key);
  if (hit) return hit;
  const point = G1Point.fromAffine(bls12_381.G1.hashToCurve(msg, { DST: TOKEN_DST }).toAffine());
  hashMemo.set(key, point);
  return point;
}

/** Blinds H(msg) with a fresh scalar r: blinded = H(msg)·r, r uniform in [1, Fr order). */
export function blind(msg: Uint8Array): { blinded: string; r: bigint } {
  const r = randomScalar();
  return { blinded: bytesToHex(hashToken(msg).multiply(r).toRawBytes(true)), r };
}

/**
 * Signs a blinded G1 point. Throws on invalid encoding, not-on-curve,
 * not-in-subgroup, or the identity point.
 */
export function signBlinded(sk: Uint8Array, blinded: string): string {
  const p = G1Point.fromHex(blinded);
  if (typeof (p as { assertValidity?: () => void }).assertValidity === 'function') {
    (p as { assertValidity: () => void }).assertValidity();
  }
  if (p.equals(G1Point.ZERO)) throw new Error('signBlinded: identity point');
  const s = p.multiply(bls12_381.G1.normPrivateKeyToScalar(sk));
  return bytesToHex(s.toRawBytes(true));
}

/** Removes the blind: unblinded = blindSig · r⁻¹ mod Fr order. */
export function unblind(blindSig: string, r: bigint): string {
  const p = G1Point.fromHex(blindSig);
  const rInv = Fr.inv(r);
  return bytesToHex(p.multiply(rInv).toRawBytes(true));
}

function aggregatePk(pks: string[]): InstanceType<typeof G2Point> | null {
  const key = pks.join(',');
  const hit = aggregatePkMemo.get(key);
  if (hit) return hit;
  let aggregate = G2Point.ZERO;
  const seen = new Set<string>();
  for (const pk of pks) {
    const point = G2Point.fromHex(pk);
    const canonical = point.toHex(true);
    if (seen.has(canonical)) return null;
    seen.add(canonical);
    aggregate = aggregate.add(point);
  }
  if (aggregate.equals(G2Point.ZERO)) return null;
  aggregatePkMemo.set(key, aggregate);
  return aggregate;
}

/**
 * Aggregates sigs + pks for the same message and verifies once against
 * hashToCurve(msg, TOKEN_DST). Callers MUST have verified a PoP for every pk
 * (rogue-key defence) — see file header. Distinctness is judged on the
 * normalized compressed point, so encodings can't double-count one key.
 */
export function verifyToken(msg: Uint8Array, sigs: string[], pks: string[]): boolean {
  if (pks.some((pk) => typeof pk !== 'string' || pk.includes(','))) return false;
  const key = `tok|${bytesToHex(msg)}|${sigs.join(',')}|${pks.join(',')}`;
  const hit = tokenMemo.get(key);
  if (hit !== undefined) return hit;
  const ok = verifyTokenInner(msg, sigs, pks);
  tokenMemo.set(key, ok);
  return ok;
}

function verifyTokenInner(msg: Uint8Array, sigs: string[], pks: string[]): boolean {
  if (sigs.length !== pks.length || sigs.length === 0) return false;
  try {
    const pk = aggregatePk(pks);
    if (!pk) return false;
    const aggSig = bls12_381.aggregateShortSignatures(sigs);
    return bls12_381.verifyShortSignature(aggSig, msg, pk, { DST: TOKEN_DST });
  } catch {
    return false;
  }
}

/** verifyToken variant for an already-aggregated signature (anon-ballot
 *  stores one aggSig instead of the t blind sigs). Same distinctness and
 *  PoP requirements as verifyToken. */
export function verifyAggregateToken(msg: Uint8Array, aggSig: string, pks: string[]): boolean {
  if (pks.some((pk) => typeof pk !== 'string' || pk.includes(','))) return false;
  const key = `agg|${bytesToHex(msg)}|${aggSig}|${pks.join(',')}`;
  const hit = tokenMemo.get(key);
  if (hit !== undefined) return hit;
  const ok = verifyAggregateTokenInner(msg, aggSig, pks);
  tokenMemo.set(key, ok);
  return ok;
}

function verifyAggregateTokenInner(msg: Uint8Array, aggSig: string, pks: string[]): boolean {
  if (pks.length === 0) return false;
  try {
    const pk = aggregatePk(pks);
    return pk !== null && bls12_381.verifyShortSignature(hexToBytes(aggSig), msg, pk, { DST: TOKEN_DST });
  } catch {
    return false;
  }
}

/** Pairing check that `blindSig` really signs `blinded` under `pk`:
 *  e(blindSig, G2.base) == e(blinded, pk). The voter's device MUST run
 *  this on every token-issue before unblinding — an invalid issue means
 *  that panel member is unresponsive/rogue: request the next one. */
export function verifyBlindIssue(blinded: string, blindSig: string, pk: string): boolean {
  const key = `iss|${blinded}|${blindSig}|${pk}`;
  const hit = issueMemo.get(key);
  if (hit !== undefined) return hit;
  const ok = verifyBlindIssueInner(blinded, blindSig, pk);
  issueMemo.set(key, ok);
  return ok;
}

function verifyBlindIssueInner(blinded: string, blindSig: string, pk: string): boolean {
  try {
    const s = G1Point.fromHex(blindSig);
    const b = G1Point.fromHex(blinded);
    const p = G2Point.fromHex(pk);
    if (s.equals(G1Point.ZERO) || b.equals(G1Point.ZERO) || p.equals(G2Point.ZERO)) return false;
    const { Fp12 } = bls12_381.fields;
    return Fp12.eql(bls12_381.pairingBatch([
      { g1: s, g2: G2Point.BASE }, { g1: b.negate(), g2: p },
    ]), Fp12.ONE);
  } catch {
    return false;
  }
}

// Re-export point classes for tests/benchmarks that need raw points.
export { G1Point, G2Point };
