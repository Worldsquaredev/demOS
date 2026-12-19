/** @jest-environment node */
// Poll voting through the real route, real storage and the real engine:
// one versioned `ballot` entry per voter (ADR 033), change = withdraw then
// vote again, withdrawal writes `withdrawn: true` instead of deleting.
import { describe, it, expect, beforeAll, beforeEach, jest } from '@jest/globals';
import { getServerSession } from 'next-auth/next';
import { POST, DELETE, GET } from './route';
import { mkTestAccount, asAccount, seedCommunity, sessionFor, type TestAccount } from '../../../../test-utils/accounts';
import { writeRecord } from '../../../../lib/records/write';
import { serverView } from '../../../../lib/records/server-view';
import { pollBallots } from '../../../../../lib/core/records/views';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));

const DAY = 86400000;
let owner: TestAccount, member: TestAccount, outsider: TestAccount;
let seq = 0;

beforeAll(async () => {
  owner = await mkTestAccount('vote-owner');
  member = await mkTestAccount('vote-member');
  outsider = await mkTestAccount('vote-outsider');
});

const req = (pollId: string, method: string, body?: unknown) =>
  new Request(`https://example.test/api/polls/${pollId}/vote`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
const params = (id: string) => ({ params: Promise.resolve({ id }) }) as any;
const as = (acct: TestAccount | null) => {
  void jest.mocked(getServerSession).mockResolvedValue(sessionFor(acct));
  if (acct) asAccount(acct);
};

/** A published private-community poll whose snapshot holds owner + member. */
async function openPoll(extra: Record<string, unknown> = {}) {
  const id = `vote-poll-${++seq}`;
  const communityId = `vote-c-${seq}`;
  await seedCommunity(owner, communityId, { visibility: 'private', members: [member] });
  asAccount(owner);
  await writeRecord({
    type: 'poll', id, title: 'Q', options: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }],
    pollType: 'SINGLE_CHOICE', minSelections: 1, maxSelections: 1, status: 'PUBLISHED', communityId,
    eligibleVoterIds: [owner.accountId, member.accountId],
    startDate: new Date(Date.now() - DAY).toISOString(),
    endDate: new Date(Date.now() + DAY).toISOString(),
    ...extra,
  });
  return id;
}

describe('POST/DELETE /api/polls/[id]/vote', () => {
  beforeEach(() => { jest.clearAllMocks(); });

  it('stores one ballot per voter with a receipt, and counts it', async () => {
    const id = await openPoll();
    as(member);
    const res = await POST(req(id, 'POST', { optionIds: ['a'] }), params(id));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.receipts).toHaveLength(1);
    expect(body.poll.options.find((o: any) => o.id === 'a').voteCount).toBe(1);
    const head = await serverView.head('ballot', `${id}|${member.accountId}`);
    expect(head?.data.selections).toEqual(['a']);
  });

  it('refuses a second ballot until the voter withdraws, then accepts the new choice', async () => {
    const id = await openPoll();
    as(member);
    expect((await POST(req(id, 'POST', { optionIds: ['a'] }), params(id))).status).toBe(200);
    expect((await POST(req(id, 'POST', { optionIds: ['b'] }), params(id))).status).toBe(400);
    expect((await DELETE(req(id, 'DELETE'), params(id))).status).toBe(200);
    expect(await pollBallots(serverView, id)).toHaveLength(0);
    expect((await POST(req(id, 'POST', { optionIds: ['b'] }), params(id))).status).toBe(200);
    const ballots = await pollBallots(serverView, id);
    expect(ballots).toHaveLength(1);
    expect(ballots[0].data.selections).toEqual(['b']);
    // Withdrawal is a new version, never a delete: history is kept.
    expect((await serverView.versions('ballot', `${id}|${member.accountId}`)).length).toBe(3);
  });

  it('returns the caller’s current ballot in the legacy per-option shape', async () => {
    const id = await openPoll();
    as(member);
    await POST(req(id, 'POST', { optionIds: ['b'] }), params(id));
    const mine = await (await GET(req(id, 'GET'), params(id))).json();
    expect(mine.map((v: any) => v.optionId)).toEqual(['b']);
    expect(mine[0].userId).toBe(member.accountId);
  });

  it('rejects voters outside the snapshot with no write', async () => {
    const id = await openPoll();
    as(outsider);
    const res = await POST(req(id, 'POST', { optionIds: ['a'] }), params(id));
    // M3c: the poll is sealed — a non-member can't even resolve it, so
    // the honest answer is 404 (not found), not a 403 that would confirm
    // the poll exists to outsiders.
    expect(res.status).toBe(404);
    expect(await serverView.head('ballot', `${id}|${outsider.accountId}`)).toBeUndefined();
  });

  it('refuses votes once voting has ended', async () => {
    const id = await openPoll({ endDate: new Date(Date.now() - 1000).toISOString() });
    as(member);
    expect((await POST(req(id, 'POST', { optionIds: ['a'] }), params(id))).status).toBe(400);
  });

  it('rejects duplicate option ids and multi-option single-choice ballots', async () => {
    const id = await openPoll();
    as(member);
    expect((await POST(req(id, 'POST', { optionIds: ['a', 'a'] }), params(id))).status).toBe(400);
    expect((await POST(req(id, 'POST', { optionIds: ['a', 'b'] }), params(id))).status).toBe(400);
    expect(await serverView.head('ballot', `${id}|${member.accountId}`)).toBeUndefined();
  });

  it('404s a withdrawal when the voter has no live ballot', async () => {
    const id = await openPoll();
    as(member);
    expect((await DELETE(req(id, 'DELETE'), params(id))).status).toBe(404);
  });

  it('resolves a choice-stage poll’s derived options before validating the ballot', async () => {
    const proposalId = `vote-prop-${++seq}`;
    const id = `${proposalId}|choice`;
    const communityId = `vote-c-${seq}`;
    asAccount(owner);
    await writeRecord({
      type: 'community', id: communityId, name: communityId, visibility: 'public',
      rules: { decisionMethod: 'consent' },
    });
    await writeRecord({
      type: 'membership', id: `${communityId}|${owner.accountId}`,
      communityId, accountId: owner.accountId, status: 'joined',
    });
    asAccount(member);
    await writeRecord({
      type: 'membership', id: `${communityId}|${member.accountId}`,
      communityId, accountId: member.accountId, status: 'joined',
    });
    asAccount(owner);
    await writeRecord({
      type: 'proposal', id: proposalId, title: 'P', description: 'd',
      options: ['Red', 'Blue'],
      communityId, authorId: owner.accountId, ownerId: owner.accountId,
    });
    await writeRecord({
      type: 'poll', id, title: 'Q', stage: 'choice', proposalId, anonymous: true,
      options: [{ id: `${id}|opt0`, text: 'Red' }, { id: `${id}|opt1`, text: 'Blue' }, { id: `${id}|neither`, text: 'Neither' }],
      pollType: 'RANKED_CHOICE', minSelections: 1, maxSelections: 3, status: 'PUBLISHED', communityId,
      eligibleVoterIds: [owner.accountId, member.accountId].sort(),
      startDate: new Date(Date.now() - DAY).toISOString(),
      // The stage window must leave at least the 24 h minimum notice after
      // the record's own timestamp, which is stamped after this line: a
      // minute of headroom, or a timestamp boundary in between fails it.
      endDate: new Date(Date.now() + DAY + 60_000).toISOString(),
    });
    as(member);
    const res = await POST(req(id, 'POST', {
      optionIds: [`${id}|opt0`, `${id}|neither`],
      rank: { [`${id}|opt0`]: 1, [`${id}|neither`]: 2 },
    }), params(id));
    expect(res.status).toBe(202);
  });

  it('401s anonymous voters', async () => {
    const id = await openPoll();
    as(null);
    expect((await POST(req(id, 'POST', { optionIds: ['a'] }), params(id))).status).toBe(401);
  });
});
