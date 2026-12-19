import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { PATCH } from './route';
import { getServerSession } from 'next-auth/next';
import { electionStorage } from '@/lib/hybrid-storage-election';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));

let election: any = null;
let community: any = null;

jest.mock('@/lib/hybrid-storage-election', () => ({
  electionStorage: {
    get: jest.fn(async () => election),
    put: jest.fn(async (_id: string, e: any) => { election = e; }),
  },
}));
jest.mock('@/lib/hybrid-storage-community', () => ({
  communityStorage: { get: jest.fn(async () => community) },
}));

const asUser = (id: string | null) =>
  jest.mocked(getServerSession).mockResolvedValue(id ? ({ user: { id } } as any) : (null as any));

const DAY = 86_400_000;
const params = { params: Promise.resolve({ electionId: 'e1' }) };
const patch = (body: unknown) =>
  new Request('https://example.test/api/elections/e1/status', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

const draft = (over: Record<string, unknown> = {}) => ({
  id: 'e1',
  title: 'Board election',
  electionType: 'FIRST_PAST_THE_POST',
  status: 'DRAFT',
  isPublic: true,
  startDate: new Date(Date.now() + DAY).toISOString(),
  endDate: new Date(Date.now() + 2 * DAY).toISOString(),
  createdBy: 'm1',
  communityId: 'comm-1',
  candidates: [
    { id: 'c1', userId: 'm2', name: 'Ann', approved: true },
    { id: 'c2', userId: 'm3', name: 'Bo', approved: true },
    { id: 'c3', userId: 'm4', name: 'Cy', approved: false },
  ],
  terms: [{ id: 't1', content: 'term', version: 1 }],
  createdAt: new Date().toISOString(),
  ...over,
});

describe('PATCH /api/elections/[id]/status', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    election = draft();
    community = { id: 'comm-1', memberIds: ['m1', 'm2', 'm3', 'm4'] };
    asUser('m1');
  });

  it('schedules: snapshots electorate + approved candidates, without leaking ids', async () => {
    const res = await PATCH(patch({ status: 'SCHEDULED' }) as any, params as any);
    expect(res.status).toBe(200);
    const storedPut = jest.mocked(electionStorage.put).mock.calls[0][1] as any;
    expect(storedPut.status).toBe('SCHEDULED');
    expect(storedPut.eligibleVoterIds).toEqual(['m1', 'm2', 'm3', 'm4']);
    expect(storedPut.eligibleVoterCount).toBe(4);
    expect(storedPut.candidateSnapshotIds).toEqual(['c1', 'c2']);
    expect(storedPut.statusHistory.at(-1)).toMatchObject({ from: 'DRAFT', to: 'SCHEDULED', by: 'm1' });
    const body = await res.json();
    expect(body.status).toBe('SCHEDULED');
    expect(JSON.stringify(body)).not.toContain('eligibleVoterIds');
    expect(JSON.stringify(body)).not.toContain('"by"');
    expect(body.candidates.map((c: any) => c.userId)).toEqual([undefined, undefined, undefined]);
  });

  it('rejects scheduling with fewer than two approved candidates', async () => {
    election = draft({ candidates: [{ id: 'c1', userId: 'm2', name: 'Ann', approved: true }] });
    const res = await PATCH(patch({ status: 'SCHEDULED' }) as any, params as any);
    expect(res.status).toBe(400);
    expect((await res.json()).message).toContain('at least two approved candidates');
    expect(jest.mocked(electionStorage.put)).not.toHaveBeenCalled();
  });

  it('rejects scheduling when an approved candidate left the community', async () => {
    // c2's owner is no longer a member — only one valid candidate remains.
    community.memberIds = ['m1', 'm2', 'm4'];
    const res = await PATCH(patch({ status: 'SCHEDULED' }) as any, params as any);
    expect(res.status).toBe(400);
    expect(jest.mocked(electionStorage.put)).not.toHaveBeenCalled();
  });

  it('rejects scheduling when the creator is no longer a member', async () => {
    community.memberIds = ['m2', 'm3', 'm4'];
    const res = await PATCH(patch({ status: 'SCHEDULED' }) as any, params as any);
    expect(res.status).toBe(403);
    expect((await res.json()).message).toBe('You are no longer a member of this community');
  });

  it('only the creator may change status', async () => {
    asUser('m2');
    const res = await PATCH(patch({ status: 'SCHEDULED' }) as any, params as any);
    expect(res.status).toBe(403);
    expect(jest.mocked(electionStorage.put)).not.toHaveBeenCalled();
  });

  it('rejects a transition to a non-lifecycle value', async () => {
    const res = await PATCH(patch({ status: 'DRAFT' }) as any, params as any);
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe('Invalid status value');
  });

  it('rejects scheduling an already-scheduled election', async () => {
    election = draft({ status: 'SCHEDULED' });
    const res = await PATCH(patch({ status: 'SCHEDULED' }) as any, params as any);
    expect(res.status).toBe(400);
    expect((await res.json()).message).toContain('Cannot schedule from');
  });

  it('cancels a draft election', async () => {
    const res = await PATCH(patch({ status: 'CANCELLED' }) as any, params as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('CANCELLED');
    expect(election.status).toBe('CANCELLED');
  });

  it('refuses to cancel after the election has ended', async () => {
    election = draft({ status: 'SCHEDULED', endDate: new Date(Date.now() - DAY).toISOString() });
    const res = await PATCH(patch({ status: 'CANCELLED' }) as any, params as any);
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe('Voting has already ended');
  });
});
