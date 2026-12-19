/** @jest-environment node */
// M2b-2 real-engine tests: every write goes through writeRecord into the
// shared in-memory store — no engine opt-out.
import { mkTestAccount, asAccount, seedCommunity, seedProposal, sessionFor } from '../../test-utils/accounts';
import { writeRecord, RecordRejected } from './write';
import { serverView } from './server-view';
import { pollBallots, electionBallots } from '../../../lib/core/records/views';
import hybridStorage from '../hybrid-storage';
import { CryptoUtilsViem } from '../../../lib/hybrid/crypto';
import type { SignedObject } from '../../../lib/hybrid/storage/types';
import type { TestAccount } from '../../test-utils/accounts';

let author: TestAccount, voter: TestAccount, ghost: TestAccount;
const DAY = 86400000;

beforeAll(async () => {
  author = await mkTestAccount('author');
  voter = await mkTestAccount('voter');
  ghost = await mkTestAccount('ghost');
});

const now = () => new Date().toISOString();
const future = (d = 7) => new Date(Date.now() + d * DAY).toISOString();
const past = (d = 7) => new Date(Date.now() - d * DAY).toISOString();

let cidSeq = 0;
async function mkPoll(_c?: string, extra: any = {}) {
  const communityId = `pc-${++cidSeq}`;
  await seedCommunity(author, communityId, { visibility: 'private', members: [voter] });
  asAccount(author);
  await writeRecord({
    type: 'poll', id: extra.id ?? 'poll-1', options: [{ id: 'o1', text: 'A' }, { id: 'o2', text: 'B' }],
    maxSelections: 1, status: 'PUBLISHED', communityId,
    eligibleVoterIds: [voter.accountId],
    startDate: past(1), endDate: future(1),
    ...extra,
  });
  return extra.id ?? 'poll-1';
}

async function mkElection(communityId: string) {
  asAccount(author);
  await writeRecord({
    type: 'election', id: 'el-1', title: 'E', communityId, status: 'IN_PROGRESS',
    eligibleVoterIds: [author.accountId, voter.accountId],
    candidateSnapshotIds: [voter.accountId],
    startDate: past(1), endDate: future(1),
  });
}

it('ineligible ballot → rejected and not stored', async () => {
  await mkPoll();
  asAccount(ghost);
  await expect(writeRecord({
    type: 'ballot', id: 'poll-1|x', pollId: 'poll-1', selections: ['o1'],
  })).rejects.toThrow(RecordRejected);
  expect(await serverView.head('ballot', 'poll-1|x')).toBeUndefined();
});

it('vote change and withdrawal produce correct counts', async () => {
  await mkPoll(undefined, { id: 'poll-c' });
  asAccount(voter);
  const b1 = await writeRecord({ type: 'ballot', id: `poll-c|${voter.accountId}`, pollId: 'poll-c', selections: ['o1'] });
  // Change the vote — a new version on the same entry id.
  await writeRecord({ type: 'ballot', id: `poll-c|${voter.accountId}`, pollId: 'poll-c', selections: ['o2'] }, { previousCid: b1.cid });
  let ballots = await pollBallots(serverView, 'poll-c');
  expect(ballots.length).toBe(1);
  expect(ballots[0].data.selections).toEqual(['o2']);
  // Withdraw — still counts as 0 live ballots.
  const head = await serverView.head('ballot', `poll-c|${voter.accountId}`);
  await writeRecord({ type: 'ballot', id: `poll-c|${voter.accountId}`, pollId: 'poll-c', withdrawn: true }, { previousCid: head!.cid });
  ballots = await pollBallots(serverView, 'poll-c');
  expect(ballots.length).toBe(0);
});

it('ballot after endDate rejected', async () => {
  asAccount(author);
  await writeRecord({
    type: 'poll', id: 'poll-e', options: [{ id: 'o1' }], maxSelections: 1,
    status: 'PUBLISHED', startDate: past(2), endDate: past(1),
    eligibleVoterIds: [voter.accountId],
  });
  asAccount(voter);
  await expect(writeRecord({ type: 'ballot', id: `poll-e|${voter.accountId}`, pollId: 'poll-e', selections: ['o1'] }))
    .rejects.toThrow(RecordRejected);
});

it('election open without approved candidates rejected', async () => {
  await seedCommunity(author, 'comm-e', { visibility: 'private' });
  asAccount(author);
  await expect(writeRecord({
    type: 'election', id: 'el-1', title: 'E', communityId: 'comm-e', status: 'IN_PROGRESS',
    eligibleVoterIds: [author.accountId], candidateSnapshotIds: [ghost.accountId],
  })).rejects.toThrow(RecordRejected);
});

it('comment on an unreadable private target rejected', async () => {
  await seedCommunity(author, 'priv-c', { visibility: 'private' });
  asAccount(author);
  await writeRecord({ type: 'proposal', id: 'priv-p', title: 'p', communityId: 'priv-c', status: 'published' });
  asAccount(ghost); // not a member — can't read, so can't comment
  await expect(writeRecord({ type: 'comment', id: 'cm-1', targetType: 'proposal', targetId: 'priv-p', body: 'hi' }))
    .rejects.toThrow(RecordRejected);
});

it('forged ballot from a peer rejected on ingest', async () => {
  await mkPoll(undefined, { id: 'poll-f' });
  const forged = await CryptoUtilsViem.createSignedObject(
    {
      type: 'ballot', id: `poll-f|${voter.accountId}`, pollId: 'poll-f',
      selections: ['o2'],
      authorId: voter.accountId, chainSeq: 0, createdAt: now(),
    },
    // Signed by a DIFFERENT device key than the entry's account.
    ghost.device.privateKey, ghost.device.address, {},
  );
  const r = await hybridStorage.ingest(forged as any);
  expect(r).toBe('unauthorized');
  expect(await serverView.head('ballot', `poll-f|${voter.accountId}`)).toBeUndefined();
});

it('receipt lookup works and does not expose the voter', async () => {
  await mkPoll(undefined, { id: 'poll-r' });
  asAccount(voter);
  const signed = await writeRecord({ type: 'ballot', id: `poll-r|${voter.accountId}`, pollId: 'poll-r', selections: ['o1'] });
  // M4a: the receipt is the stored version's cid (the envelope cid when
  // private community seals the ballot into an envelope).
  const receipt = signed.cid;
  const { verifyReceipt } = await import('../vote-verification');
  const res = await verifyReceipt(receipt, voter.accountId);
  expect(res.found).toBe(true);
  expect(res.verified).toBe(true);
  expect(res.kind).toBe('poll');
  expect(res.optionIds).toEqual(['o1']);
  // An outsider gets the same not-found as an unknown receipt, and no
  // response ever carries authorId/voterId.
  const outsider = await verifyReceipt(receipt, ghost.accountId);
  expect(outsider.found).toBe(false);
  // No voter-identifying fields anywhere in the response.
  expect(JSON.stringify(res)).not.toMatch(/"(authorId|voterId|userId|accountId)":/);
});
