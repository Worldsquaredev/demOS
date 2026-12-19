/** @jest-environment node */
/**
 * M3a app-level tests: writeRecord auto-appends community-log entries,
 * checkpoints are emitted for new heads, and withdrawn ballots count
 * only once their withdrawal version is logged.
 */
import { mkTestAccount, asAccount, seedCommunity, type TestAccount } from '../../test-utils/accounts';
import { writeRecord, appendCommunityLog } from './write';
import { serverView } from './server-view';
import { logEntries, logHead, logPosition, checkpointHeads, headsHash } from '../../../lib/core/records/logchain';
import { pollBallots } from '../../../lib/core/records/views';
import hybridStorage from '../hybrid-storage';

let A: TestAccount; let B: TestAccount;

beforeAll(async () => {
  A = await mkTestAccount('m3a-a');
  B = await mkTestAccount('m3a-b');
});

describe('auto logging', () => {
  it('community + membership writes append hash-chained entries and a checkpoint', async () => {
    await seedCommunity(A, 'c-m3a', { members: [B] });
    const entries = await logEntries(serverView, 'c-m3a');
    // seq0 = community record, seq1 = owner membership, seq2 = B's membership
    expect(entries.map((e) => e.data.seq)).toEqual([0, 1, 2]);
    expect(entries[0].data.prevEntryCids).toEqual([]);
    expect(entries[1].data.prevEntryCids).toEqual([entries[0].cid]);
    expect(entries[2].data.prevEntryCids).toEqual([entries[1].cid]);
    const comm = await serverView.head('community', 'c-m3a');
    expect(entries[0].data.recordsCids).toContain(comm!.cid);
    const bm = await serverView.head('membership', `c-m3a|${B.accountId}`);
    expect(await logPosition(serverView, 'c-m3a', bm!.cid)).toBe(2);
    // the writing node witnesses its own head
    const cps = await serverView.heads('log-checkpoint', (d) => d.communityId === 'c-m3a');
    expect(cps.length).toBeGreaterThan(0);
    const head = (await logHead(serverView, 'c-m3a'))!;
    const cp = cps.find((c) => checkpointHeads(c.data).includes(head.cid));
    expect(cp).toBeTruthy();
    expect(cp!.data.headCids).toEqual([head.cid]);
    expect(cp!.data.headsHash).toBe(await headsHash('c-m3a', [head.cid]));
  });
});

describe('withdrawal gating', () => {
  it('a withdrawn ballot counts only after the withdrawal is logged', async () => {
    // private: the public-community voting cooldown would reject an
    // electorate member who joined moments ago.
    await seedCommunity(A, 'c-m3b', { visibility: 'private', members: [B] });
    asAccount(A);
    const poll = await writeRecord({
      type: 'poll', id: 'pl-m3b', title: 'q', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
      status: 'PUBLISHED', communityId: 'c-m3b',
      eligibleVoterIds: [A.accountId, B.accountId],
      startDate: new Date(Date.now() - 1000).toISOString(),
      endDate: new Date(Date.now() + 3600_000).toISOString(),
    });
    asAccount(B);
    const vote = await writeRecord({
      type: 'ballot', id: `pl-m3b|${B.accountId}`, pollId: 'pl-m3b',
      selections: ['o1'],
    });
    expect((await pollBallots(serverView, 'pl-m3b')).length).toBe(1);
    // Withdraw DIRECTLY through store() — validated + persisted but never
    // logged (writeRecord is what appends log entries). Unlogged
    // withdrawal must NOT retract the counted vote.
    const withdrawn = await hybridStorage.store({
      type: 'ballot', id: `pl-m3b|${B.accountId}`, pollId: 'pl-m3b',
      withdrawn: true,
      createdAt: new Date().toISOString(),
    }, undefined, undefined, undefined, vote.cid);
    expect((await pollBallots(serverView, 'pl-m3b')).length).toBe(1);
    // Once the withdrawal enters the community log it takes effect.
    await appendCommunityLog(withdrawn, B.accountId);
    expect((await pollBallots(serverView, 'pl-m3b')).length).toBe(0);
  });
});
