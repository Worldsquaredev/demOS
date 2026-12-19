import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { GET as listGET, POST } from './route';
import { GET as getOne, PATCH, DELETE } from './[candidateId]/route';
import { getServerSession } from 'next-auth/next';
import { electionStorage } from '@/lib/hybrid-storage-election';
import { communityStorage } from '@/lib/hybrid-storage-community';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));

let election: any = null;
let members: string[] = [];
let candidateWrites: any[][] = [];
beforeEach(() => { candidateWrites = []; profiles = {}; });

jest.mock('@/lib/hybrid-storage-election', () => ({
  electionStorage: {
    get: jest.fn(async () => election),
    put: jest.fn(async (_id: string, e: any) => { election = e; }),
    // ADR 033: candidate changes persist as entries via putCandidates; the
    // stand-in records them the same way so assertions read the result.
    putCandidates: jest.fn(async (_id: string, candidates: any[]) => {
      election = { ...election, candidates };
      candidateWrites.push(candidates);
    }),
  },
  electionVoteQuery: { all: jest.fn(async () => []), count: jest.fn(async () => 0) },
}));
jest.mock('@/lib/hybrid-storage-community', () => ({
  communityStorage: {
    get: jest.fn(async () => ({ id: 'comm-1', memberIds: members })),
    isMember: jest.fn(async (_id: string, uid: string) => members.includes(uid)),
  },
}));
// Candidate display names resolve from account profile records.
let profiles: Record<string, any> = {};
jest.mock('@/lib/records/server-view', () => ({
  serverView: { head: jest.fn(async (type: string, id: string) => (type === 'profile' ? profiles[id] : undefined)) },
}));

const asUser = (id: string | null) =>
  jest.mocked(getServerSession).mockResolvedValue(id ? ({ user: { id } } as any) : (null as any));

const DAY = 86_400_000;
const listParams = { params: Promise.resolve({ electionId: 'e1' }) };
const oneParams = { params: Promise.resolve({ electionId: 'e1', candidateId: 'c-pending' }) };

const req = (method: string, body?: unknown) =>
  new Request('https://example.test/api/elections/e1/candidates', {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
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
    { id: 'c-approved', userId: 'm2', name: 'Ann', approved: true, approvedBy: 'm1', approvedAt: 'x' },
    { id: 'c-pending', userId: 'm3', name: 'Bo', approved: false },
  ],
  terms: [{ id: 't1', content: 'term', version: 1 }],
  createdAt: new Date().toISOString(),
  ...over,
});

describe('POST /api/elections/[id]/candidates', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    election = draft();
    members = ['m1', 'm2', 'm3', 'm4'];
    asUser('m4');
  });

  it('only lets community members nominate themselves', async () => {
    asUser('outsider');
    const res = await POST(req('POST', { name: 'New Person' }) as any, listParams as any);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('Only community members can be candidates');
    expect(candidateWrites).toHaveLength(0);
  });

  it('stores a pending self-nomination with the account profile name, never a typed one', async () => {
    profiles['m4'] = { data: { name: 'Mel Four' } };
    const res = await POST(req('POST', { bio: 'hello' }) as any, listParams as any);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.approved).toBe(false);
    expect(body.isMine).toBe(true);
    expect(body.userId).toBeUndefined();
    expect(body.name).toBe('Mel Four');
    const storedCandidates = candidateWrites[0];
    expect(storedCandidates.at(-1)).toMatchObject({ userId: 'm4', approved: false });
    expect(storedCandidates.at(-1).name).toBeUndefined();
  });

  it('rejects a free-text candidate name', async () => {
    const res = await POST(req('POST', { name: 'Dee' }) as any, listParams as any);
    expect(res.status).toBe(400);
    expect(candidateWrites).toHaveLength(0);
  });

  it('rejects a second nomination from the same member', async () => {
    asUser('m3'); // already owns c-pending
    const res = await POST(req('POST', { bio: 'again' }) as any, listParams as any);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('You are already a candidate in this election');
  });

  it('freezes nominations once the election is scheduled', async () => {
    election = draft({ status: 'SCHEDULED' });
    const res = await POST(req('POST', { bio: 'late' }) as any, listParams as any);
    expect(res.status).toBe(400);
    expect(candidateWrites).toHaveLength(0);
  });
});

describe('GET /api/elections/[id]/candidates — pending privacy', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    election = draft();
    members = ['m1', 'm2', 'm3', 'm4'];
  });

  it('hides pending candidates from other members', async () => {
    asUser('m4');
    const res = await listGET(req('GET') as any, listParams as any);
    const body = await res.json();
    expect(body.map((c: any) => c.id)).toEqual(['c-approved']);
  });

  it('shows pending candidates to the creator and to their owner', async () => {
    asUser('m1');
    const creatorRes = await listGET(req('GET') as any, listParams as any);
    expect((await creatorRes.json()).map((c: any) => c.id).sort()).toEqual(['c-approved', 'c-pending']);

    asUser('m3');
    const ownerRes = await listGET(req('GET') as any, listParams as any);
    const body = await ownerRes.json();
    expect(body.map((c: any) => c.id).sort()).toEqual(['c-approved', 'c-pending']);
    expect(body.find((c: any) => c.id === 'c-pending').isMine).toBe(true);
  });

  it('strips userId and approvedBy from every candidate', async () => {
    asUser('m1');
    const res = await listGET(req('GET') as any, listParams as any);
    const body = await res.json();
    for (const c of body) {
      expect(c.userId).toBeUndefined();
      expect(c.approvedBy).toBeUndefined();
    }
  });

  it('hides a draft election from non-members entirely', async () => {
    asUser('outsider');
    const res = await listGET(req('GET') as any, listParams as any);
    expect(res.status).toBe(404);
  });

  it('404s a pending candidate for a third-party viewer', async () => {
    asUser('m4');
    const res = await getOne(req('GET') as any, oneParams as any);
    expect(res.status).toBe(404);
  });
});

describe('PATCH /api/elections/[id]/candidates/[candidateId] — approval rules', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    election = draft();
    members = ['m1', 'm2', 'm3', 'm4'];
  });

  it('lets the creator approve, stamping approvedAt internally', async () => {
    asUser('m1');
    const res = await PATCH(req('PATCH', { approved: true }) as any, oneParams as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.approved).toBe(true);
    expect(body.approvedBy).toBeUndefined(); // never serialized
    const storedCandidates = candidateWrites[0];
    expect(storedCandidates.find((c: any) => c.id === 'c-pending')).toMatchObject({
      approved: true,
      approvedBy: 'm1',
    });
    expect(storedCandidates.find((c: any) => c.id === 'c-pending').approvedAt).toBeTruthy();
  });

  it('forbids a candidate owner from approving themselves', async () => {
    asUser('m3');
    const res = await PATCH(req('PATCH', { approved: true }) as any, oneParams as any);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('Only the election creator can approve candidates');
  });

  it('forbids the creator from editing a candidate profile they do not own', async () => {
    asUser('m1');
    const res = await PATCH(req('PATCH', { bio: 'Hijacked' }) as any, oneParams as any);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('Only the candidate can edit their own profile');
  });

  it('forbids approval when either party left the community', async () => {
    members = ['m1', 'm2', 'm4']; // candidate owner m3 is gone
    asUser('m1');
    const res = await PATCH(req('PATCH', { approved: true }) as any, oneParams as any);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('Approval requires both the creator and candidate to be current members');
  });

  it('lets the candidate owner edit bio/imageUrl only — the name stays the profile name', async () => {
    profiles['m3'] = { data: { name: 'Profile Bo' } };
    asUser('m3');
    const res = await PATCH(req('PATCH', { bio: 'new bio', imageUrl: '' }) as any, oneParams as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.name).toBe('Profile Bo');
    expect(body.bio).toBe('new bio');
    expect(body.approved).toBe(false); // untouched
    // A legacy typed name on the record is kept as the fallback; a
    // bio edit never stores a new one.
    const stored = candidateWrites[0].find((c: any) => c.id === 'c-pending');
    expect(stored.name).toBe('Bo');
  });

  it('rejects a free-text name update', async () => {
    asUser('m3');
    const res = await PATCH(req('PATCH', { name: 'Bobby' }) as any, oneParams as any);
    expect(res.status).toBe(400);
    expect(candidateWrites).toHaveLength(0);
  });

  it('rejects unknown fields (strict body)', async () => {
    asUser('m3');
    const res = await PATCH(req('PATCH', { userId: 'm1' }) as any, oneParams as any);
    expect(res.status).toBe(400);
  });

  it('rejects a non-https image URL', async () => {
    asUser('m3');
    const res = await PATCH(req('PATCH', { imageUrl: 'http://x.test/a.png' }) as any, oneParams as any);
    expect(res.status).toBe(400);
  });

  it('freezes candidate changes once scheduled', async () => {
    election = draft({ status: 'SCHEDULED' });
    asUser('m1');
    const res = await PATCH(req('PATCH', { approved: true }) as any, oneParams as any);
    expect(res.status).toBe(400);
    expect(candidateWrites).toHaveLength(0);
  });
});

describe('DELETE /api/elections/[id]/candidates/[candidateId]', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    election = draft();
    members = ['m1', 'm2', 'm3', 'm4'];
  });

  it('lets the creator or the candidate owner remove a draft nomination', async () => {
    asUser('m1');
    const res = await DELETE(req('DELETE') as any, oneParams as any);
    expect(res.status).toBe(204);
    const storedCandidates = candidateWrites[0];
    expect(storedCandidates.map((c: any) => c.id)).toEqual(['c-approved']);
  });

  it('rejects removal by an unrelated member — no admin bypass', async () => {
    asUser('m4');
    const res = await DELETE(req('DELETE') as any, oneParams as any);
    expect(res.status).toBe(403);
  });

  it('rejects removal once the election is scheduled', async () => {
    election = draft({ status: 'SCHEDULED' });
    asUser('m3');
    const res = await DELETE(req('DELETE') as any, oneParams as any);
    expect(res.status).toBe(400);
    expect(candidateWrites).toHaveLength(0);
  });
});
