/** @jest-environment node */
// M4a public recount: /api/polls/[id]/tally returns the counted ballot
// cids, their digest, and the same totals the detail route reports.
// Private polls 404 for outsiders exactly like the detail route.
import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import { getServerSession } from 'next-auth/next';
import { GET } from './route';
import { GET as detailGET } from '../route';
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
  owner = await mkTestAccount('tally-owner');
  voter = await mkTestAccount('tally-voter');
  outsider = await mkTestAccount('tally-outsider');
});

const req = (id: string) => new Request(`https://example.test/api/polls/${id}/tally`) as any;
const params = (id: string) => ({ params: Promise.resolve({ id }) }) as any;
const as = (acct: TestAccount | null) => {
  void jest.mocked(getServerSession).mockResolvedValue(sessionFor(acct));
  if (acct) asAccount(acct);
};

async function openPoll(extra: Record<string, unknown> = {}) {
  const id = `tally-poll-${++seq}`;
  const communityId = `tally-c-${seq}`;
  await seedCommunity(owner, communityId, { visibility: 'private', members: [voter] });
  asAccount(owner);
  await writeRecord({
    type: 'poll', id, title: 'Q', options: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }],
    pollType: 'SINGLE_CHOICE', minSelections: 1, maxSelections: 1, status: 'PUBLISHED', communityId,
    eligibleVoterIds: [owner.accountId, voter.accountId],
    startDate: new Date(Date.now() - DAY).toISOString(),
    endDate: new Date(Date.now() + DAY).toISOString(),
    ...extra,
  });
  return { id, communityId };
}

it('returns every counted ballot, the digest, and the detail route’s totals', async () => {
  const { id } = await openPoll();
  asAccount(voter);
  const b = await writeRecord({ type: 'ballot', id: `${id}|${voter.accountId}`, pollId: id, selections: ['a'] });
  const receipt = b.cid;

  as(owner);
  const res = await GET(req(id), params(id));
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(body.id).toBe(id);
  expect(body.ballotsCounted).toBe(1);
  expect(body.counted.map((c: any) => c.cid)).toEqual([receipt]);
  expect(body.counted[0].selections).toEqual(['a']);
  expect(body.logged).toBe(1);
  expect(body.unlogged).toBe(0);
  expect(JSON.stringify(body)).not.toMatch(/"(authorId|voterId|userId|accountId)":/);

  // Digest matches the core recount and totals match the detail route.
  const { digest } = await countedBallots(serverView, 'poll', id);
  expect(body.digest).toBe(digest);
  const detail = await (await detailGET(req(id), params(id))).json();
  expect(body.totals.totalVotes).toBe(detail.totalVotes);
  expect(body.totals.options).toEqual(detail.options);
});

it('a changed vote recounts to the new receipt only', async () => {
  const { id } = await openPoll();
  asAccount(voter);
  const b1 = await writeRecord({ type: 'ballot', id: `${id}|${voter.accountId}`, pollId: id, selections: ['a'] });
  const b2 = await writeRecord({ type: 'ballot', id: `${id}|${voter.accountId}`, pollId: id, selections: ['b'] }, { previousCid: b1.cid });
  as(owner);
  const body = await (await GET(req(id), params(id))).json();
  expect(body.counted.map((c: any) => c.cid)).toEqual([b2.cid]);
  expect(body.totals.options.find((o: any) => o.id === 'b').voteCount).toBe(1);
});

it('outsiders get the detail route’s 404 on a private poll', async () => {
  const { id } = await openPoll();
  as(outsider);
  expect((await GET(req(id), params(id))).status).toBe(404);
});

it('404s unknown polls', async () => {
  as(owner);
  expect((await GET(req('no-such-poll'), params('no-such-poll'))).status).toBe(404);
});
