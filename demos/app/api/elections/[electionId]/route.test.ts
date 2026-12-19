// PATCH /api/elections/[electionId] — date-window validation.
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { getServerSession } from 'next-auth/next';
import { electionStorage } from '@/lib/hybrid-storage-election';
import { PATCH, GET } from './route';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));

let election: any = null;

let votes: any[] = [];
jest.mock('@/lib/hybrid-storage-election', () => ({
  electionStorage: {
    get: jest.fn(async () => election),
    put: jest.fn(async (_id: string, e: any) => { election = e; }),
  },
  electionVoteQuery: {
    count: jest.fn(async () => votes.length),
    all: jest.fn(async () => votes),
    deleteAll: jest.fn(async () => 0),
  },
}));
// Anonymous elections count through anonTally; the server view is not
// touched by attributed tests.
let anonTallyResult: any = { phase: 'open', ballots: 0, choices: [] };
jest.mock('../../../../lib/core/voting/anon', () => ({
  anonTally: jest.fn(async () => anonTallyResult),
}));
jest.mock('@/lib/records/server-view', () => ({ serverView: {} }));

let community: any = null;
jest.mock('@/lib/hybrid-storage-community', () => ({
  communityStorage: { get: jest.fn(async () => community) },
}));

const DAY = 86_400_000;
const params = { params: Promise.resolve({ electionId: 'e1' }) };
const req = (body: unknown) =>
  new Request('https://example.test/api/elections/e1', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
const asUser = (id: string) => jest.mocked(getServerSession).mockResolvedValue({ user: { id } } as any);

const draft = (over: Record<string, unknown> = {}) => ({
  id: 'e1',
  title: 'Board election',
  description: 'Elect the board for the term.',
  electionType: 'FIRST_PAST_THE_POST',
  status: 'DRAFT',
  startDate: new Date(Date.now() + DAY).toISOString(),
  endDate: new Date(Date.now() + 2 * DAY).toISOString(),
  createdBy: 'm1',
  communityId: 'comm-1',
  candidates: [],
  ...over,
});

describe('PATCH /api/elections/[electionId]', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    election = draft();
    asUser('m1');
  });

  it('rejects a partial edit whose effective end precedes the stored start', async () => {
    const res = await PATCH(req({ endDate: new Date(Date.now() - DAY).toISOString() }) as any, params as any);
    expect(res.status).toBe(400);
    // Nothing was persisted.
    expect(jest.mocked(electionStorage.put)).not.toHaveBeenCalled();
  });

  it('rejects a start moved past the stored end', async () => {
    const res = await PATCH(req({ startDate: new Date(Date.now() + 3 * DAY).toISOString() }) as any, params as any);
    expect(res.status).toBe(400);
  });

  it('accepts a valid partial date edit and persists it', async () => {
    const newEnd = new Date(Date.now() + 5 * DAY).toISOString();
    const res = await PATCH(req({ endDate: newEnd }) as any, params as any);
    expect(res.status).toBe(200);
    expect(election.endDate).toBe(newEnd);
  });

  it('still 400s for a non-draft election and 403s for a non-creator', async () => {
    election = draft({ status: 'SCHEDULED' });
    expect((await PATCH(req({ title: 'New title' }) as any, params as any)).status).toBe(400);

    election = draft();
    asUser('m2');
    expect((await PATCH(req({ title: 'New title' }) as any, params as any)).status).toBe(403);
  });

  it('persists term edits as the canonical string list (F15)', async () => {
    const res = await PATCH(req({ terms: ['Six months', 'Keep minutes'] }) as any, params as any);
    expect(res.status).toBe(200);
    expect(election.terms).toEqual(['Six months', 'Keep minutes']);
  });
});

describe('GET /api/elections/[electionId]', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    community = { id: 'comm-1', memberIds: ['m1', 'm2'] };
    asUser('m2');
    votes = [];
    anonTallyResult = { phase: 'open', ballots: 0, choices: [] };
  });

  it('normalizes 0.1.5 object-shaped terms to strings (F15)', async () => {
    election = draft({
      status: 'IN_PROGRESS',
      isPublic: true,
      terms: [{ id: 't1', content: 'one year', version: 1 }, 'plain string'],
    });
    const res = await GET(req({}) as any, params as any);
    expect(res.status).toBe(200);
    expect((await res.json()).terms).toEqual(['one year', 'plain string']);
  });

  it('reports counted ballots for an anonymous election, not the raw record count (F24)', async () => {
    election = draft({ status: 'COMPLETED', isPublic: true, anonymous: true });
    // The store holds no election-ballot records at all; the counted
    // result comes from unlocked anonymous choices.
    anonTallyResult = { phase: 'closed', ballots: 4, choices: [{}, {}, {}] };
    const res = await GET(req({}) as any, params as any);
    expect(res.status).toBe(200);
    expect((await res.json())._count.votes).toBe(3);
  });

  it('shows submitted ballots for an anonymous election still in the sealed phase', async () => {
    election = draft({ status: 'IN_PROGRESS', isPublic: true, anonymous: true });
    anonTallyResult = { phase: 'open', ballots: 4, choices: [] };
    const res = await GET(req({}) as any, params as any);
    expect((await res.json())._count.votes).toBe(4);
  });

  it('reports only unique valid eligible ballots for an attributed election (F24)', async () => {
    election = draft({
      status: 'COMPLETED', isPublic: true, anonymous: false,
      candidates: [
        { id: 'c1', userId: 'u1', approved: true },
        { id: 'c2', userId: 'u2', approved: true },
      ],
      eligibleVoterIds: ['v1', 'v2', 'v3'],
    });
    votes = [
      { voterId: 'v1', candidateIds: ['c1'] },
      { voterId: 'v2', candidateIds: ['c1'] },
      { voterId: 'v3', candidateIds: ['nope'] }, // invalid — not counted
      { voterId: 'outsider', candidateIds: ['c1'] }, // not in the snapshot
      { voterId: 'v1', candidateIds: ['c2'] }, // second ballot ignored
    ];
    const res = await GET(req({}) as any, params as any);
    expect((await res.json())._count.votes).toBe(2);
  });
});
