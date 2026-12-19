// Verification of lib/hybrid/crypto.ts envelope/CID conventions.
// multiformats is ESM-only and viem resolves to untranspiled ESM sources —
// both are mocked faithfully (sign binds message+key; recover extracts
// the signer embedded in the signature, like a real recovery). This tests
// what actually broke before: CID preimage mismatches and lost
// signature/preimage key agreement.
jest.mock('multiformats/cid', () => ({
  CID: { create: (_v: number, _c: number, h: { hex: string }) => ({ toString: () => `bafk-${h.hex}` }) },
}), { virtual: true });
jest.mock('multiformats/hashes/sha2', () => ({
  sha256: {
    digest: async (bytes: Uint8Array) => ({
      hex: require('crypto').createHash('sha256').update(Buffer.from(bytes)).digest('hex'),
    }),
  },
}), { virtual: true });
jest.mock('multiformats/codecs/json', () => ({
  encode: (o: unknown) => new TextEncoder().encode(JSON.stringify(o)),
}), { virtual: true });

jest.mock('viem', () => ({
  recoverMessageAddress: async ({ message, signature }: { message: string; signature: string }) => {
    // faithful stand-in: signature embeds sha256(message) + signer address
    const m = /^0xsig:([0-9a-f]{64}):(0x[0-9a-fA-F]{40})$/.exec(signature);
    if (!m) throw new Error('invalid signature');
    const expect = require('crypto').createHash('sha256').update(message).digest('hex');
    if (m[1] !== expect) throw new Error('signature does not match message');
    return m[2];
  },
}), { virtual: true });
jest.mock('viem/accounts', () => ({
  privateKeyToAccount: (pk: string) => ({
    address: `0x${pk.slice(-40)}`,
    signMessage: async ({ message }: { message: string }) =>
      `0xsig:${require('crypto').createHash('sha256').update(message).digest('hex')}:0x${pk.slice(-40)}`,
  }),
  generatePrivateKey: () => `0x${'ab'.repeat(20)}cd`,
}), { virtual: true });

import { CryptoUtilsViem } from '../../lib/hybrid/crypto';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

const pk = generatePrivateKey();
const pub = privateKeyToAccount(pk).address;
const data = { type: 'poll', id: 'rt-1', authorId: `did:ethr:${pub.toLowerCase()}`, title: 'x' };

describe('CryptoUtilsViem createSignedObject/verifySignedObject', () => {
  it('round-trips a signed object (signature + envelope CID)', async () => {
    const signed = await CryptoUtilsViem.createSignedObject(data, pk, pub, { n: 1 });
    expect(await CryptoUtilsViem.verifySignedObject(signed)).toBe(true);
  });

  it('rejects tampered data', async () => {
    const signed = await CryptoUtilsViem.createSignedObject(data, pk, pub);
    expect(await CryptoUtilsViem.verifySignedObject({
      ...signed, data: { ...data, title: 'forged' },
    })).toBe(false);
  });

  it('rejects a signature claimed under a different publicKey', async () => {
    const signed = await CryptoUtilsViem.createSignedObject(data, pk, pub);
    expect(await CryptoUtilsViem.verifySignedObject({
      ...signed, publicKey: '0x0000000000000000000000000000000000000001',
    })).toBe(false);
  });

  it('rejects empty/invalid signatures (unsigned objects)', async () => {
    const signed = await CryptoUtilsViem.createSignedObject(data, pk, pub);
    expect(await CryptoUtilsViem.verifySignedObject({ ...signed, signature: '' })).toBe(false);
    expect(await CryptoUtilsViem.verifySignedObject({ ...signed, signature: 'notasig' })).toBe(false);
  });
});
