import { describe, it, expect, beforeEach, jest } from '@jest/globals';
// engine enforcement covered by lib/core/records/engine.test.ts and m2b1.test.ts
import { optOutOfEngine } from '@/test-utils/engine-opt-out';
optOutOfEngine();
jest.mock('@/lib/records/write', () => require('@/test-utils/records-mocks').writeModule);
jest.mock('@/lib/records/entries', () => require('@/test-utils/records-mocks').entriesModule);
jest.mock('@/lib/records/server-view', () => require('@/test-utils/records-mocks').serverViewModule);
import { getServerSession } from 'next-auth/next';
import { GET } from './route';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));

let community: any = null;
let polls: any[] = [];
let proposals: any[] = [];
let elections: any[] = [];

jest.mock('@/lib/hybrid-storage-community', () => ({
  communityStorage: {
    get: jest.fn(async () => community),
    isMember: jest.fn(async (_id: string, userId: string) => community?.memberIds?.includes(userId) ?? false),
  },
}));
jest.mock('@/lib/hybrid-storage-proposal', () => ({
  proposalStorage: { getAll: jest.fn(async () => proposals) },
}));
jest.mock('@/lib/hybrid-storage-poll-vote', () => ({
  pollStorage: { getAll: jest.fn(async () => polls) },
}));
jest.mock('@/lib/hybrid-storage-election', () => ({
  electionStorage: { getAll: jest.fn(async () => elections) },
}));
jest.mock('@/lib/prisma', () => ({
  prisma: { user: { findMany: jest.fn(async () => []) } },
}));

const params = { params: Promise.resolve({ id: 'comm-1' }) };
const req = () => new Request('https://example.test/api/communities/comm-1');
const asUser = (id: string | null) =>
  jest.mocked(getServerSession).mockResolvedValue(id ? ({ user: { id } } as any) : (null as any));

describe('GET /api/communities/[id]', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    community = { id: 'comm-1', name: 'C', memberIds: ['m1', 'm2'], createdById: 'm1', createdAt: '2026-01-01' };
    polls = [{
      id: 'poll-1',
      communityId: 'comm-1',
      title: 'V',
      status: 'PUBLISHED',
      isPublic: true,
      eligibleVoterIds: ['m1', 'm2'],
      eligibleVoterCount: 2,
      ruleSnapshot: { quorumPercent: 10, votingPeriodDays: 7 },
    }];
    proposals = [];
    elections = [];
    asUser('m1');
  });

  it('never exposes eligibleVoterIds but keeps count and rule snapshot', async () => {
    const res = await GET(req() as any, params as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.polls).toHaveLength(1);
    expect(body.polls[0].eligibleVoterIds).toBeUndefined();
    expect(body.polls[0].eligibleVoterCount).toBe(2);
    expect(body.polls[0].ruleSnapshot).toEqual({ quorumPercent: 10, votingPeriodDays: 7 });
    expect(JSON.stringify(body)).not.toContain('eligibleVoterIds');
  });
});

describe('GET /api/communities/[id] record-level visibility', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    community = { id: 'comm-1', name: 'C', memberIds: ['m1', 'm2', 'm3'], createdById: 'm1', createdAt: '2026-01-01' };
    polls = [
      { id: 'pub', communityId: 'comm-1', title: 'Pub', status: 'PUBLISHED', isPublic: true, options: [] },
      { id: 'priv', communityId: 'comm-1', title: 'Priv', status: 'PUBLISHED', isPublic: false, createdById: 'm1', eligibleVoterIds: ['m1', 'm2'], options: [] },
      { id: 'priv-legacy', communityId: 'comm-1', title: 'PrivLegacy', status: 'PUBLISHED', isPublic: false, createdById: 'other', options: [] },
      { id: 'draft', communityId: 'comm-1', title: 'Draft', status: 'DRAFT', isPublic: true, createdById: 'm2', options: [] },
      { id: 'other', communityId: 'comm-2', title: 'Other', status: 'PUBLISHED', isPublic: true, options: [] },
    ];
    proposals = [
      {
        id: 'prop-pub', communityId: 'comm-1', title: 'Published prop', status: 'published',
        authorId: 'm1', author: { id: 'm1', name: 'Alice', email: 'alice@example.com', image: null },
        collaborators: [{ userId: 'm1', role: 'admin', invitedBy: { id: 'm1', email: 'alice@example.com' } }],
        seconds: ['m2'],
      },
      {
        id: 'prop-draft', communityId: 'comm-1', title: 'Draft prop', status: 'draft',
        authorId: 'm2', author: { id: 'm2', name: 'Bob', email: 'bob@example.com' },
      },
      {
        id: 'prop-nostatus', communityId: 'comm-1', title: 'Unsaved-status prop',
        authorId: 'm2', author: { id: 'm2', name: 'Bob', email: 'bob@example.com' },
      },
    ];
    elections = [
      { id: 'el-live', communityId: 'comm-1', title: 'Live', status: 'SCHEDULED', isPublic: true, candidates: [{ id: 'c1', userId: 'm1', approved: true }] },
      { id: 'el-priv', communityId: 'comm-1', title: 'Priv el', status: 'SCHEDULED', isPublic: false, createdBy: 'm1', eligibleVoterIds: ['m1'], candidates: [] },
      { id: 'el-priv-legacy', communityId: 'comm-1', title: 'Priv legacy el', status: 'SCHEDULED', isPublic: false, createdBy: 'other', candidates: [] },
      { id: 'el-draft', communityId: 'comm-1', title: 'Draft el', status: 'DRAFT', candidates: [] },
    ];
  });

  const pollIds = (body: any) => body.polls.map((p: any) => p.id).sort();
  const proposalIds = (body: any) => body.proposals.map((p: any) => p.id).sort();
  const electionIds = (body: any) => body.elections.map((e: any) => e.id).sort();

  it('shows anonymous visitors only public non-draft records', async () => {
    asUser(null);
    const body = await (await GET(req() as any, params as any)).json();
    expect(pollIds(body)).toEqual(['pub']);
    expect(proposalIds(body)).toEqual(['prop-pub']);
    expect(electionIds(body)).toEqual(['el-live']);
  });

  it('treats a signed-in outsider like an anonymous visitor', async () => {
    asUser('outsider');
    const body = await (await GET(req() as any, params as any)).json();
    expect(pollIds(body)).toEqual(['pub']);
    expect(proposalIds(body)).toEqual(['prop-pub']);
    expect(electionIds(body)).toEqual(['el-live']);
  });

  it('denies anonymous visitors private scheduled/active elections', async () => {
    asUser(null);
    const body = await (await GET(req() as any, params as any)).json();
    expect(electionIds(body)).not.toContain('el-priv');
    expect(electionIds(body)).not.toContain('el-priv-legacy');
    expect(electionIds(body)).not.toContain('el-draft');
  });

  it('shows members the records their own eligibility allows — membership does not bypass drafts or snapshots', async () => {
    asUser('m2');
    let body = await (await GET(req() as any, params as any)).json();
    // m2 created the draft poll and is in the private poll's snapshot.
    expect(pollIds(body)).toEqual(['draft', 'priv', 'priv-legacy', 'pub']);
    expect(proposalIds(body)).toEqual(['prop-draft', 'prop-nostatus', 'prop-pub']);
    // m2 is a member (draft + legacy private elections) but not in
    // el-priv's snapshot and not its creator.
    expect(electionIds(body)).toEqual(['el-draft', 'el-live', 'el-priv-legacy']);

    asUser('m1'); // community creator; poll 'draft' creator is m2, 'priv' creator is m1
    body = await (await GET(req() as any, params as any)).json();
    expect(pollIds(body)).toEqual(['priv', 'priv-legacy', 'pub']);
    // m1 created el-priv; sees every election except none — draft via
    // membership, el-priv via creator, legacy via membership, live public.
    expect(electionIds(body)).toEqual(['el-draft', 'el-live', 'el-priv', 'el-priv-legacy']);
  });

  it('hides a private poll/election from a member the snapshot excludes', async () => {
    asUser('m3'); // member, but in no electorate snapshot and creator of nothing
    const body = await (await GET(req() as any, params as any)).json();
    expect(pollIds(body)).toEqual(['priv-legacy', 'pub']);
    expect(electionIds(body)).toEqual(['el-draft', 'el-live', 'el-priv-legacy']);
  });

  it('strips author emails and embedded inviter records from proposals', async () => {
    asUser('m1');
    const body = await (await GET(req() as any, params as any)).json();
    const prop = body.proposals.find((p: any) => p.id === 'prop-pub');
    expect(prop.author).toEqual({ name: 'Alice' });
    expect(prop.authorId).toBe('m1');
    expect(prop.collaborators[0].invitedBy).toBeUndefined();
    expect(JSON.stringify(body.proposals)).not.toContain('alice@example.com');
    expect(JSON.stringify(body.proposals)).not.toContain('bob@example.com');
  });
});
