/** @jest-environment node */
// Projection pacing (innerDebtUntil) and the pending-retry throttle exist to
// keep background replay from saturating the node. They must never make a
// member's OWN write fail: a local write validates against the sealed view,
// and a dependency hidden by pacing reads as absent — a terminal
// 'missing-poll' / 'missing-parent' reject for a perfectly valid ballot.
// Seen in the 5d13 gate run (votes/verify, two tests) under lab CPU load.
import { it, expect, beforeAll, jest } from '@jest/globals';
import { mkTestAccount, asAccount, seedCommunity, type TestAccount } from '../../test-utils/accounts';
import { writeRecord } from './write';
import { serverView } from './server-view';
import { invalidateEnvelopeCache } from './envelopes';

const DAY = 86400000;
let owner: TestAccount, voter: TestAccount;
beforeAll(async () => {
  owner = await mkTestAccount('lw-owner');
  voter = await mkTestAccount('lw-voter');
});

async function poll(id: string, communityId: string) {
  asAccount(owner);
  await writeRecord({
    type: 'poll', id, title: 'Q', options: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }],
    pollType: 'SINGLE_CHOICE', minSelections: 1, maxSelections: 1, status: 'PUBLISHED', communityId,
    eligibleVoterIds: [owner.accountId, voter.accountId],
    startDate: new Date(Date.now() - DAY).toISOString(),
    endDate: new Date(Date.now() + DAY).toISOString(),
  });
}

/** Run `fn` with wall time advancing 400 ms per Date.now() call, so any
 *  inner validation inside it looks slow and leaves pacing debt; return
 *  the skewed "now" at the end so the debt window can be held open. */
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

it('a first ballot is accepted while projection pacing is in effect after a cache drop', async () => {
  await seedCommunity(owner, 'lw-c1', { visibility: 'private', members: [voter] });
  await poll('lw-p1a', 'lw-c1');
  await poll('lw-p1b', 'lw-c1');
  asAccount(voter);
  invalidateEnvelopeCache('lw-c1');
  const now = await slowly(() => serverView.versions('poll', 'lw-p1a'));
  invalidateEnvelopeCache('lw-c1'); // e.g. a community-key wrap arrived
  const signed = await at(now, () => writeRecord({
    type: 'ballot', id: `lw-p1b|${voter.accountId}`, pollId: 'lw-p1b', selections: ['a'],
  }));
  expect(signed.cid).toBeTruthy();
});

it('a changed vote is accepted while projection pacing is in effect after a cache drop', async () => {
  await seedCommunity(owner, 'lw-c2', { visibility: 'private', members: [voter] });
  await poll('lw-p2', 'lw-c2');
  asAccount(voter);
  invalidateEnvelopeCache('lw-c2');
  let b1: any;
  const now = await slowly(async () => {
    b1 = await writeRecord({ type: 'ballot', id: `lw-p2|${voter.accountId}`, pollId: 'lw-p2', selections: ['a'] });
  });
  invalidateEnvelopeCache('lw-c2');
  const b2 = await at(now, () => writeRecord(
    { type: 'ballot', id: `lw-p2|${voter.accountId}`, pollId: 'lw-p2', selections: ['b'] },
    { previousCid: b1.cid },
  ));
  expect(b2.cid).toBeTruthy();
  expect(b2.cid).not.toBe(b1.cid);
});

it('a ballot for a poll nobody can see is still refused (no validation is skipped)', async () => {
  await seedCommunity(owner, 'lw-c3', { visibility: 'private', members: [voter] });
  asAccount(voter);
  await expect(writeRecord({
    type: 'ballot', id: `lw-nope|${voter.accountId}`, pollId: 'lw-nope', selections: ['a'],
  })).rejects.toThrow(/missing-poll/);
});

it('a full projection cache evicts its oldest entries, not everything', async () => {
  // m4b4 under load: the cache was cleared wholesale whenever it passed its
  // cap (44-47 times in one file run); every read after a clear had to
  // re-project under pacing debt, and a poll just written read as absent
  // (postVote 404, 'ballot never signed').
  const { _setProjCacheMaxForTests, _projCacheSizeForTests } = await import('./envelopes');
  await seedCommunity(owner, 'lw-c4', { visibility: 'private', members: [voter] });
  for (let i = 0; i < 8; i++) await poll(`lw-p4${i}`, 'lw-c4');
  invalidateEnvelopeCache();
  asAccount(voter);
  // One overlay pass projects every envelope once; a cap one below that
  // count overflows on the very last projection.
  const envelopes = (await serverView.heads('private-envelope')).length;
  expect(envelopes).toBeGreaterThanOrEqual(8);
  const cap = _setProjCacheMaxForTests(envelopes - 1);
  try {
    expect((await serverView.heads('poll')).length).toBeGreaterThanOrEqual(8);
    // A wholesale clear leaves one entry; eviction keeps the newer half.
    expect(_projCacheSizeForTests()).toBeGreaterThanOrEqual(envelopes / 2);
  } finally {
    _setProjCacheMaxForTests(cap);
  }
});

it('repeated view queries reuse one envelope scan until something changes', async () => {
  // Lab desktops sat at 100% of a core: every query re-sorted and walked
  // every envelope (CPU profile: decryptOverlay + versions ~60%).
  await seedCommunity(owner, 'lw-c5', { visibility: 'private', members: [voter] });
  await poll('lw-p5a', 'lw-c5');
  asAccount(voter);
  await serverView.head('poll', 'lw-p5a');
  const spy = jest.spyOn(serverView, 'heads');
  const scans = () => spy.mock.calls.filter(([t]) => t === 'private-envelope').length;
  try {
    const t0 = Date.now();
    for (let i = 0; i < 20; i++) expect(await serverView.head('poll', 'lw-p5a')).toBeTruthy();
    if (Date.now() - t0 < 900) expect(scans()).toBeLessThanOrEqual(2);
    // Cache hygiene after a pending inner validation is not a store change.
    const { invalidateViewCaches } = await import('./server-view');
    const before = scans();
    const t1 = Date.now();
    for (let i = 0; i < 5; i++) { invalidateViewCaches(); await serverView.head('poll', 'lw-p5a'); }
    if (Date.now() - t1 < 900) expect(scans() - before).toBeLessThanOrEqual(1);
    // A new record is visible on the very next query.
    await poll('lw-p5b', 'lw-c5');
    asAccount(voter);
    expect(await serverView.head('poll', 'lw-p5b')).toBeTruthy();
  } finally {
    spy.mockRestore();
  }
});

it('versions() reads from a per-type index, and a new version shows at once', async () => {
  // Lab CPU profile after the overlay memo: versions() — a filter over
  // every record of the type per call — was the next hot spot.
  const envelopes = await import('./envelopes');
  await seedCommunity(owner, 'lw-c6', { visibility: 'private', members: [voter] });
  await poll('lw-p6', 'lw-c6');
  asAccount(voter);
  await serverView.versions('poll', 'lw-p6');
  const spy = jest.spyOn(envelopes, 'decryptOverlay');
  try {
    const t0 = Date.now();
    for (let i = 0; i < 20; i++) expect(await serverView.versions('poll', 'lw-p6')).toHaveLength(1);
    // At most one rebuild per 1 s stamp bucket, not one overlay per call.
    if (Date.now() - t0 < 900) expect(spy.mock.calls.filter(([t]) => t === 'poll').length).toBeLessThanOrEqual(2);
    asAccount(owner);
    const head = (await serverView.head('poll', 'lw-p6'))!;
    await writeRecord({ ...head.data, title: 'Q2' }, { previousCid: head.cid });
    asAccount(voter);
    expect(await serverView.versions('poll', 'lw-p6')).toHaveLength(2);
  } finally {
    spy.mockRestore();
  }
});

it('a local write retries each pending envelope at most once, not on every view query', async () => {
  // Lab phone: pressing Accept on a draw pinned the app at 100% CPU for
  // over 15 minutes. A member's own write bypasses the pending-retry
  // throttle (so its parent is never hidden), but every view query during
  // that validation re-validated every pending envelope again.
  const hybrid = (await import('../hybrid-storage')).default;
  const { CryptoUtilsViem } = await import('../../../lib/hybrid/crypto');
  await seedCommunity(owner, 'lw-c7', { visibility: 'private', members: [voter] });
  asAccount(owner);
  const before = new Set((await hybrid.queryRaw({ type: 'private-envelope' })).map((e) => e.cid));
  await writeRecord({ type: 'proposal', id: 'lw-p7', title: 'Gone', description: 'd', communityId: 'lw-c7' });
  const propEnv = (await hybrid.queryRaw({ type: 'private-envelope' })).map((e) => e.cid).filter((c) => !before.has(c));
  await writeRecord({ type: 'proposal', id: 'lw-p8', title: 'Kept', description: 'd', communityId: 'lw-c7' });
  const N = 12;
  for (let i = 0; i < N; i++) {
    await writeRecord({ type: 'comment', id: `lw-c7-${i}`, targetType: 'proposal', targetId: 'lw-p7', body: `c${i}` });
  }
  // The parent proposal disappears: every comment envelope is now pending.
  for (const cid of propEnv) await hybrid.delete(cid);
  invalidateEnvelopeCache();
  await serverView.heads('comment'); // each pending envelope tried once
  const spy = jest.spyOn(CryptoUtilsViem, 'verifySignedObject');
  try {
    await writeRecord({ type: 'comment', id: 'lw-c7-new', targetType: 'proposal', targetId: 'lw-p8', body: 'hello' });
    // The write's own records cost a varying few (CI measured 37 for N=12);
    // the old code paid ~22 per pending envelope (270 here).
    expect(spy.mock.calls.length).toBeLessThan(5 * N);
  } finally {
    spy.mockRestore();
  }
});

it('role records in a private group are sealed, like every other record there', async () => {
  // Before 545d739 communityIdOf ignored roleId: draw responses,
  // volunteers, resignations and nominations in private groups were
  // written and synced as plaintext (lab, never released).
  const { sealCommunityOf } = await import('./envelopes');
  await seedCommunity(owner, 'lw-c8', { visibility: 'private', members: [voter] });
  asAccount(owner);
  await writeRecord({ type: 'proposal', id: 'lw-p9', title: 'Roles', description: 'd', communityId: 'lw-c8' });
  for (const type of ['draw-response', 'role-volunteer', 'resignation', 'nomination', 'candidate-statement']) {
    expect([type, await sealCommunityOf({ type, roleId: 'lw-p9|council' })]).toEqual([type, 'lw-c8']);
  }
  await seedCommunity(owner, 'lw-c9', { visibility: 'public', members: [voter] });
  await writeRecord({ type: 'proposal', id: 'lw-p10', title: 'Roles', description: 'd', communityId: 'lw-c9' });
  expect(await sealCommunityOf({ type: 'draw-response', roleId: 'lw-p10|council' })).toBeNull();
});
