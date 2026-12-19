import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { GET } from './route';
import { getServerSession } from 'next-auth/next';
import { electionStorage, electionVoteQuery } from '@/lib/hybrid-storage-election';
import { serverView } from '@/lib/records/server-view';
import { sealChoice } from '../../../../../lib/core/voting/anon';
import type { SignedObject } from '../../../../../lib/hybrid/storage/types';

// Mock dependencies — hoisted by jest before route import
jest.mock('next-auth/next', () => ({
  getServerSession: jest.fn(),
}));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@/lib/records/server-view', () => ({
  serverView: { head: jest.fn(), heads: jest.fn(), versions: jest.fn() },
}));

jest.mock('@/lib/hybrid-storage-election', () => ({
  electionStorage: { get: jest.fn() },
  electionVoteQuery: { all: jest.fn() },
}));

jest.mock('@/lib/hybrid-storage-community', () => ({
  communityStorage: {
    isMember: jest.fn(async (_id: string, uid: string) => (globalThis as any).__members?.includes(uid) ?? false),
  },
}));

const mockElectionId = 'election-123';
const mockUserId = 'user-456';
const mockParams = { params: Promise.resolve({ electionId: mockElectionId }) };

const baseElection = (over: Record<string, any> = {}) => ({
  id: mockElectionId,
  status: 'IN_PROGRESS',
  electionType: 'FIRST_PAST_THE_POST',
  startDate: new Date(Date.now() - 86400000).toISOString(),
  endDate: new Date(Date.now() + 86400000).toISOString(),
  isPublic: true,
  isAnonymous: true,
  candidates: [
    { id: 'candidate-1', name: 'Candidate 1', approved: true },
    { id: 'candidate-2', name: 'Candidate 2', approved: true },
  ],
  ...over,
});

// electionVoteQuery.all() already unwraps SignedObject.data — mocks
// return the unwrapped vote shape the route tallies against.
const votes = (candidates: string[]) =>
  candidates.map((c, i) => ({ id: `vote-${i}`, voterId: `voter-${i}`, candidateIds: [c] }));

const replicaRecord = (type: string, data: Record<string, unknown>): SignedObject<Record<string, unknown>> => ({
  cid: `fixture-${type}`,
  data: { ...data, type, authorId: mockUserId },
  timestamp: 0,
  signature: '',
  publicKey: '',
});

describe('Election Results API Route', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (globalThis as any).__members = [];
    jest.mocked(getServerSession).mockResolvedValue({
      user: { id: mockUserId, email: 'user@example.com', name: 'Test User', role: 'USER' },
    } as any);
    jest.mocked(electionStorage.get).mockResolvedValue(baseElection() as any);
    jest.mocked(electionVoteQuery.all).mockResolvedValue(
      votes(['candidate-1', 'candidate-1', 'candidate-2']) as any
    );
  });

  it('returns 404 if election does not exist', async () => {
    jest.mocked(electionStorage.get).mockResolvedValueOnce(null);
    const response = await GET(new Request('https://example.com'), mockParams as any);
    expect(response.status).toBe(404);
  });

  it('returns 403 before election ends for non-admin', async () => {
    const response = await GET(new Request('https://example.com'), mockParams as any);
    expect(response.status).toBe(403);
  });

  it('returns results after election ends', async () => {
    jest.mocked(electionStorage.get).mockResolvedValueOnce(
      baseElection({ endDate: new Date(Date.now() - 3600000).toISOString() }) as any
    );
    const response = await GET(new Request('https://example.com'), mockParams as any);
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.electionId).toBe(mockElectionId);
    expect(data.results).toContainEqual(
      expect.objectContaining({ candidateId: 'candidate-1', votes: 2, isWinner: true })
    );
  });

  it('returns the zero-count ranked roster without eliminations when no ballots were cast', async () => {
    const election = baseElection({ status: 'COMPLETED', electionType: 'RANKED_CHOICE' });
    jest.mocked(electionStorage.get).mockResolvedValueOnce(election as any);
    jest.mocked(electionVoteQuery.all).mockResolvedValueOnce([]);

    const response = await GET(new Request('https://example.test'), mockParams);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      totalVotes: 0,
      winners: [],
      rounds: [],
      results: election.candidates.map(({ id }) => ({ candidateId: id, votes: 0, isWinner: false })),
    });
  });

  it.each([false, true])('counts a closed ranked anonymous ballot only when revealed (%s)', async (revealed) => {
    const election = baseElection({
      status: 'COMPLETED', electionType: 'RANKED_CHOICE', anonymous: true, eligibleVoterIds: [mockUserId],
    });
    const target = { voteKind: 'election', voteId: election.id };
    const ballotKey = 'fixture-ballot-key';
    const { fields, key } = sealChoice({
      ...target, ballotKey, choice: { ranking: ['candidate-2'] },
      holders: [{ accountId: mockUserId, devicePubKeys: [] }], t: 1,
    });
    const ballot = replicaRecord('anon-ballot', { id: 'fixture-ballot', ...target, ballotKey, ...fields });
    const reveal = replicaRecord('anon-reveal', { ...target, ballotCid: ballot.cid, key });
    jest.mocked(electionStorage.get).mockResolvedValueOnce(election as any);
    jest.mocked(serverView.head).mockResolvedValue(replicaRecord('election', election));
    jest.mocked(serverView.versions).mockImplementation(async type => type === 'election'
      ? [replicaRecord('election', { ...election, status: 'IN_PROGRESS' })] : [ballot]);
    jest.mocked(serverView.heads).mockImplementation(async type => {
      if (type === 'anon-ballot') return [ballot];
      if (type === 'token-issue') return [replicaRecord(type, { ...target, voterId: mockUserId })];
      if (type === 'anon-reveal' && revealed) return [reveal];
      return [];
    });

    const response = await GET(new Request('https://example.test'), mockParams);
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data).toMatchObject({
      totalVotes: revealed ? 1 : 0,
      winners: revealed ? ['candidate-2'] : [],
      anon: { phase: 'closed', ballots: 1, locked: revealed ? 0 : 1, unlocked: revealed ? 1 : 0 },
    });
    if (revealed) {
      expect(data.rounds).toMatchObject([{ continuing: 1, eliminatedCandidateId: null }]);
    } else {
      expect(data.rounds).toEqual([]);
      expect(data.results).toMatchObject(election.candidates.map(({ id }) =>
        ({ candidateId: id, votes: 0, isWinner: false })));
    }
    expect(electionVoteQuery.all).not.toHaveBeenCalled();
  });

  it('allows admin to see results before election ends', async () => {
    jest.mocked(getServerSession).mockResolvedValueOnce({
      user: { id: mockUserId, email: 'admin@example.com', name: 'Admin', role: 'ADMIN' },
    } as any);
    const response = await GET(new Request('https://example.com'), mockParams as any);
    expect(response.status).toBe(200);
  });

  it('calculates majority winner correctly', async () => {
    jest.mocked(electionStorage.get).mockResolvedValueOnce(
      baseElection({ status: 'COMPLETED', endDate: new Date(Date.now() - 3600000).toISOString() }) as any
    );
    const response = await GET(new Request('https://example.com'), mockParams as any);
    const data = await response.json();
    expect(data.results).toContainEqual(
      expect.objectContaining({ candidateId: 'candidate-1', votes: 2, isWinner: true })
    );
    expect(data.results).toContainEqual(
      expect.objectContaining({ candidateId: 'candidate-2', votes: 1, isWinner: false })
    );
  });

  it('counts only the first valid ballot per eligible voter', async () => {
    jest.mocked(electionStorage.get).mockResolvedValueOnce(
      baseElection({
        endDate: new Date(Date.now() - 3600000).toISOString(),
        eligibleVoterIds: ['v1', 'v2', 'v3'],
        candidateSnapshotIds: ['candidate-1', 'candidate-2'],
      }) as any
    );
    jest.mocked(electionVoteQuery.all).mockResolvedValueOnce([
      // v1's first record names a non-ballot candidate — skipped, their
      // later valid ballot still counts.
      { id: 'w1', voterId: 'v1', candidateIds: ['ghost'] },
      { id: 'w2', voterId: 'v1', candidateIds: ['candidate-1'] },
      { id: 'w3', voterId: 'v2', candidateIds: ['candidate-2'] },
      // v3 has only an invalid ballot — contributes nothing.
      { id: 'w4', voterId: 'v3', candidateIds: ['ghost'] },
      // v4 was not in the electorate snapshot.
      { id: 'w5', voterId: 'v4', candidateIds: ['candidate-1'] },
      // A record with no voter at all.
      { id: 'w6', candidateIds: ['candidate-1'] },
    ] as any);
    const response = await GET(new Request('https://example.com'), mockParams as any);
    const data = await response.json();
    expect(data.totalVotes).toBe(2);
    expect(data.results).toContainEqual(
      expect.objectContaining({ candidateId: 'candidate-1', votes: 1 })
    );
    expect(data.results).toContainEqual(
      expect.objectContaining({ candidateId: 'candidate-2', votes: 1 })
    );
  });

  it('hides private election results from outsiders and anonymous visitors', async () => {
    jest.mocked(electionStorage.get).mockResolvedValue(
      baseElection({
        isPublic: false,
        createdBy: 'creator-1',
        endDate: new Date(Date.now() - 3600000).toISOString(),
        eligibleVoterIds: ['voter-1'],
      }) as any
    );
    // Signed-in outsider: not creator, not in the snapshot, not a member.
    const outsider = await GET(new Request('https://example.com'), mockParams as any);
    expect(outsider.status).toBe(404);

    jest.mocked(getServerSession).mockResolvedValueOnce(null as any);
    const anon = await GET(new Request('https://example.com'), mockParams as any);
    expect(anon.status).toBe(404);
  });

  it('serves private results to the creator and the snapshotted electorate', async () => {
    jest.mocked(electionStorage.get).mockResolvedValue(
      baseElection({
        isPublic: false,
        createdBy: 'creator-1',
        endDate: new Date(Date.now() - 3600000).toISOString(),
        eligibleVoterIds: ['voter-1'],
      }) as any
    );
    jest.mocked(getServerSession).mockResolvedValueOnce({ user: { id: 'voter-1' } } as any);
    const eligible = await GET(new Request('https://example.com'), mockParams as any);
    expect(eligible.status).toBe(200);

    jest.mocked(getServerSession).mockResolvedValueOnce({ user: { id: 'creator-1' } } as any);
    const creator = await GET(new Request('https://example.com'), mockParams as any);
    expect(creator.status).toBe(200);
  });

  it('hides draft election results from non-members', async () => {
    jest.mocked(electionStorage.get).mockResolvedValue(
      baseElection({ status: 'DRAFT', createdBy: 'creator-1', communityId: 'comm-1' }) as any
    );
    const res = await GET(new Request('https://example.com'), mockParams as any);
    expect(res.status).toBe(404);

    (globalThis as any).__members = [mockUserId];
    const member = await GET(new Request('https://example.com'), mockParams as any);
    // Member may view; results still 403 because the election hasn't ended.
    expect(member.status).toBe(403);
  });
});
