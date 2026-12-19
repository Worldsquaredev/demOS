/** @jest-environment node */
/**
 * ADR 046 — LSAG linkable ring signatures over secp256k1.
 * Round trips at several ring sizes and signer positions, every tamper
 * class rejected, canonical-scalar/identity rejection, tag stability,
 * and one fixed known-answer vector (deterministic rand) that a Hermes
 * run of this same file must reproduce byte-identically.
 */
import { secp256k1 } from '@noble/curves/secp256k1';
import { bytesToHex } from '@noble/hashes/utils';
import {
  pollTagBase, newPollSecret, pollPublicKey, pollTag, ringMessage,
  ringSign, ringVerify,
} from './ring';

const n = secp256k1.CURVE.n;
const hex64 = (v: bigint) => v.toString(16).padStart(64, '0');

function makeRing(size: number): { secrets: string[]; pubs: string[] } {
  const secrets: string[] = [];
  for (let i = 0; i < size; i++) secrets.push(newPollSecret());
  const pubs = secrets.map((s) => pollPublicKey(s)).sort();
  return { secrets, pubs };
}

const args = (pollId: string, ring: string[], ballotKey: string, choice: unknown) =>
  ({ pollId, choice, ring, ballotKey });

describe('ringSign/ringVerify round trips', () => {
  for (const size of [2, 3, 16, 31]) {
    for (const pos of ['first', 'middle', 'last'] as const) {
      it(`N=${size} signer ${pos}`, () => {
        const { secrets, pubs } = makeRing(size);
        const idx = pos === 'first' ? 0 : pos === 'last' ? size - 1 : Math.floor(size / 2);
        // pubs are sorted — find the secret owning the key at that index.
        const pubOf = secrets.map((s) => pollPublicKey(s));
        const secret = secrets[pubOf.indexOf(pubs[idx])];
        const ballotKey = pollPublicKey(newPollSecret());
        const { tag, ringSig } = ringSign({
          pollId: 'gpoll-01', choice: 2, ring: pubs, ballotKey, secretHex: secret,
        });
        expect(tag).toBe(pollTag(secret, 'gpoll-01'));
        expect(ringVerify({
          pollId: 'gpoll-01', choice: 2, ring: pubs, tag, ballotKey, ringSig,
        })).toBe(true);
      });
    }
  }
});

describe('ringVerify rejects tampering', () => {
  const { secrets, pubs } = makeRing(4);
  const secret = secrets[0];
  const ballotKey = pollPublicKey(newPollSecret());
  const base = () => ringSign({ pollId: 'gpoll-02', choice: 1, ring: pubs, ballotKey, secretHex: secret });
  const verify = (over: Record<string, unknown>) =>
    ringVerify({ pollId: 'gpoll-02', choice: 1, ring: pubs, ballotKey, ...over } as never);

  it('accepts the untouched signature', () => {
    const { tag, ringSig } = base();
    expect(verify({ tag, ringSig })).toBe(true);
  });

  it('rejects a tampered choice, pollId, ballotKey', () => {
    const { tag, ringSig } = base();
    expect(verify({ tag, ringSig, choice: 0 })).toBe(false);
    expect(verify({ tag, ringSig, pollId: 'gpoll-03' })).toBe(false);
    expect(verify({ tag, ringSig, ballotKey: pollPublicKey(newPollSecret()) })).toBe(false);
  });

  it('rejects a swapped ring member and a reordered ring', () => {
    const { tag, ringSig } = base();
    const swapped = [...pubs];
    swapped[1] = pollPublicKey(newPollSecret());
    swapped.sort();
    expect(verify({ tag, ringSig, ring: swapped })).toBe(false);
    const reordered = [pubs[1], pubs[0], pubs[2], pubs[3]];
    // Validator rule 4 rejects unsorted as bad-ring; the math also fails.
    expect(verify({ tag, ringSig, ring: reordered })).toBe(false);
  });

  it('rejects a wrong tag', () => {
    const { ringSig } = base();
    expect(verify({ tag: pollTag(secret, 'gpoll-09'), ringSig })).toBe(false);
  });

  it('rejects tampered c0 and s_i, and scalars >= n', () => {
    const { tag, ringSig } = base();
    expect(verify({
      tag, ringSig: { c0: hex64(n), s: ringSig.s },
    })).toBe(false);
    const s2 = [...ringSig.s];
    s2[2] = hex64(n);
    expect(verify({ tag, ringSig: { c0: ringSig.c0, s: s2 } })).toBe(false);
    const s3 = [...ringSig.s];
    s3[0] = hex64((BigInt(`0x${ringSig.s[0]}`) + 1n) % n);
    expect(verify({ tag, ringSig: { c0: ringSig.c0, s: s3 } })).toBe(false);
    const c0b = hex64((BigInt(`0x${ringSig.c0}`) + 1n) % n);
    expect(verify({ tag, ringSig: { c0: c0b, s: ringSig.s } })).toBe(false);
  });

  it('rejects length mismatch and malformed/identity encodings', () => {
    const { tag, ringSig } = base();
    expect(verify({ tag, ringSig: { c0: ringSig.c0, s: ringSig.s.slice(1) } })).toBe(false);
    expect(verify({ tag, ringSig: { c0: 'zz', s: ringSig.s } })).toBe(false);
    expect(verify({ tag: 'aa', ringSig })).toBe(false);
    expect(verify({ tag: '00'.repeat(33), ringSig })).toBe(false);
    expect(verify({ tag, ringSig, ring: [...pubs.slice(1), 'zz'] })).toBe(false);
    expect(ringVerify({ pollId: 'gpoll-02', choice: 1, ring: pubs, tag, ballotKey, ringSig: null })).toBe(false);
    expect(ringVerify({ pollId: 'gpoll-02', choice: 1, ring: pubs, tag, ballotKey } as never)).toBe(false);
  });
});

describe('canonical encodings', () => {
  const { secrets, pubs } = makeRing(3);
  const secret = secrets[0];
  const ballotKey = pollPublicKey(newPollSecret());

  it('ringSign throws unless the ring is canonical, sorted and unique', () => {
    const good = { pollId: 'gpoll-01', choice: 0, ring: pubs, ballotKey, secretHex: secret };
    expect(() => ringSign(good)).not.toThrow();
    expect(() => ringSign({ ...good, ring: [...pubs].reverse() })).toThrow('ring not sorted/unique');
    expect(() => ringSign({ ...good, ring: [pubs[0], pubs[0]] })).toThrow('ring not sorted/unique');
    expect(() => ringSign({ ...good, ring: [pubs[0].toUpperCase(), ...pubs.slice(1)].sort() })).toThrow('ring keys not canonical');
    const unc = bytesToHex(secp256k1.ProjectivePoint.fromHex(pubs[0]).toRawBytes(false));
    expect(() => ringSign({ ...good, ring: [unc, ...pubs.slice(1)].sort() })).toThrow('ring keys not canonical');
    expect(() => ringSign({ ...good, ring: ['zz', ...pubs.slice(1)].sort() })).toThrow('ring keys not canonical');
  });

  it('ringVerify rejects uppercase/uncompressed tag and ring entries', () => {
    const { tag, ringSig } = ringSign({ pollId: 'gpoll-01', choice: 0, ring: pubs, ballotKey, secretHex: secret });
    const v = (over: Record<string, unknown>) =>
      ringVerify({ pollId: 'gpoll-01', choice: 0, ring: pubs, tag, ballotKey, ringSig, ...over } as never);
    expect(v({})).toBe(true);
    // Same point, non-canonical encodings → still false (one encoding per point).
    expect(v({ tag: tag.toUpperCase() })).toBe(false);
    const unc = bytesToHex(secp256k1.ProjectivePoint.fromHex(tag).toRawBytes(false));
    expect(v({ tag: unc })).toBe(false);
    const upRing = [...pubs];
    upRing[0] = upRing[0].toUpperCase();
    expect(v({ ring: upRing })).toBe(false);
    const uncRing = [...pubs];
    uncRing[0] = bytesToHex(secp256k1.ProjectivePoint.fromHex(uncRing[0]).toRawBytes(false));
    expect(v({ ring: uncRing })).toBe(false);
  });
});

describe('poll tag stability', () => {
  it('same secret + poll → same tag; different poll/secret → different', () => {
    const a = newPollSecret();
    const b = newPollSecret();
    expect(pollTag(a, 'gpoll-01')).toBe(pollTag(a, 'gpoll-01'));
    expect(pollTag(a, 'gpoll-01')).not.toBe(pollTag(a, 'gpoll-02'));
    expect(pollTag(a, 'gpoll-01')).not.toBe(pollTag(b, 'gpoll-01'));
  });

  it('poll keys and tags are compressed 33-byte hex', () => {
    const s = newPollSecret();
    expect(pollPublicKey(s)).toMatch(/^[0-9a-f]{66}$/);
    expect(pollTag(s, 'gpoll-01')).toMatch(/^[0-9a-f]{66}$/);
    expect(s).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('known-answer vector', () => {
  // Fixed secrets/rand — must produce byte-identical output under Hermes.
  const SECRETS = [
    '0000000000000000000000000000000000000000000000000000000000000001',
    '0000000000000000000000000000000000000000000000000000000000000002',
    '0000000000000000000000000000000000000000000000000000000000000003',
  ];
  const RING = SECRETS.map((s) => pollPublicKey(s)).sort();
  // Signer = secret 2 (sits at ring index 1): NOT 1·G, so the vector
  // discriminates the multiplyAndAddUnsafe argument order.
  const SIGNER = SECRETS[1];
  const BALLOT_KEY = '02c0ffee00000000000000000000000000000000000000000000000000000000aa';
  const TAG_KAT = '03d2ea572c9019658829477280ca944d1e6021c7edd5b67f812c5b266c9a713376';
  const C0_KAT = '4de97bd6112b5e49a0ed73e961e5f545e596d75a2a67dd23728625d328d04306';
  const S_KAT = [
    '0000000000000000000000000000000000000000000000000000000000000010',
    'd2f9d864d9a2508fb39f94b8f369f1758030bdabc313f6c87f3cb5786654954b',
    '000000000000000000000000000000000000000000000000000000000000000d',
  ];
  let counter = 10n;
  const rand = () => { const v = counter; counter += 3n; return v; };

  it('matches the fixed {tag, c0, s} vector', () => {
    const { tag, ringSig } = ringSign(
      { pollId: 'gpoll-01', choice: 0, ring: RING, ballotKey: BALLOT_KEY, secretHex: SIGNER },
      rand,
    );
    expect(tag).toBe(TAG_KAT);
    expect(ringSig.c0).toBe(C0_KAT);
    expect(ringSig.s).toEqual(S_KAT);
    expect(ringVerify({
      pollId: 'gpoll-01', choice: 0, ring: RING, tag, ballotKey: BALLOT_KEY, ringSig,
    })).toBe(true);
  });
});
