/** @jest-environment node */
// M4a public recount for elections: counted ballot cids + digest +
// totals identical to the results route's computation. Private
// elections 404 for outsiders like the detail route.
import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import { getServerSession } from 'next-auth/next';
import { GET } from './route';
import { mkTestAccount, asAccount, seedCommunity, sessionFor, type TestAccount } from '../../../../test-utils/accounts';
import { writeRecord } from '../../../../lib/records/write';
import { serverView } from '../../../../lib/records/server-view';
import { countedBallots } from '../../../../../lib/core/records/inclusion';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));

const DAY = 86400000;
let owner: TestAccount, voter: TestAccount, outsider: TestAccount;
let seq = 0;

beforeAll(async () => {
  owner = await mkTestAccount('et-owner');
  voter = await mkTestAccount('et-voter');
  outsider = await mkTestAccount('et-outsider');
});

const req = (id: string) => new Request(`https://example.test/api/elections/${id}/tally`) as any;
const params = (id: string) => ({ params: Promise.resolve({ electionId: id }) }) as any;
const as = (acct: TestAccount | null) => {
  void jest.mocked(getServerSession).mockResolvedValue(sessionFor(acct));
  if (acct) asAccount(acct);
};

async function openElection(extra: Record<string, unknown> = {}) {
  const id = `et-el-${++seq}`;
  const communityId = `et-c-${seq}`;
  await seedCommunity(owner, communityId, { visibility: 'private', members: [voter] });
  asAccount(owner);
  const draft = await writeRecord({
    type: 'election', id, title: 'E', communityId, status: 'DRAFT',
    electionType: 'FIRST_PAST_THE_POST',
    startDate: new Date(Date.now() - DAY).toISOString(),
    endDate: new Date(Date.now() + DAY).toISOString(),
  });
  // The nominee writes their own candidacy; the election owner approves.
  asAccount(voter);
  await writeRecord({ type: 'candidacy', id: `${id}|${voter.accountId}`, electionId: id, status: 'nominated' });
  asAccount(owner);
  await writeRecord({ type: 'candidacy-approval', id: `${id}|${voter.accountId}`, electionId: id, candidateId: voter.accountId, approved: true });
  await writeRecord({
    type: 'election', id, title: 'E', communityId, status: 'IN_PROGRESS',
    ownerId: owner.accountId,
    electionType: 'FIRST_PAST_THE_POST',
    eligibleVoterIds: [owner.accountId, voter.accountId],
    candidateSnapshotIds: [voter.accountId],
    candidates: [{ id: voter.accountId, name: 'V', approved: true, userId: voter.accountId }],
    startDate: new Date(Date.now() - DAY).toISOString(),
    endDate: new Date(Date.now() + DAY).toISOString(),
    ...extra,
  }, { previousCid: draft.cid });
  return { id, communityId };
}

it('returns the counted ballot receipt, digest, and the shared totals', async () => {
  const { id } = await openElection();
  asAccount(voter);
  const b = await writeRecord({ type: 'election-ballot', id: `${id}|${voter.accountId}`, electionId: id, selections: [voter.accountId] });
  const receipt = b.cid;

  as(owner);
  const res = await GET(req(id), params(id));
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(body.id).toBe(id);
  expect(body.ballotsCounted).toBe(1);
  expect(body.counted.map((c: any) => c.cid)).toEqual([receipt]);
  expect(JSON.stringify(body)).not.toMatch(/"(authorId|voterId|userId|accountId)":/);

  const { digest } = await countedBallots(serverView, 'election', id);
  expect(body.digest).toBe(digest);
  expect(body.totals.totalVotes).toBe(1);
  expect(body.totals.method).toBe('plurality');
  expect(body.totals.winners).toEqual([voter.accountId]);
});

it('outsiders get the detail route’s 404 on a private election', async () => {
  const { id } = await openElection();
  as(outsider);
  expect((await GET(req(id), params(id))).status).toBe(404);
});

it('404s unknown elections', async () => {
  as(owner);
  expect((await GET(req('no-such-election'), params('no-such-election'))).status).toBe(404);
});
