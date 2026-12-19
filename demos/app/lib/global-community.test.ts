/** @jest-environment node */
/**
 * M6a: the virtual global community (ADR 021/040) — no record, implicit
 * membership for every account seen, no join/leave writes, synthesized
 * in communityStorage reads.
 */
import { mkTestAccount, asAccount, type TestAccount } from '../test-utils/accounts';
import { communityStorage, GLOBAL_COMMUNITY_ID } from './hybrid-storage-community';
import { writeRecord } from './records/write';
import { serverView } from './records/server-view';
import { logEntries } from '../../lib/core/records/logchain';

let A: TestAccount; let B: TestAccount;

beforeAll(async () => {
  A = await mkTestAccount('m6a-a');
  B = await mkTestAccount('m6a-b');
});

describe('virtual global community', () => {
  it('is the first entry of getAll, marked virtual and public', async () => {
    const all = await communityStorage.getAll();
    expect(all[0].id).toBe(GLOBAL_COMMUNITY_ID);
    expect(all[0].virtual).toBe(true);
    expect(all[0].visibility).toBe('public');
    expect(all[0].name).toBe('Global');
  });

  it('counts every account this node has seen as a member', async () => {
    const g = await communityStorage.get(GLOBAL_COMMUNITY_ID);
    expect(g).not.toBeNull();
    expect(g!.virtual).toBe(true);
    expect(g!.memberIds).toEqual(expect.arrayContaining([A.accountId, B.accountId]));
    expect(await communityStorage.isMember(GLOBAL_COMMUNITY_ID, A.accountId)).toBe(true);
    // An account id that was never seen is not "known" yet.
    expect(await communityStorage.isMember(GLOBAL_COMMUNITY_ID, 'did:demos:never-seen')).toBe(false);
  });

  it('rejects join and leave records (membership is implicit)', async () => {
    asAccount(A);
    await expect(writeRecord({
      type: 'membership', id: `global|${A.accountId}`, communityId: 'global',
      accountId: A.accountId, status: 'joined',
    })).rejects.toMatchObject({ reason: 'global-join-implicit' });
    await expect(writeRecord({
      type: 'membership', id: `global|${A.accountId}`, communityId: 'global',
      accountId: A.accountId, status: 'left',
    })).rejects.toMatchObject({ reason: 'cannot-leave-global' });
  });

  it('lets any member open its community log', async () => {
    // B (not the first writer) opens the global log by writing a record.
    asAccount(B);
    await writeRecord({
      type: 'proposal', id: 'm6a-global-prop', title: 'A global question',
      status: 'draft', communityId: 'global',
    });
    const entries = await logEntries(serverView, 'global');
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.some((e) => e.data.recordsCids?.length)).toBe(true);
  });
});
