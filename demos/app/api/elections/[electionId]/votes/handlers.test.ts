import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import electionVoteStorage from '@/lib/hybrid-storage-election-vote';
import { handleGetVote, handleCastVote, handleDeleteVote } from './handlers';

// Stand-ins for election storage so withdraw-then-recast can be exercised.
let election: any = null;
let stored: any[] = [];
let members: string[] = [];

jest.mock('@/lib/hybrid-storage-election', () => ({
  electionStorage: { get: jest.fn(async () => election) },
  electionVoteQuery: { all: jest.fn(async () => stored) },
}));
jest.mock('@/lib/hybrid-storage-community', () => ({
  communityStorage: { isMember: jest.fn(async (_id: string, uid: string) => members.includes(uid)) },
}));
jest.mock('@/lib/hybrid-storage-election-vote', () => ({
  __esModule: true,
  default: {
    put: jest.fn(async (vote: any) => {
      const v = { ...vote, cid: `cid-${vote.id}`, receipt: `r-${vote.id}`, verificationHash: 'h' };
      stored.push(v);
      return v;
    }),
    delete: jest.fn(async (idOrCid: string) => {
      const before = stored.length;
      stored = stored.filter((v) => v.cid !== idOrCid && v.id !== idOrCid);
      return stored.length < before;
    }),
    // ADR 033: withdrawal writes a withdrawn version; the live view (this
    // stand-in's `stored`) then no longer contains the caller's ballot.
    withdraw: jest.fn(async (_electionId: string, voterId: string) => {
      const before = stored.length;
      stored = stored.filter((v) => v.voterId !== voterId);
      return stored.length < before;
    }),
  },
}));

const hour = 3_600_000;
const openElection = (overrides: Record<string, unknown> = {}) => ({
  id: 'e1',
  status: 'IN_PROGRESS',
  electionType: 'FIRST_PAST_THE_POST',
  startDate: new Date(Date.now() - hour).toISOString(),
  endDate: new Date(Date.now() + hour).toISOString(),
  isAnonymous: false,
  candidates: [
    { id: 'c1', name: 'Candidate one', approved: true },
    { id: 'c2', name: 'Candidate two', approved: true },
  ],
  ...overrides,
});

describe('changing an election vote within the voting window', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    election = openElection();
    stored = [];
    members = [];
  });

  it('withdraws the member’s ballot, then accepts a new one', async () => {
    expect((await handleCastVote('e1', 'u1', { candidateIds: ['c1'], isAnonymous: false } as any)).status).toBe(201);
    expect((await handleCastVote('e1', 'u1', { candidateIds: ['c2'], isAnonymous: false } as any)).status).toBe(400);

    expect((await handleDeleteVote('e1', 'u1')).status).toBe(204);
    expect(stored).toHaveLength(0);

    expect((await handleCastVote('e1', 'u1', { candidateIds: ['c2'], isAnonymous: false } as any)).status).toBe(201);
    expect(stored).toHaveLength(1);
    expect(stored[0].candidateIds).toEqual(['c2']);
  });

  it('does not remove anything once the election has ended', async () => {
    await handleCastVote('e1', 'u1', { candidateIds: ['c1'], isAnonymous: false } as any);
    election = openElection({ endDate: new Date(Date.now() - 1000).toISOString() });
    const res = await handleDeleteVote('e1', 'u1');
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(electionVoteStorage.withdraw).not.toHaveBeenCalled();
    expect(stored).toHaveLength(1);
  });

  it('only withdraws the caller’s own ballot', async () => {
    await handleCastVote('e1', 'u1', { candidateIds: ['c1'], isAnonymous: false } as any);
    await handleCastVote('e1', 'u2', { candidateIds: ['c2'], isAnonymous: false } as any);
    await handleDeleteVote('e1', 'u2');
    expect(stored.map((v) => v.voterId)).toEqual(['u1']);
  });

  it('returns the voter’s own receipt after the election has ended', async () => {
    await handleCastVote('e1', 'u1', { candidateIds: ['c1'], isAnonymous: false } as any);
    election = openElection({ endDate: new Date(Date.now() - 1000).toISOString() });
    const res = await handleGetVote('e1', 'u1');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.receipt).toBeTruthy();
    expect(body.verification).toBeDefined();
  });

  it('requires snapshot eligibility to cast or withdraw', async () => {
    election = openElection({ eligibleVoterIds: ['u1', 'u2'] });
    const castRes = await handleCastVote('e1', 'u3', { candidateIds: ['c1'], isAnonymous: false } as any);
    expect(castRes.status).toBe(403);
    expect((await castRes.json()).error).toBe('You were not eligible when this election opened.');

    stored.push({ id: 'w', cid: 'cid-w', electionId: 'e1', voterId: 'u3', candidateIds: ['c1'] });
    const delRes = await handleDeleteVote('e1', 'u3');
    expect(delRes.status).toBe(403);
    expect((await delRes.json()).error).toBe('You were not eligible when this election opened.');
    expect(stored).toHaveLength(1); // nothing removed
  });

  it('falls back to current membership for elections stored before snapshots', async () => {
    election = openElection({ communityId: 'comm-1' });
    members = ['u2'];
    const res = await handleCastVote('e1', 'u1', { candidateIds: ['c1'], isAnonymous: false } as any);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('Community members only');

    members = ['u1', 'u2'];
    const res2 = await handleCastVote('e1', 'u1', { candidateIds: ['c1'], isAnonymous: false } as any);
    expect(res2.status).toBe(201);
  });
});
