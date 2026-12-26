/** @jest-environment node */
import { bls12_381 } from '@noble/curves/bls12-381';
import { bytesToHex, hexToBytes, randomBytes, utf8ToBytes } from '@noble/hashes/utils';
import {
  TOKEN_DST, G1Point, panelKeygen, verifyPop, tokenMessage, blind, signBlinded, unblind,
  verifyAggregateToken, verifyBlindIssue, verifyToken,
} from './blind';
import { randomSecret, split, combine } from './shamir';
import { drawOrder } from './panel';

describe('blind BLS tokens', () => {
  const msg = tokenMessage('poll-1', 'aa'.repeat(32));

  it('3 blinded panel sigs aggregate-verify for the voter', () => {
    const members = [panelKeygen(), panelKeygen(), panelKeygen()];
    const { blinded, r } = blind(msg);
    const sigs = members.map((m) => unblind(signBlinded(m.sk, blinded), r));
    expect(verifyToken(msg, sigs, members.map((m) => m.pk))).toBe(true);
  });

  it('blinded value differs from H(msg); two blindings of one msg differ', () => {
    const h = bytesToHex(bls12_381.G1.ProjectivePoint.fromAffine(bls12_381.G1.hashToCurve(msg, { DST: TOKEN_DST }).toAffine()).toRawBytes(true));
    const a = blind(msg);
    const b = blind(msg);
    expect(a.blinded).not.toBe(h);
    expect(a.blinded).not.toBe(b.blinded);
    expect(a.r).not.toBe(b.r);
  });

  it('unblinded sig equals a direct sign of H(msg) — exact unblinding', () => {
    const { sk } = panelKeygen();
    const { blinded, r } = blind(msg);
    const un = unblind(signBlinded(sk, blinded), r);
    const h = bls12_381.G1.ProjectivePoint.fromAffine(bls12_381.G1.hashToCurve(msg, { DST: TOKEN_DST }).toAffine());
    const direct = bytesToHex(h.multiply(bls12_381.G1.normPrivateKeyToScalar(sk)).toRawBytes(true));
    expect(un).toBe(direct);
  });

  it('verifyToken: wrong msg / non-listed signer / duplicated pk / length mismatch → false; order-independent → true', () => {
    const members = [panelKeygen(), panelKeygen(), panelKeygen()];
    const { blinded, r } = blind(msg);
    const sigs = members.map((m) => unblind(signBlinded(m.sk, blinded), r));
    const pks = members.map((m) => m.pk);
    const other = tokenMessage('poll-2', 'aa'.repeat(32));
    expect(verifyToken(other, sigs, pks)).toBe(false);
    const rogue = panelKeygen();
    const rogueSig = unblind(signBlinded(rogue.sk, blinded), r);
    expect(verifyToken(msg, [rogueSig, sigs[1], sigs[2]], pks)).toBe(false);
    expect(verifyToken(msg, sigs, [pks[0], pks[0], pks[2]])).toBe(false);
    expect(verifyToken(msg, sigs.slice(0, 2), pks)).toBe(false);
    expect(verifyToken(msg, [sigs[2], sigs[0], sigs[1]], [pks[2], pks[0], pks[1]])).toBe(true);
    // Distinctness is judged on normalized points: the same key in
    // compressed + uncompressed encoding must not count as two signers.
    const pkUncompressed = bytesToHex(
      bls12_381.G2.ProjectivePoint.fromHex(pks[0]).toRawBytes(false));
    expect(pkUncompressed).not.toBe(pks[0]);
    expect(verifyToken(msg, sigs, [pkUncompressed, pks[0], pks[2]])).toBe(false);
  });

  it('signBlinded rejects identity, random bytes, and G2-encoded points', () => {
    const { sk } = panelKeygen();
    expect(() => signBlinded(sk, bytesToHex(bls12_381.G1.ProjectivePoint.ZERO.toRawBytes(true)))).toThrow();
    expect(() => signBlinded(sk, bytesToHex(randomBytes(96)))).toThrow();
    expect(() => signBlinded(sk, bytesToHex(bls12_381.G2.ProjectivePoint.BASE.toRawBytes(true)))).toThrow();
  });

  it('verifies blind issues only for the requested point and issuing key', () => {
    const issuer = panelKeygen();
    const { blinded } = blind(msg);
    const sig = signBlinded(issuer.sk, blinded);
    expect(verifyBlindIssue(blinded, sig, issuer.pk)).toBe(true);
    expect(verifyBlindIssue(blind(msg).blinded, sig, issuer.pk)).toBe(false);
    expect(verifyBlindIssue(blinded, sig, panelKeygen().pk)).toBe(false);
    expect(verifyBlindIssue(blinded, G1Point.ZERO.toHex(true), issuer.pk)).toBe(false);
    expect(verifyBlindIssue(blinded, sig, '')).toBe(false);
  });

  it('reuses a signer set without reusing verification of its ballot or allowing duplicate keys', () => {
    const members = [panelKeygen(), panelKeygen()];
    const pks = members.map((m) => m.pk);
    const aggSig = (message: Uint8Array) => bytesToHex(bls12_381.aggregateShortSignatures(
      members.map((m) => bls12_381.signShortSignature(message, m.sk, { DST: TOKEN_DST }))));
    const other = tokenMessage('poll-1', 'bb'.repeat(32));
    expect(verifyAggregateToken(msg, aggSig(msg), pks)).toBe(true);
    expect(verifyAggregateToken(other, aggSig(other), pks)).toBe(true);
    expect(verifyAggregateToken(other, aggSig(msg), pks)).toBe(false);
    expect(verifyAggregateToken(msg, aggSig(msg), [])).toBe(false);
    expect(verifyAggregateToken(msg, aggSig(msg), [pks.join(',')])).toBe(false);
    const duplicate = bls12_381.G2.ProjectivePoint.fromHex(pks[0]).toHex(false);
    expect(verifyAggregateToken(msg, aggSig(msg), [pks[0], duplicate])).toBe(false);
  });

  it('verifyPop: pop over a different pk fails; rogue pk without valid pop fails', () => {
    const a = panelKeygen();
    const b = panelKeygen();
    expect(verifyPop(a.pk, a.pop)).toBe(true);
    expect(verifyPop(b.pk, a.pop)).toBe(false);
    // rogue-key: pk' = pkB - pkA has no valid PoP under POP_DST
    const pkRogue = bls12_381.G2.ProjectivePoint.fromHex(b.pk)
      .subtract(bls12_381.G2.ProjectivePoint.fromHex(a.pk));
    const pkRogueHex = bytesToHex(pkRogue.toRawBytes(true));
    expect(verifyPop(pkRogueHex, a.pop)).toBe(false);
  });
});

describe('shamir over secp256k1 order', () => {
  it('every 3-subset of 5 recovers; 2-subset does not', () => {
    const secret = randomSecret();
    const shares = split(secret, 3, 5);
    expect(shares).toHaveLength(5);
    const idx = [0, 1, 2, 3, 4];
    const triples: number[][] = [];
    for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) for (let k = j + 1; k < 5; k++) triples.push([idx[i], idx[j], idx[k]]);
    expect(triples).toHaveLength(10);
    for (const tri of triples) {
      expect(bytesToHex(combine(tri.map((i) => shares[i])))).toBe(bytesToHex(secret));
    }
    expect(bytesToHex(combine([shares[0], shares[1]]))).not.toBe(bytesToHex(secret));
  });

  it('t=n=1 roundtrips; duplicate x throws; invalid params throw', () => {
    const secret = randomSecret();
    const one = split(secret, 1, 1);
    expect(bytesToHex(combine(one))).toBe(bytesToHex(secret));
    const shares = split(secret, 2, 3);
    expect(() => combine([shares[0], shares[0]])).toThrow(/duplicate/);
    expect(() => split(secret, 0, 3)).toThrow();
    expect(() => split(secret, 4, 3)).toThrow();
    // combine input validation
    expect(() => combine([])).toThrow();
    expect(() => combine([{ x: 0, y: shares[0].y }])).toThrow(/bad x/);
    expect(() => combine([{ x: 1.5, y: shares[0].y }])).toThrow(/bad x/);
    expect(() => combine([{ x: 256, y: shares[0].y }])).toThrow(/bad x/);
    expect(() => combine([{ x: 1, y: 'zz' }])).toThrow(/bad y/);
    expect(() => combine([{ x: 1, y: 'ff'.repeat(32) }])).toThrow(/out of range/);
  });
});

describe('drawOrder', () => {
  const eligible = ['did:a', 'did:b', 'did:c', 'did:d', 'did:b'];
  it('deterministic permutation of de-duplicated input; seed-sensitive', () => {
    const a = drawOrder('poll-1', eligible);
    const b = drawOrder('poll-1', eligible);
    expect(a).toEqual(b);
    expect([...a].sort()).toEqual(['did:a', 'did:b', 'did:c', 'did:d']);
    expect(a).not.toEqual(drawOrder('poll-2', eligible));
  });
});
