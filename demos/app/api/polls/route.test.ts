import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { getServerSession } from 'next-auth/next';
import { pollStorage, voteStorage } from '@/lib/hybrid-storage-poll-vote';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { proposalStorage } from '@/lib/hybrid-storage-proposal';
import type { CommunityRulebook } from '../../../lib/core/records/rules';
import { GET, POST } from './route';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));

let community: any = null;
let proposal: any = null;
let polls: any[] = [];
let votes: any[] = [];

jest.mock('@/lib/hybrid-storage-poll-vote', () => ({
  pollStorage: {
    getAll: jest.fn(async () => polls),
    put: jest.fn(async (_id: string, p: any) => { polls.push(p); }),
  },
  voteStorage: { getAll: jest.fn(async () => votes) },
}));
jest.mock('@/lib/hybrid-storage-community', () => ({
  communityStorage: {
    get: jest.fn(async () => community),
    isMember: jest.fn(async (_id: string, userId: string) => community?.memberIds?.includes(userId) ?? false),
  },
}));
jest.mock('@/lib/hybrid-storage-proposal', () => ({
  proposalStorage: { get: jest.fn(async () => proposal) },
}));

// The route must snapshot the rules the engine enforces — the stored
// book plus adopted rule changes — so the governance wrapper is stubbed
// with a controllable value (defaults unless the test sets mockEffective).
let mockEffective: any = null;
type CommunityFixture = { memberIds: string[]; rules?: CommunityRulebook };
jest.mock('@/lib/records/governance', () => ({
  // Faithful stand-in: resolveCommunityRules(members, adopted overrides
  // ?? the community's stored book) — mockEffective plays adopted rules.
  effectiveRules: jest.fn(async (_v: any, communityId: string) => {
    const { resolveCommunityRules } = jest.requireActual<typeof import('../../../lib/core/records/rules')>('../../../lib/core/records/rules');
    const { communityStorage } = jest.requireMock<{
      communityStorage: { get(id: string): Promise<CommunityFixture | null> };
    }>('@/lib/hybrid-storage-community');
    const comm = await communityStorage.get(communityId);
    return resolveCommunityRules(comm?.memberIds?.length ?? 0, mockEffective ?? comm?.rules);
  }),
}));

const asUser = (id: string | null) =>
  jest.mocked(getServerSession).mockResolvedValue(id ? ({ user: { id } } as any) : (null as any));

const post = (body: unknown) =>
  new Request('https://example.test/api/polls', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
const get = (qs: string) => new Request(`https://example.test/api/polls${qs}`);

const DAY = 86_400_000;
const ballot = { options: [{ text: 'For' }, { text: 'Against' }], minSelections: 1, maxSelections: 1, type: 'SINGLE_CHOICE' };
const basePoll = (overrides: Record<string, unknown> = {}) => ({
  title: 'Test poll',
  status: 'PUBLISHED',
  isPublic: true,
  isAnonymous: false,
  startDate: null,
  endDate: null,
  tags: [],
  communityId: 'comm-1',
  proposalId: null,
  ruleProposal: null,
  ...ballot,
  ...overrides,
});

describe('POST /api/polls', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    polls = [];
    votes = [];
    community = { id: 'comm-1', memberIds: ['m1', 'm2', 'm3'], rules: {} };
    proposal = {
      id: 'prop-1',
      communityId: 'comm-1',
      authorId: 'm1',
      seconds: ['m2'],
      ruleProposal: { quorumPercent: 10 },
      createdAt: new Date(Date.now() - 10 * DAY).toISOString(),
      updatedAt: new Date(Date.now() - 10 * DAY).toISOString(),
    };
    asUser('m1');
  });

  it('rejects a poll with no community with a clear 400 instead of an engine error', async () => {
    const res = await POST(post({ ...basePoll(), communityId: null }) as any);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/community/i);
    expect(jest.mocked(pollStorage.put)).not.toHaveBeenCalled();
  });

  it('rejects community poll creation by a nonmember', async () => {
    community.memberIds = ['m2'];
    const res = await POST(post(basePoll()) as any);
    expect(res.status).toBe(403);
    expect(jest.mocked(pollStorage.put)).not.toHaveBeenCalled();
  });

  it('snapshots electorate and rules on a published community poll and forces the 7-day end', async () => {
    const res = await POST(post(basePoll()) as any);
    expect(res.status).toBe(201);
    const stored = jest.mocked(pollStorage.put).mock.calls[0][1] as any;
    expect(stored.eligibleVoterIds).toEqual(['m1', 'm2', 'm3']);
    expect(stored.eligibleVoterCount).toBe(3);
    expect(stored.ruleSnapshot).toMatchObject({ secondsRequired: 1, quorumPercent: 0, votingPeriodDays: 7, discussionPeriodDays: 7 });
    expect(new Date(stored.endDate).getTime() - new Date(stored.startDate).getTime()).toBe(7 * DAY);
    const body = await res.json();
    expect(body.eligibleVoterIds).toBeUndefined();
  });

  it('snapshots the adopted rules, not the stale stored book, after a rule change', async () => {
    mockEffective = {
      secondsRequired: 1, secondsPercent: 2, secondsWindowDays: 60,
      discussionPeriodDays: 0, votingPeriodDays: 1, quorumPercent: 0,
      ruleChangeThresholdPercent: 67, votingCooldownDays: 0,
      referendumPercent: 1, referendumWindowDays: 30, votingDays: null,
    };
    try {
      const res = await POST(post(basePoll()) as any);
      expect(res.status).toBe(201);
      const stored = jest.mocked(pollStorage.put).mock.calls.at(-1)![1] as any;
      // The stored book ({}) would resolve 7/7 — 0/1 proves the adopted
      // overrides were snapshotted.
      expect(stored.ruleSnapshot).toMatchObject({ discussionPeriodDays: 0, votingPeriodDays: 1 });
      expect(new Date(stored.endDate).getTime() - new Date(stored.startDate).getTime()).toBe(1 * DAY);
    } finally {
      mockEffective = null;
    }
  });

  it('forces anonymous:true — isAnonymous:false is ignored without the hatch', async () => {
    delete process.env.DEMOS_ALLOW_ATTRIBUTED_VOTES;
    const res = await POST(post(basePoll({ isAnonymous: false })) as any);
    expect(res.status).toBe(201);
    const stored = jest.mocked(pollStorage.put).mock.calls.at(-1)![1] as any;
    expect(stored.anonymous).toBe(true);
    expect(stored.isAnonymous).toBe(true);
  });

  it('test hatch honours isAnonymous:false', async () => {
    process.env.DEMOS_ALLOW_ATTRIBUTED_VOTES = '1';
    try {
      const res = await POST(post(basePoll({ isAnonymous: false })) as any);
      expect(res.status).toBe(201);
      const stored = jest.mocked(pollStorage.put).mock.calls.at(-1)![1] as any;
      expect(stored.anonymous).toBe(false);
    } finally {
      delete process.env.DEMOS_ALLOW_ATTRIBUTED_VOTES;
    }
  });

  it.each([
    ['comm-1', { communityId: 'other-comm' }],
    [null, { communityId: 'comm-1' }],
  ])('rejects proposal community mismatch (proposal %s, body %j)', async (propComm, patch) => {
    proposal = { ...proposal, communityId: propComm };
    const res = await POST(post(basePoll({ proposalId: 'prop-1', ...patch })) as any);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('The proposal does not belong to this community');
    expect(jest.mocked(pollStorage.put)).not.toHaveBeenCalled();
  });

  it('rejects a direct rules: marker and a client-supplied ruleProposal', async () => {
    const r1 = await POST(post(basePoll({ proposalId: 'rules:comm-1' })) as any);
    expect(r1.status).toBe(400);
    expect((await r1.json()).error).toBe('Rule changes must start as a proposal');
    const r2 = await POST(post(basePoll({ ruleProposal: { quorumPercent: 50 } })) as any);
    expect(r2.status).toBe(400);
    expect((await r2.json()).error).toBe('Rule changes must start as a proposal');
    expect(jest.mocked(pollStorage.put)).not.toHaveBeenCalled();
  });

  it('rejects a non-For/Against ballot for a proposal vote', async () => {
    const res = await POST(post(basePoll({ proposalId: 'prop-1', options: [{ text: 'Yes' }, { text: 'No' }] })) as any);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Proposal votes must be a single-choice For/Against ballot');
    expect(jest.mocked(pollStorage.put)).not.toHaveBeenCalled();
  });

  it('rejects a proposal short on seconds with 409 + secondsRequired', async () => {
    proposal.seconds = [];
    community.rules = { secondsRequired: 3 };
    const res = await POST(post(basePoll({ proposalId: 'prop-1' })) as any);
    expect(res.status).toBe(409);
    expect((await res.json()).secondsRequired).toBe(3);
  });

  it('counts only eligible member seconds: stale/duplicate/author seconds cannot open a vote', async () => {
    community.rules = { secondsRequired: 2 };
    proposal.seconds = ['m1', 'm2', 'm2', 'ghost']; // author, 1 member, dupe, ex-member
    const res = await POST(post(basePoll({ proposalId: 'prop-1' })) as any);
    expect(res.status).toBe(409);
    expect((await res.json()).secondsRequired).toBe(2);
    expect(jest.mocked(pollStorage.put)).not.toHaveBeenCalled();
  });

  it('restarts the discussion clock on edit: recent updatedAt blocks opening', async () => {
    proposal.updatedAt = new Date(Date.now() - DAY).toISOString(); // created 10d ago, edited 1d ago
    const res = await POST(post(basePoll({ proposalId: 'prop-1' })) as any);
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(new Date(body.discussionEndsAt).getTime()).toBe(new Date(proposal.updatedAt).getTime() + 7 * DAY);
  });

  it('opens a For/Against vote on a valid rule proposal, copying the authoritative payload', async () => {
    const res = await POST(post(basePoll({ proposalId: 'prop-1' })) as any);
    expect(res.status).toBe(201);
    const stored = jest.mocked(pollStorage.put).mock.calls[0][1] as any;
    expect(stored.ruleProposal).toEqual({ quorumPercent: 10 });
    expect(stored.options.map((o: any) => o.text).sort()).toEqual(['Against', 'For']);
  });

  it('rejects a second vote for the same proposal', async () => {
    polls = [{ id: 'existing', proposalId: 'prop-1' }];
    const res = await POST(post(basePoll({ proposalId: 'prop-1' })) as any);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('This proposal already has a vote');
  });
});

describe('GET /api/polls', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    votes = [];
    asUser('u1');
  });

  const stored = (overrides: Record<string, unknown> = {}) => ({
    id: 'p1',
    title: 'T',
    status: 'PUBLISHED',
    isPublic: true,
    createdById: 'u1',
    options: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }],
    createdAt: new Date().toISOString(),
    ...overrides,
  });

  it('?status=CLOSED returns only closed polls', async () => {
    polls = [stored({ id: 'open' }), stored({ id: 'closed', status: 'CLOSED' })];
    const res = await GET(get('?status=CLOSED') as any);
    const body = await res.json();
    expect(body.data.map((p: any) => p.id)).toEqual(['closed']);
  });

  it('proposalId lookup still returns an ended poll', async () => {
    polls = [stored({ id: 'ended', proposalId: 'prop-1', endDate: new Date(Date.now() - DAY).toISOString() })];
    const res = await GET(get('?proposalId=prop-1') as any);
    const body = await res.json();
    expect(body.data.map((p: any) => p.id)).toEqual(['ended']);
  });

  it('returns a CLOSED public linked poll and its recorded rule-change threshold', async () => {
    polls = [stored({
      id: 'closed-vote', proposalId: 'prop-1', status: 'CLOSED', createdById: 'other',
      ruleSnapshot: { ruleChangeThresholdPercent: 66.5 },
    })];
    const res = await GET(get('?proposalId=prop-1') as any);
    const body = await res.json();
    expect(body.data.map((p: any) => p.id)).toEqual(['closed-vote']);
    expect(body.data[0].ruleSnapshot.ruleChangeThresholdPercent).toBe(66.5);
  });

  it('hides a private linked poll from a non-eligible signed-in user', async () => {
    polls = [stored({ id: 'private-vote', proposalId: 'prop-1', isPublic: false, createdById: 'other', communityId: 'comm-1', eligibleVoterIds: ['m2'] })];
    community = { id: 'comm-1', memberIds: ['m2'] };
    const res = await GET(get('?proposalId=prop-1') as any);
    const body = await res.json();
    expect(body.data).toEqual([]);
  });

  it('lets a snapshotted eligible member see a private linked poll', async () => {
    polls = [stored({ id: 'private-vote', proposalId: 'prop-1', isPublic: false, createdById: 'other', eligibleVoterIds: ['u1', 'm2'] })];
    const res = await GET(get('?proposalId=prop-1') as any);
    const body = await res.json();
    expect(body.data.map((p: any) => p.id)).toEqual(['private-vote']);
  });

  it('?status=CLOSED returns ended polls that the default feed hides', async () => {
    const ended = new Date(Date.now() - DAY).toISOString();
    polls = [
      stored({ id: 'ended-closed', status: 'CLOSED', endDate: ended }),
      stored({ id: 'ended-published', status: 'PUBLISHED', endDate: ended }),
      stored({ id: 'open' }),
    ];
    const res = await GET(get('?status=CLOSED') as any);
    const body = await res.json();
    expect(body.data.map((p: any) => p.id)).toEqual(['ended-closed']);
  });

  it('hides private PUBLISHED polls from a signed-in outsider but shows them to eligible members', async () => {
    polls = [
      stored({ id: 'public', isPublic: true }),
      stored({ id: 'private', isPublic: false, createdById: 'other', communityId: 'comm-1', eligibleVoterIds: ['m2'] }),
      stored({ id: 'private-legacy', isPublic: false, createdById: 'other', communityId: 'comm-1' }),
      stored({ id: 'draft-other', status: 'DRAFT', isPublic: true, createdById: 'other' }),
      stored({ id: 'draft-mine', status: 'DRAFT', isPublic: false }),
    ];
    community = { id: 'comm-1', memberIds: ['m2'] };

    asUser('u1'); // outsider: not eligible, not a member, not creator
    let body = await (await GET(get('') as any)).json();
    expect(body.data.map((p: any) => p.id).sort()).toEqual(['draft-mine', 'public']);

    community.memberIds = ['m2', 'u1'];
    body = await (await GET(get('') as any)).json();
    // u1 is now a community member: sees the legacy no-snapshot private
    // poll but still not the snapshotted one that excluded them.
    expect(body.data.map((p: any) => p.id).sort()).toEqual(['draft-mine', 'private-legacy', 'public']);
  });

  it('shows anonymous visitors only public non-draft polls', async () => {
    polls = [
      stored({ id: 'public' }),
      stored({ id: 'closed-public', status: 'CLOSED' }),
      stored({ id: 'private', isPublic: false, createdById: 'other', eligibleVoterIds: ['anon'] }),
      stored({ id: 'draft', status: 'DRAFT' }),
    ];
    asUser(null);
    const body = await (await GET(get('') as any)).json();
    expect(body.data.map((p: any) => p.id).sort()).toEqual(['closed-public', 'public']);
  });
});

describe('GET /api/polls?state=ended — the Ended tab', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    votes = [];
    community = null;
    asUser('u1');
  });

  const stored = (overrides: Record<string, unknown> = {}) => ({
    id: 'p1',
    title: 'T',
    status: 'PUBLISHED',
    isPublic: true,
    createdById: 'u1',
    options: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }],
    createdAt: new Date().toISOString(),
    ...overrides,
  });

  const ids = (body: any) => body.data.map((p: any) => p.id).sort();

  it('returns closed, archived, and endDate-expired polls that the default feed drops', async () => {
    const past = new Date(Date.now() - DAY).toISOString();
    polls = [
      stored({ id: 'expired-published', status: 'PUBLISHED', endDate: past }),
      stored({ id: 'closed', status: 'CLOSED' }),
      stored({ id: 'archived', status: 'ARCHIVED', endDate: past }),
      stored({ id: 'active', status: 'PUBLISHED' }),
      stored({ id: 'scheduled', status: 'PUBLISHED', endDate: new Date(Date.now() + DAY).toISOString() }),
    ];

    const ended = await (await GET(get('?state=ended') as any)).json();
    expect(ids(ended)).toEqual(['archived', 'closed', 'expired-published']);

    // Same store, default feed: the expired poll is gone, actives remain.
    const feed = await (await GET(get('') as any)).json();
    expect(ids(feed)).toEqual(['active', 'closed', 'scheduled']);
    // Hmm — 'closed' has no endDate so it stays in the default feed;
    // only endDate-expired records are dropped there.
  });

  it('keeps the expired poll paginated like any other query', async () => {
    const past = new Date(Date.now() - DAY).toISOString();
    polls = [
      stored({ id: 'e1', status: 'CLOSED', endDate: past, createdAt: '2026-01-01T00:00:00Z' }),
      stored({ id: 'e2', status: 'CLOSED', endDate: past, createdAt: '2026-01-02T00:00:00Z' }),
      stored({ id: 'open', status: 'PUBLISHED' }),
    ];
    const page1 = await (await GET(get('?state=ended&limit=1&page=1') as any)).json();
    expect(page1.data.map((p: any) => p.id)).toEqual(['e2']);
    expect(page1.pagination).toEqual({ total: 2, page: 1, totalPages: 2 });
    const page2 = await (await GET(get('?state=ended&limit=1&page=2') as any)).json();
    expect(page2.data.map((p: any) => p.id)).toEqual(['e1']);
  });

  it('still enforces visibility: private ended polls stay hidden from outsiders', async () => {
    const past = new Date(Date.now() - DAY).toISOString();
    polls = [
      stored({ id: 'priv-ended', status: 'CLOSED', isPublic: false, createdById: 'other', communityId: 'comm-1', eligibleVoterIds: ['m2'], endDate: past }),
      stored({ id: 'pub-ended', status: 'CLOSED', endDate: past }),
    ];
    community = { id: 'comm-1', memberIds: ['m2'] };
    const body = await (await GET(get('?state=ended') as any)).json();
    expect(ids(body)).toEqual(['pub-ended']);

    asUser('m2');
    const eligible = await (await GET(get('?state=ended') as any)).json();
    expect(ids(eligible)).toEqual(['priv-ended', 'pub-ended']);
  });
});
