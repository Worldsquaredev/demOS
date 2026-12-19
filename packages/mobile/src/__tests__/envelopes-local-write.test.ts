/**
 * Projection pacing (innerDebtUntil) and the pending-retry throttle keep a
 * replay from saturating the JS thread. They must never make the member's
 * OWN write fail: a write validates against the sealed view, and a parent
 * hidden by pacing reads as absent — a terminal reject for a valid edit.
 * Twin of demos/app/lib/records/envelopes-local-write.test.ts.
 */
jest.mock('@react-native-async-storage/async-storage', () => {
  const m = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      getItem: async (k: string) => m.get(k) ?? null,
      setItem: async (k: string, v: string) => { m.set(k, v); },
      removeItem: async (k: string) => { m.delete(k); },
      getAllKeys: async () => [...m.keys()],
      multiRemove: async (ks: string[]) => { for (const k of ks) m.delete(k); },
    },
  };
});
jest.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {} }));
jest.mock('expo-local-authentication', () => ({ hasHardwareAsync: async () => false, isEnrolledAsync: async () => false }));

import type { SignedObject } from '../vendor/hybrid/storage/types';
import { createAccount } from '../vendor/core/identity';
import { _setUnlockedForTests } from '../node/account';
import { _storage } from '../node/node';
import { writeRecord } from '../node/write';
import { createCommunity, createProposal } from '../node/api';
import { nodeView } from '../node/node-view';
import { invalidateEnvelopeCache } from '../node/envelopes';

async function slowly(fn: () => Promise<unknown>): Promise<number> {
  const real = Date.now.bind(Date);
  let skew = 0;
  const spy = jest.spyOn(Date, 'now').mockImplementation(() => real() + (skew += 400));
  try { await fn(); } finally { spy.mockRestore(); }
  return real() + skew;
}
async function at<T>(now: number, fn: () => Promise<T>): Promise<T> {
  const spy = jest.spyOn(Date, 'now').mockImplementation(() => now);
  try { return await fn(); } finally { spy.mockRestore(); }
}

let communityId: string;
beforeAll(async () => {
  const { accountId, device, genesis } = await createAccount({ label: 'lw-owner', platform: 'android' });
  await _storage.put(genesis as unknown as SignedObject<any>);
  _setUnlockedForTests({ device, accountId, displayName: 'lw-owner' });
  communityId = (await createCommunity('Local write group', '', { visibility: 'private' })).id;
});

it('editing a sealed proposal is accepted while projection pacing is in effect after a cache drop', async () => {
  const a = await createProposal(communityId, { title: 'First', body: 'x', status: 'draft' } as any);
  const b = await createProposal(communityId, { title: 'Second', body: 'y', status: 'draft' } as any);
  const head = (await nodeView().head('proposal', b.id))!;
  expect(head).toBeTruthy();
  invalidateEnvelopeCache();
  const now = await slowly(() => nodeView().versions('proposal', a.id));
  invalidateEnvelopeCache();
  const v2 = await at(now, () => writeRecord({ ...head.data, title: 'Second, edited' }, { previousCid: head.cid }));
  expect(v2.cid).toBeTruthy();
});

it('an edit whose parent version does not exist is still refused', async () => {
  const p = await createProposal(communityId, { title: 'Third', body: 'z', status: 'draft' } as any);
  const head = (await nodeView().head('proposal', p.id))!;
  await expect(writeRecord({ ...head.data, title: 'forged' },
    { previousCid: 'bafkreinotarealparentcid000000000000000000000000000000' })).rejects.toBeTruthy();
});

it('a full projection cache evicts its oldest entries, not everything', async () => {
  // Twin of the desktop m4b4 finding: a wholesale clear at the cap made
  // every read re-project under pacing debt.
  const { _setProjCacheMaxForTests, _projCacheSizeForTests } = require('../node/envelopes');
  for (let i = 0; i < 8; i++) await createProposal(communityId, { title: `Evict ${i}`, body: 'e', status: 'draft' } as any);
  invalidateEnvelopeCache();
  const envelopes = (await nodeView().heads('private-envelope')).length;
  expect(envelopes).toBeGreaterThanOrEqual(8);
  const cap = _setProjCacheMaxForTests(envelopes - 1);
  try {
    expect((await nodeView().heads('proposal')).length).toBeGreaterThanOrEqual(8);
    expect(_projCacheSizeForTests()).toBeGreaterThanOrEqual(envelopes / 2);
  } finally {
    _setProjCacheMaxForTests(cap);
  }
});

it('repeated view queries reuse one envelope scan until something changes', async () => {
  const envelopes = require('../node/envelopes');
  const a = await createProposal(communityId, { title: 'Memo', body: 'm', status: 'draft' } as any);
  await nodeView().head('proposal', a.id);
  const spy = jest.spyOn(envelopes, 'projectEnvelope');
  try {
    const t0 = Date.now();
    for (let i = 0; i < 20; i++) expect(await nodeView().head('proposal', a.id)).toBeTruthy();
    const perScan = (await nodeView().heads('private-envelope')).length;
    if (Date.now() - t0 < 900) expect(spy.mock.calls.length).toBeLessThanOrEqual(2 * perScan);
    // A new record is visible on the very next query.
    const b = await createProposal(communityId, { title: 'Memo 2', body: 'n', status: 'draft' } as any);
    expect(await nodeView().head('proposal', b.id)).toBeTruthy();
  } finally {
    spy.mockRestore();
  }
});

it('a rescan after the memo expires reads settled envelopes from the cache', async () => {
  // Lab phone: each rescan (new second, or any stored record) made one
  // async projectEnvelope call per envelope — ~250 ms per query.
  const envelopes = require('../node/envelopes');
  const a = await createProposal(communityId, { title: 'Rescan', body: 'r', status: 'draft' } as any);
  await nodeView().head('proposal', a.id);
  const spy = jest.spyOn(envelopes, 'projectEnvelope');
  try {
    const later = Date.now() + 1_500; // next memo bucket: a full rescan
    await at(later, () => nodeView().head('proposal', a.id));
    expect(spy.mock.calls.length).toBe(0);
  } finally {
    spy.mockRestore();
  }
});

it('a local write retries each pending envelope at most once, not on every view query', async () => {
  // Twin of the desktop test (lab phone: Accept on a draw pinned the app).
  const { addComment } = require('../node/api/comments');
  const { CryptoUtilsViem } = require('../vendor/hybrid/crypto');
  const envCids = async () => new Set((await _storage.query({ type: 'private-envelope' } as never)).map((e: any) => e.cid));
  const before = await envCids();
  const gone = await createProposal(communityId, { title: 'Gone', body: 'g', status: 'draft' } as any);
  const propEnv = [...await envCids()].filter((c) => !before.has(c));
  const kept = await createProposal(communityId, { title: 'Kept', body: 'k', status: 'draft' } as any);
  const N = 8;
  for (let i = 0; i < N; i++) await addComment(gone.id, `c${i}`);
  for (const cid of propEnv) await _storage.delete(cid);
  invalidateEnvelopeCache();
  await nodeView().heads('comment');
  const spy = jest.spyOn(CryptoUtilsViem, 'verifySignedObject');
  try {
    await addComment(kept.id, 'hello');
    // The write's own records cost a fixed few; the old code paid ~16 per
    // pending envelope (126 here).
    expect(spy.mock.calls.length).toBeLessThan(4 * N);
  } finally {
    spy.mockRestore();
  }
});
