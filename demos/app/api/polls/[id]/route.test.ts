import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { getServerSession } from 'next-auth/next';
import { pollStorage } from '@/lib/hybrid-storage-poll-vote';
import { GET, PATCH, DELETE } from './route';
// engine enforcement covered by lib/core/records/engine.test.ts and m2b1/m2b2.test.ts
import { optOutOfEngine } from '@/test-utils/engine-opt-out';
optOutOfEngine();


jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@/lib/decisions', () => ({ rankedChoice: jest.fn() }));

let poll: any = null;
let community: any = null;
let votes: any[] = [];

jest.mock('@/lib/hybrid-storage-poll-vote', () => ({
  pollStorage: {
    get: jest.fn(async () => poll),
    update: jest.fn(async (_id: string, fields: any) => ({ ...poll, ...fields })),
    // Storage-level delete resolves the logical id to content hashes;
    // passing a cid would match nothing.
    delete: jest.fn(async (id: string) => {
      const removed = poll?.id === id;
      if (removed) poll = null;
      return removed;
    }),
  },
  voteStorage: { getAll: jest.fn(async () => votes) },
}));
// Membership and rules come from the shared views; derive them from the
// fixture community so the route's publish logic is exercised as before.
jest.mock('@/lib/records/governance', () => {
  const { resolveCommunityRules } = jest.requireActual('@/lib/community-governance') as any;
  return {
    membersOf: jest.fn(async () => new Map((community?.memberIds ?? []).map((id: string) => [id, 0]))),
    effectiveRules: jest.fn(async () => resolveCommunityRules(community?.memberIds?.length ?? 0, community?.rules)),
  };
});
jest.mock('@/lib/hybrid-storage-community', () => ({
  communityStorage: {
    get: jest.fn(async () => community),
    isMember: jest.fn(async (_id: string, userId: string) => community?.memberIds?.includes(userId) ?? false),
  },
}));

const params = { params: Promise.resolve({ id: 'poll-1' }) };
const req = (body: unknown) =>
  new Request('https://example.test/api/polls/poll-1', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
const asUser = (id: string) => jest.mocked(getServerSession).mockResolvedValue({ user: { id } } as any);
const DAY = 86_400_000;

describe('PATCH /api/polls/[id]', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    votes = [];
    community = { id: 'comm-1', memberIds: ['m1', 'm2'], rules: {} };
    poll = { id: 'poll-1', title: 'Draft poll', status: 'DRAFT', communityId: 'comm-1', createdById: 'm1', options: [] };
    asUser('m1');
  });

  it('publishes a community draft with electorate/rule snapshots and the adopted period', async () => {
    const res = await PATCH(req({ status: 'PUBLISHED' }) as any, params as any);
    expect(res.status).toBe(200);
    const fields = jest.mocked(pollStorage.update).mock.calls[0][1] as any;
    expect(fields.eligibleVoterIds).toEqual(['m1', 'm2']);
    expect(fields.eligibleVoterCount).toBe(2);
    expect(fields.ruleSnapshot.votingPeriodDays).toBe(7);
    expect(new Date(fields.endDate).getTime() - new Date(fields.startDate).getTime()).toBe(7 * DAY);
    const body = await res.json();
    expect(body.eligibleVoterIds).toBeUndefined();
  });

  it('rejects publishing when the creator is no longer a member', async () => {
    community.memberIds = ['m2'];
    const res = await PATCH(req({ status: 'PUBLISHED' }) as any, params as any);
    expect(res.status).toBe(403);
    expect(jest.mocked(pollStorage.update)).not.toHaveBeenCalled();
  });

  it('lets the creator close an open vote but not edit it', async () => {
    poll.status = 'PUBLISHED';
    expect((await PATCH(req({ status: 'CLOSED' }) as any, params as any)).status).toBe(200);
    expect((await PATCH(req({ title: 'New title' }) as any, params as any)).status).toBe(409);
    expect((await PATCH(req({ status: 'CLOSED', title: 'New title' }) as any, params as any)).status).toBe(409);
    expect((await PATCH(req({ status: 'DRAFT' }) as any, params as any)).status).toBe(409);
  });

  it('blocks publishing a linked-proposal draft that is not a For/Against ballot', async () => {
    poll = {
      ...poll,
      proposalId: 'prop-1',
      type: 'SINGLE_CHOICE',
      minSelections: 1,
      maxSelections: 1,
      options: [{ id: 'y', text: 'Yes' }, { id: 'n', text: 'No' }],
    };
    const res = await PATCH(req({ status: 'PUBLISHED' }) as any, params as any);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Proposal votes must be a single-choice For/Against ballot');
    expect(jest.mocked(pollStorage.update)).not.toHaveBeenCalled();
  });

  it('publishes a linked-proposal draft with a valid For/Against ballot', async () => {
    poll = {
      ...poll,
      proposalId: 'prop-1',
      type: 'SINGLE_CHOICE',
      minSelections: 1,
      maxSelections: 1,
      options: [{ id: 'f', text: 'For' }, { id: 'a', text: 'Against' }],
    };
    const res = await PATCH(req({ status: 'PUBLISHED' }) as any, params as any);
    expect(res.status).toBe(200);
    expect(jest.mocked(pollStorage.update)).toHaveBeenCalled();
  });

  it('rejects an invalid status value', async () => {
    const res = await PATCH(req({ status: 'BOGUS' }) as any, params as any);
    expect(res.status).toBe(400);
  });
});

describe('GET /api/polls/[id] visibility', () => {
  const getReq = () => new Request('https://example.test/api/polls/poll-1');

  beforeEach(() => {
    jest.clearAllMocks();
    votes = [];
    community = { id: 'comm-1', memberIds: ['m1', 'm2'], rules: {} };
    poll = {
      id: 'poll-1',
      title: 'Members only',
      status: 'PUBLISHED',
      isPublic: false,
      communityId: 'comm-1',
      createdById: 'm1',
      eligibleVoterIds: ['m1', 'm2'],
      options: [],
    };
  });

  it('404s a private poll for anonymous and signed-in outsiders', async () => {
    jest.mocked(getServerSession).mockResolvedValue(null as any);
    expect((await GET(getReq() as any, params as any)).status).toBe(404);

    asUser('outsider');
    expect((await GET(getReq() as any, params as any)).status).toBe(404);
  });

  it('serves a private poll to a snapshotted eligible voter and to the creator', async () => {
    asUser('m2');
    expect((await GET(getReq() as any, params as any)).status).toBe(200);
    asUser('m1');
    expect((await GET(getReq() as any, params as any)).status).toBe(200);
  });

  it('serves a legacy no-snapshot private poll to a current community member', async () => {
    delete poll.eligibleVoterIds;
    asUser('m2');
    expect((await GET(getReq() as any, params as any)).status).toBe(200);
    community.memberIds = ['m1'];
    expect((await GET(getReq() as any, params as any)).status).toBe(404);
  });

  it('keeps drafts creator-only and serves public polls to anyone', async () => {
    poll.status = 'DRAFT';
    poll.isPublic = true;
    asUser('m2');
    expect((await GET(getReq() as any, params as any)).status).toBe(404);
    asUser('m1');
    expect((await GET(getReq() as any, params as any)).status).toBe(200);

    poll.status = 'PUBLISHED';
    jest.mocked(getServerSession).mockResolvedValue(null as any);
    expect((await GET(getReq() as any, params as any)).status).toBe(200);
  });

  it.each([
    { snapshot: 67, current: 60, expected: 67, passed: false },
    { snapshot: 66.5, current: 80, expected: 66.5, passed: true },
    { snapshot: undefined, current: undefined, expected: 67, passed: false },
  ])('reports the $expected% rule applied to two For out of three with quorum met', async ({ snapshot, current, expected, passed }) => {
    const electorate = ['m1', 'm2', 'm3'];
    community = {
      ...community, memberIds: electorate,
      rules: { quorumPercent: 100, ruleChangeThresholdPercent: current },
    };
    poll = {
      ...poll, status: 'CLOSED', eligibleVoterIds: electorate, eligibleVoterCount: 3,
      ruleProposal: { votingPeriodDays: 5 },
      ruleSnapshot: snapshot === undefined ? undefined : { quorumPercent: 100, ruleChangeThresholdPercent: snapshot },
      options: [{ id: 'f', text: 'For' }, { id: 'a', text: 'Against' }],
    };
    votes = electorate.map((userId, i) => ({ pollId: poll.id, userId, optionId: i < 2 ? 'f' : 'a' }));
    asUser('m1');
    const res = await GET(getReq() as any, params as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.governanceOutcome).toMatchObject({
      approvalThresholdPercent: expected, forCount: 2, againstCount: 1,
      ballotsCast: 3, quorumRequired: 3, quorumMet: true, approvalMet: passed, passed,
    });
    expect(body.ruleApplied).toBe(passed);
  });
});

describe('DELETE /api/polls/[id]', () => {
  const delReq = () => new Request('https://example.test/api/polls/poll-1', { method: 'DELETE' });

  beforeEach(() => {
    jest.clearAllMocks();
    votes = [];
    poll = { id: 'poll-1', cid: 'cid-abc', title: 'T', status: 'DRAFT', createdById: 'm1', options: [] };
    asUser('m1');
  });

  it('deletes by logical id so storage actually removes the poll', async () => {
    const res = await DELETE(delReq() as any, params as any);
    expect(res.status).toBe(204);
    expect(jest.mocked(pollStorage.delete)).toHaveBeenCalledWith('poll-1');
    // Readback: the record is really gone.
    expect((await GET(new Request('https://example.test/api/polls/poll-1') as any, params as any)).status).toBe(404);
  });

  it('rejects deletion by a non-creator', async () => {
    asUser('m2');
    const res = await DELETE(delReq() as any, params as any);
    expect(res.status).toBe(403);
    expect(jest.mocked(pollStorage.delete)).not.toHaveBeenCalled();
    expect(poll).not.toBeNull();
  });

  it('refuses to delete a decision vote once it has opened, even for the creator', async () => {
    poll = { id: 'poll-1', title: 'T', status: 'PUBLISHED', createdById: 'm1', options: [], proposalId: 'prop-1' };
    const res = await DELETE(delReq() as any, params as any);
    expect(res.status).toBe(409);
    expect(jest.mocked(pollStorage.delete)).not.toHaveBeenCalled();
    expect(poll).not.toBeNull();
  });

  it('refuses to delete a decision vote after it closed', async () => {
    poll = { id: 'poll-1', title: 'T', status: 'CLOSED', createdById: 'm1', options: [], proposalId: 'prop-1' };
    const res = await DELETE(delReq() as any, params as any);
    expect(res.status).toBe(409);
    expect(jest.mocked(pollStorage.delete)).not.toHaveBeenCalled();
  });

  it('still lets the creator delete a proposal-linked draft that never opened', async () => {
    poll = { id: 'poll-1', title: 'T', status: 'DRAFT', createdById: 'm1', options: [], proposalId: 'prop-1' };
    const res = await DELETE(delReq() as any, params as any);
    expect(res.status).toBe(204);
    expect(jest.mocked(pollStorage.delete)).toHaveBeenCalledWith('poll-1');
  });

  it('still lets the creator delete an open ordinary poll', async () => {
    poll = { id: 'poll-1', title: 'T', status: 'PUBLISHED', createdById: 'm1', options: [] };
    const res = await DELETE(delReq() as any, params as any);
    expect(res.status).toBe(204);
  });
});
