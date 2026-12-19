import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { GET, POST } from './route';
import { getServerSession } from 'next-auth/next';
import { electionStorage, electionVoteQuery } from '@/lib/hybrid-storage-election';
import { communityStorage } from '@/lib/hybrid-storage-community';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));

let elections: any[] = [];
let community: any = null;

let votes: any[] = [];
jest.mock('@/lib/hybrid-storage-election', () => ({
  electionStorage: {
    getAll: jest.fn(async () => elections),
    put: jest.fn(async (_id: string, e: any) => { elections.push(e); }),
  },
  electionVoteQuery: {
    count: jest.fn(async () => votes.length),
    all: jest.fn(async () => votes),
  },
}));
// Anonymous elections count through anonTally (lib/election-results).
let anonTallyResult: any = { phase: 'open', ballots: 0, choices: [] };
jest.mock('../../../lib/core/voting/anon', () => ({
  anonTally: jest.fn(async () => anonTallyResult),
}));
jest.mock('@/lib/records/server-view', () => ({ serverView: {} }));
jest.mock('@/lib/hybrid-storage-community', () => ({
  communityStorage: {
    get: jest.fn(async () => community),
    isMember: jest.fn(async (_id: string, uid: string) => community?.memberIds?.includes(uid) ?? false),
  },
}));

const asUser = (id: string | null) =>
  jest.mocked(getServerSession).mockResolvedValue(id ? ({ user: { id } } as any) : (null as any));

const DAY = 86_400_000;

const post = (body: unknown) =>
  new Request('https://example.test/api/elections', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
const get = (qs = '') => new Request(`https://example.test/api/elections${qs}`);

const validBody = (over: Record<string, unknown> = {}) => ({
  title: 'Board election',
  description: 'Elect the community board for the next term.',
  type: 'FIRST_PAST_THE_POST',
  startDate: new Date(Date.now() + DAY).toISOString(),
  endDate: new Date(Date.now() + 2 * DAY).toISOString(),
  isPublic: true,
  isAnonymous: true,
  terms: ['Serve for one year'],
  communityId: 'comm-1',
  ...over,
});

const stored = (over: Record<string, unknown> = {}) => ({
  id: 'e1',
  title: 'Board election',
  description: 'Elect the board.',
  electionType: 'FIRST_PAST_THE_POST',
  status: 'SCHEDULED',
  isPublic: true,
  isAnonymous: true,
  startDate: new Date(Date.now() + DAY).toISOString(),
  endDate: new Date(Date.now() + 2 * DAY).toISOString(),
  createdBy: 'm1',
  communityId: 'comm-1',
  candidates: [{ id: 'c1', userId: 'm2', name: 'Ann', approved: true, approvedBy: 'm1' }],
  eligibleVoterIds: ['m1', 'm2'],
  eligibleVoterCount: 2,
  terms: [{ id: 't1', content: 'term', version: 1 }],
  createdAt: new Date().toISOString(),
  ...over,
});

describe('POST /api/elections', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    elections = [];
    community = { id: 'comm-1', name: 'C', memberIds: ['m1', 'm2', 'm3'] };
    asUser('m1');
  });

  it('requires a signed-in member', async () => {
    asUser(null);
    const res = await POST(post(validBody()) as any);
    expect(res.status).toBe(401);
    expect(jest.mocked(electionStorage.put)).not.toHaveBeenCalled();
  });

  it('returns 404 when the community does not exist', async () => {
    community = null;
    const res = await POST(post(validBody()) as any);
    expect(res.status).toBe(404);
    expect(jest.mocked(electionStorage.put)).not.toHaveBeenCalled();
  });

  it('returns 403 when the creator is not a community member', async () => {
    community.memberIds = ['m2', 'm3'];
    const res = await POST(post(validBody()) as any);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('Only community members can create elections here');
    expect(jest.mocked(electionStorage.put)).not.toHaveBeenCalled();
  });

  it('rejects an unsupported election type', async () => {
    const res = await POST(post(validBody({ type: 'PROPORTIONAL_REPRESENTATION' })) as any);
    expect(res.status).toBe(400);
    expect(jest.mocked(electionStorage.put)).not.toHaveBeenCalled();
  });

  it('rejects client-supplied internal fields (strict body)', async () => {
    const res = await POST(post(validBody({ eligibleVoterIds: ['m1'], status: 'IN_PROGRESS' })) as any);
    expect(res.status).toBe(400);
    expect(jest.mocked(electionStorage.put)).not.toHaveBeenCalled();
  });

  it('creates a DRAFT owned by a member and never echoes internal ids', async () => {
    const res = await POST(post(validBody()) as any);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.status).toBe('DRAFT');
    expect(body.communityId).toBe('comm-1');
    expect(body.electionType).toBe('FIRST_PAST_THE_POST');
    expect(body.terms).toHaveLength(1);
    expect(JSON.stringify(body)).not.toContain('eligibleVoterIds');
    const storedElection = jest.mocked(electionStorage.put).mock.calls[0][1] as any;
    expect(storedElection.status).toBe('DRAFT');
    expect(storedElection.createdBy).toBe('m1');
    expect(storedElection.candidates).toEqual([]);
  });

  it('stores terms as the canonical string list (F15)', async () => {
    const res = await POST(post(validBody({ terms: ['Serve for one year', 'Keep minutes'] })) as any);
    expect(res.status).toBe(201);
    const storedElection = jest.mocked(electionStorage.put).mock.calls[0][1] as any;
    expect(storedElection.terms).toEqual(['Serve for one year', 'Keep minutes']);
  });

  it('forces anonymous:true — isAnonymous:false is ignored without the hatch', async () => {
    delete process.env.DEMOS_ALLOW_ATTRIBUTED_VOTES;
    const res = await POST(post(validBody({ isAnonymous: false })) as any);
    expect(res.status).toBe(201);
    const stored = jest.mocked(electionStorage.put).mock.calls.at(-1)![1] as any;
    expect(stored.anonymous).toBe(true);
    expect(stored.isAnonymous).toBe(true);
  });

  it('test hatch honours isAnonymous:false', async () => {
    process.env.DEMOS_ALLOW_ATTRIBUTED_VOTES = '1';
    try {
      const res = await POST(post(validBody({ isAnonymous: false })) as any);
      expect(res.status).toBe(201);
      const stored = jest.mocked(electionStorage.put).mock.calls.at(-1)![1] as any;
      expect(stored.anonymous).toBe(false);
    } finally {
      delete process.env.DEMOS_ALLOW_ATTRIBUTED_VOTES;
    }
  });
});

describe('GET /api/elections', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    elections = [];
    votes = [];
    anonTallyResult = { phase: 'open', ballots: 0, choices: [] };
    community = { id: 'comm-1', name: 'C', memberIds: ['m1', 'm2', 'm3'] };
    asUser('m3');
  });

  it('shows a draft to community members but hides it from outsiders', async () => {
    elections = [stored({ id: 'draft', status: 'DRAFT', createdBy: 'm1' })];
    const memberRes = await GET(get() as any);
    expect((await memberRes.json()).items.map((e: any) => e.id)).toEqual(['draft']);

    asUser('outsider');
    const outsiderRes = await GET(get() as any);
    expect((await outsiderRes.json()).items).toEqual([]);
  });

  it('limits a private scheduled election to the snapshotted electorate', async () => {
    elections = [stored({ id: 'priv', isPublic: false, eligibleVoterIds: ['m1', 'm2'] })];
    const res = await GET(get() as any);
    expect((await res.json()).items).toEqual([]);

    asUser('m2');
    const eligibleRes = await GET(get() as any);
    expect((await eligibleRes.json()).items.map((e: any) => e.id)).toEqual(['priv']);
  });

  it('reports the counted ballot count, not the stored record count (F24)', async () => {
    // Attributed: two valid eligible ballots + one stray invalid record.
    elections = [stored({
      id: 'attr', anonymous: false, isAnonymous: false, status: 'COMPLETED',
      candidates: [{ id: 'c1', userId: 'm2', approved: true }],
      eligibleVoterIds: ['v1', 'v2', 'v3'],
    })];
    votes = [
      { voterId: 'v1', candidateIds: ['c1'] },
      { voterId: 'v2', candidateIds: ['c1'] },
      { voterId: 'v3', candidateIds: ['nope'] },
    ];
    const res = await GET(get() as any);
    expect((await res.json()).items[0]._count.votes).toBe(2);
  });

  it('reports counted ballots for an anonymous election (F24)', async () => {
    elections = [stored({ id: 'anon-e', anonymous: true, status: 'COMPLETED' })];
    anonTallyResult = { phase: 'closed', ballots: 5, choices: [{}, {}, {}] };
    const res = await GET(get() as any);
    expect((await res.json()).items[0]._count.votes).toBe(3);
  });

  it('filters by canonical status', async () => {
    elections = [
      stored({ id: 'draft', status: 'DRAFT' }),
      stored({ id: 'open', status: 'SCHEDULED', startDate: new Date(Date.now() - DAY).toISOString() }),
    ];
    const res = await GET(get('?status=DRAFT') as any);
    expect((await res.json()).items.map((e: any) => e.id)).toEqual(['draft']);
  });

  it('strips electorate ids and candidate ownership from the shape', async () => {
    elections = [stored()];
    const res = await GET(get() as any);
    const body = await res.json();
    expect(body.items).toHaveLength(1);
    const e = body.items[0];
    expect(e.eligibleVoterIds).toBeUndefined();
    expect(e.candidates[0].userId).toBeUndefined();
    expect(e.candidates[0].approvedBy).toBeUndefined();
    expect(e.candidates[0].isMine).toBe(false);
    expect(JSON.stringify(body)).not.toContain('eligibleVoterIds');
  });

  it('hides pending nominations from everyone but the creator', async () => {
    elections = [stored({
      status: 'DRAFT',
      candidates: [
        { id: 'c1', userId: 'm2', name: 'Nominee', bio: 'private nomination bio', approved: false },
      ],
    })];
    // Another community member may see the draft but not the pending bio.
    const res = await GET(get() as any);
    const body = await res.json();
    expect(body.items[0].candidates).toEqual([]);
    expect(JSON.stringify(body)).not.toContain('private nomination bio');

    asUser('m1'); // creator sees the pending queue, still without userId
    const creatorRes = await GET(get() as any);
    const creatorBody = await creatorRes.json();
    expect(creatorBody.items[0].candidates).toHaveLength(1);
    expect(creatorBody.items[0].candidates[0].userId).toBeUndefined();
  });

  it('normalizes 0.1.5 object-shaped terms to strings on the way out (F15)', async () => {
    elections = [stored({ terms: [{ id: 't1', content: 'one year', version: 1 }, 'plain string'] })];
    const res = await GET(get() as any);
    const body = await res.json();
    expect(body.items[0].terms).toEqual(['one year', 'plain string']);
  });

  it('strips actor ids from statusHistory entries', async () => {
    elections = [stored({
      statusHistory: [{ status: 'DRAFT', at: '2026-01-01', by: 'm1' }],
    })];
    const body = await (await GET(get() as any)).json();
    expect(body.items[0].statusHistory).toEqual([{ status: 'DRAFT', at: '2026-01-01' }]);
    expect(JSON.stringify(body)).not.toContain('"by"');
  });
});
