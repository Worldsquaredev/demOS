// multiformats (pulled in by lib/hybrid/crypto) is ESM-only and cannot be
// resolved by jest's CJS runner — mock the crypto surface the facade uses.
jest.mock('../../lib/hybrid/crypto', () => ({
  CryptoUtilsViem: {
    createSignedObject: jest.fn(
      async (data: unknown, _pk: unknown, publicKey: string, vectorClock = {}, previousCid?: string) => ({
        cid: `signed-${Math.random().toString(36).slice(2)}`,
        data,
        timestamp: Date.now(),
        signature: 'sig',
        publicKey,
        vectorClock,
        previousCid,
      })
    ),
    generateCID: jest.fn(async () => `cid-${Math.random().toString(36).slice(2)}`),
    verifySignedObject: jest.fn(async () => true),
    signData: jest.fn(async () => 'sig'),
    verifySignature: jest.fn(async () => true),
  },
}));
jest.mock('viem/accounts', () => ({
  generatePrivateKey: () => '0xdeadbeef',
  privateKeyToAccount: () => ({ address: '0xnode', signMessage: async () => '0xsig' }),
}));
jest.mock('viem', () => ({
  recoverMessageAddress: async () => '0xnode',
}), { virtual: true });

import hybridStorage from './hybrid-storage';
import { pickHeads } from './crdt-merge';
import type { SignedObject } from '../../lib/hybrid/storage/types';
// engine enforcement covered by lib/core/records/engine.test.ts and m2b1/m2b2.test.ts
import { optOutOfEngine } from '@/test-utils/engine-opt-out';
optOutOfEngine();


const version = (
  id: string,
  data: Record<string, unknown>,
  opts: {
    cid?: string;
    timestamp?: number;
    vectorClock?: Record<string, number>;
    publicKey?: string;
    authorId?: string;
  } = {}
): SignedObject<unknown> => {
  const publicKey = opts.publicKey ?? '0xabc';
  return {
    cid: opts.cid ?? `cid-${id}-${opts.timestamp ?? Math.random()}`,
    // authorId bound to signer per the did:ethr convention unless overridden
    data: { type: 'poll', id, authorId: opts.authorId ?? `did:ethr:${publicKey}`, ...data } as { type: string; authorId: string },
    timestamp: opts.timestamp ?? Date.now(),
    signature: 'sig',
    publicKey,
    vectorClock: opts.vectorClock,
  };
};

beforeEach(async () => {
  await hybridStorage.clear();
});

describe('hybridStorage.ingest', () => {
  it('stores a new object', async () => {
    expect(await hybridStorage.ingest(version('p1', { title: 't' }))).toBe('stored');
  });

  it('dedupes by cid', async () => {
    const v = version('p1', {});
    await hybridStorage.ingest(v);
    expect(await hybridStorage.ingest(v)).toBe('duplicate');
  });

  it('rejects a version dominated by a held one', async () => {
    await hybridStorage.ingest(version('p1', {}, { cid: 'c2', vectorClock: { n: 2 } }));
    const stale = version('p1', {}, { cid: 'c1', timestamp: 999999, vectorClock: { n: 1 } });
    expect(await hybridStorage.ingest(stale)).toBe('stale');
  });

  it('accepts a version dominating held ones', async () => {
    await hybridStorage.ingest(version('p1', {}, { cid: 'c1', vectorClock: { n: 1 } }));
    const sup = version('p1', { title: 'v2' }, { cid: 'c2', vectorClock: { n: 2 } });
    expect(await hybridStorage.ingest(sup)).toBe('stored');
  });

  it('merges concurrent writes instead of dropping one', async () => {
    const a = version('p1', { title: 'A', tagX: true }, { cid: 'ca', timestamp: 10, vectorClock: { x: 1 } });
    const b = version('p1', { title: 'B' }, { cid: 'cb', timestamp: 20, vectorClock: { y: 1 } });
    expect(await hybridStorage.ingest(a)).toBe('stored');
    expect(await hybridStorage.ingest(b)).toBe('merged');

    const stored = await hybridStorage.query<any>('poll');
    const heads = pickHeads(stored);
    expect(heads).toHaveLength(1);
    const head = heads[0];
    // Merged record dominates both parents and unions their fields.
    expect(head.data.title).toBe('B');
    expect(head.data.tagX).toBe(true);
    expect(head.data.mergedFrom).toEqual(['ca', 'cb']);
    // Parents remain stored for audit.
    expect(stored.length).toBe(3);
  });

  it('merged outcome is independent of ingest order', async () => {
    const a = version('p1', { title: 'A' }, { cid: 'ca', timestamp: 10, vectorClock: { x: 1 } });
    const b = version('p1', { title: 'B' }, { cid: 'cb', timestamp: 20, vectorClock: { y: 1 } });
    await hybridStorage.ingest(b);
    await hybridStorage.ingest(a);
    const heads = pickHeads(await hybridStorage.query<any>('poll'));
    expect(heads).toHaveLength(1);
    expect(heads[0].data.title).toBe('B');
  });

  it('isStaleObject agrees with ingest classification', async () => {
    await hybridStorage.ingest(version('p1', {}, { cid: 'c2', vectorClock: { n: 2 } }));
    expect(await hybridStorage.isStaleObject(
      version('p1', {}, { cid: 'c1', vectorClock: { n: 1 } })
    )).toBe(true);
    expect(await hybridStorage.isStaleObject(
      version('p1', {}, { cid: 'c3', vectorClock: { n: 3 } })
    )).toBe(false);
  });

  it('rejects objects whose authorId is not bound to the signer key', async () => {
    const forged = version('p2', {}, { cid: 'c-forged', publicKey: '0xabc', authorId: 'did:ethr:0xsomeoneelse' });
    expect(await hybridStorage.ingest(forged)).toBe('unauthorized');
    const bound = version('p2', {}, { cid: 'c-bound', publicKey: '0xdef' });
    expect(await hybridStorage.ingest(bound)).toBe('stored');
  });

  it('rejects objects with no authorId claim not signed by this node', async () => {
    // The open write model is gone: legacy/absent authorIds are only
    // accepted from the local node's own signer (M1 device keys).
    const o = version('p3', {}, { cid: 'c-noauthor' });
    delete (o.data as any).authorId;
    expect(await hybridStorage.ingest(o)).toBe('unauthorized');
  });
});
