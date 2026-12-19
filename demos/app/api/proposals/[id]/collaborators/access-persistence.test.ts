import { describe, it, expect, beforeEach, jest } from '@jest/globals';
// engine enforcement covered by lib/core/records/engine.test.ts and m2b1.test.ts
import { optOutOfEngine } from '@/test-utils/engine-opt-out';
optOutOfEngine();
import { getServerSession } from 'next-auth/next';
import { proposalStorage } from '@/lib/hybrid-storage-proposal';
import { GET as detailGET, PUT as detailPUT, DELETE as detailDELETE } from '@/api/proposals/[id]/route';
import { GET as listGET, POST as invitePOST } from '@/api/proposals/[id]/collaborators/route';
import { PATCH, DELETE } from '@/api/proposals/[id]/collaborators/[collaboratorId]/route';
import { checkAttachmentAccess } from '@/lib/proposals/attachment-access';
import { roleOf } from '@/lib/proposal-collaborators';

// Real storage everywhere that matters: proposalStorage runs on the
// real HybridStorage InMemoryAdapter with real pickHeads conflict
// resolution — no object-assign mocks. Only the outer edges (auth,
// user directory, polls, communities, tag catalog) are stubbed.
jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/api/auth/[...nextauth]/route', () => ({ authOptions: {} }));
jest.mock('@/lib/hybrid-storage-poll-vote', () => ({ pollStorage: { getAll: jest.fn(async () => []) } }));
jest.mock('@/lib/hybrid-storage-community', () => ({ communityStorage: { isMember: jest.fn(async () => false) } }));
jest.mock('@/lib/prisma', () => ({
  prisma: {
    user: {
      findUnique: jest.fn(async ({ where }: any) =>
        where.id === 'other' ? { id: 'other', email: 'other@example.invalid' } :
        where.id === 'target' || where.email === 'target@example.invalid'
          ? { id: 'target', email: 'target@example.invalid', name: 'Synthetic Target' }
          : null
      ),
    },
  },
}));
jest.mock('@/lib/hybrid-storage-tag', () => ({
  resolveTagRefs: jest.fn(async () => []),
  planTagIds: jest.fn(async () => ({ resolvedIds: [], create: [] })),
  commitTagPlan: jest.fn(async () => ({ tagIds: [], createdIds: [] })),
  deleteTagsByIds: jest.fn(async () => {}),
}));

let serial = 0;
let id: string;
const asUser = (userId: string | null) =>
  jest.mocked(getServerSession).mockResolvedValue(
    userId ? ({ user: { id: userId, email: userId + '@example.invalid' } } as any) : (null as any)
  );
const context = () => ({ params: Promise.resolve({ id }) });
const collabContext = (collaboratorId: string) => ({ params: Promise.resolve({ id, collaboratorId }) });
const req = (method: string, body?: any) =>
  new Request('http://localhost/api/proposals/' + id, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
// A private (noncommunity) proposal so community membership can never
// mask a collaborator-access defect.
const base = (collaborators: any[] = []) => ({
  id,
  type: 'proposal',
  title: 'Synthetic private proposal',
  description: 'Private fixture',
  content: {},
  sections: [],
  authorId: 'owner',
  communityId: null,
  tagIds: [],
  collaborators: [
    { id: 'owner-c', userId: 'owner', role: 'admin', status: 'accepted', acceptedAt: '2026-01-01' },
    ...collaborators,
  ],
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
});
const target = (status = 'accepted', role = 'editor') => ({
  id: 'target-c',
  userId: 'target',
  role,
  status,
  acceptedAt: status === 'accepted' ? '2026-01-01' : null,
});

beforeEach(() => {
  jest.clearAllMocks();
  id = 'collab-recheck-' + ++serial;
  asUser('owner');
});

describe('collaborator writes persist through the real adapter (dominating clock)', () => {
  it('preserves both concurrent invites and distinct-field updates', async () => {
    await proposalStorage.put(id, base());
    const replies = await Promise.all([
      invitePOST(req('POST', { userId: 'target', role: 'editor' }), context()),
      invitePOST(req('POST', { userId: 'other', role: 'editor' }), context()),
    ]);
    expect(replies.map(r => r.status)).toEqual([201, 201]);
    expect((await proposalStorage.get(id)).collaborators.map((c: any) => c.userId)).toEqual(expect.arrayContaining(['target', 'other']));
    await Promise.all([
      proposalStorage.update(id, { title: 'concurrent title' }),
      proposalStorage.update(id, { description: 'concurrent description' }),
    ]);
    expect(await proposalStorage.get(id)).toMatchObject({ title: 'concurrent title', description: 'concurrent description' });
  });
  it('control: a dominating adapter update persists on an edited proposal', async () => {
    await proposalStorage.put(id, base(), undefined, { local: 2 });
    await proposalStorage.update(id, { title: 'A real update' });
    expect((await proposalStorage.get(id))?.title).toBe('A real update');
  });

  it('inviting to an edited proposal persists the pending invitation after success', async () => {
    await proposalStorage.put(id, base(), undefined, { local: 2 });
    const response = await invitePOST(req('POST', { userId: 'target', role: 'editor' }), context());
    expect(response.status).toBe(201);
    const stored = (await proposalStorage.get(id))?.collaborators.find((c: any) => c.userId === 'target');
    expect(stored?.status).toBe('pending');
  });

  it('re-inviting a declined record on an edited proposal persists pending state', async () => {
    await proposalStorage.put(id, base([target('declined')]), undefined, { local: 2 });
    const response = await invitePOST(req('POST', { userId: 'target', role: 'editor' }), context());
    expect(response.status).toBe(200);
    const stored = (await proposalStorage.get(id))?.collaborators.find((c: any) => c.userId === 'target');
    expect(stored?.status).toBe('pending');
  });

  it('accepting on an edited proposal persists the accepted state after success', async () => {
    await proposalStorage.put(id, base([target('pending')]), undefined, { local: 2 });
    asUser('target');
    const response = await PATCH(req('PATCH', { status: 'accepted' }), collabContext('target'));
    expect(response.status).toBe(200);
    // Re-open (re-fetch) to confirm the stored head changed.
    const stored = (await proposalStorage.get(id))?.collaborators.find((c: any) => c.userId === 'target');
    expect(stored?.status).toBe('accepted');
    expect(roleOf(await proposalStorage.get(id), 'target')).toBe('editor');
  });

  it('role changes on an edited proposal persist after success', async () => {
    await proposalStorage.put(id, base([target()]), undefined, { local: 2 });
    expect((await PATCH(req('PATCH', { role: 'viewer' }), collabContext('target'))).status).toBe(200);
    expect((await proposalStorage.get(id))?.collaborators.find((c: any) => c.userId === 'target')?.role).toBe('viewer');
  });

  it('removal from an edited proposal persists after success', async () => {
    await proposalStorage.put(id, base([target()]), undefined, { local: 2 });
    expect((await DELETE(req('DELETE'), collabContext('target'))).status).toBe(204);
    expect((await proposalStorage.get(id))?.collaborators.some((c: any) => c.userId === 'target')).toBe(false);
  });
});

describe('status-based collaborator authorization (private proposal)', () => {
  it('a pending invitee can preview the proposal but cannot write to it', async () => {
    await proposalStorage.put(id, base([target('pending')]));
    asUser('target');
    expect((await detailGET(req('GET'), context())).status).toBe(200);
    expect(roleOf(await proposalStorage.get(id), 'target')).toBeNull();
    // Read-only: every write surface rejects a pending record.
    expect((await detailPUT(req('PUT', { title: 'Pending edit' }), context())).status).toBe(403);
    expect((await detailDELETE(req('DELETE'), context())).status).toBe(403);
    expect((await proposalStorage.get(id))?.title).toBe('Synthetic private proposal');
  });

  it('revoking accepted access denies proposal readback — and stays denied on re-read', async () => {
    await proposalStorage.put(id, base([target()]));
    // Revoke through a dominating update so this test isolates the
    // access rule from the (fixed) stale-write bug.
    await proposalStorage.update(id, { collaborators: base([target('revoked')]).collaborators });
    asUser('target');
    expect((await detailGET(req('GET'), context())).status).toBe(403);
    // Re-fetch/re-open: the denial is a property of the stored record,
    // not of a cached decision.
    await proposalStorage.get(id);
    expect((await detailGET(req('GET'), context())).status).toBe(403);
  });

  it('revoked collaborators cannot list private collaborator identities', async () => {
    await proposalStorage.put(id, base([target('revoked')]));
    asUser('target');
    expect((await listGET(req('GET'), context())).status).toBe(403);
  });

  it('revoked collaborators cannot read proposal attachment data', async () => {
    await proposalStorage.put(id, base([target('revoked')]));
    asUser('target');
    const access = await checkAttachmentAccess(id, false);
    expect(access.ok).toBe(false);
    if (!access.ok) expect(access.response.status).toBe(403);
  });

  it('declining an invitation stops proposal read access', async () => {
    await proposalStorage.put(id, base([target('declined')]));
    asUser('target');
    expect((await detailGET(req('GET'), context())).status).toBe(403);
    expect((await listGET(req('GET'), context())).status).toBe(403);
  });

  it('revoked and declined records grant no write access either', async () => {
    await proposalStorage.put(id, base([target('revoked')]));
    asUser('target');
    expect((await detailPUT(req('PUT', { title: 'Nope' }), context())).status).toBe(403);
    await proposalStorage.update(id, { collaborators: base([target('declined')]).collaborators });
    expect((await detailPUT(req('PUT', { title: 'Nope' }), context())).status).toBe(403);
  });

  it('an accepted collaborator keeps read + role access', async () => {
    await proposalStorage.put(id, base([target('accepted', 'viewer')]));
    asUser('target');
    expect((await detailGET(req('GET'), context())).status).toBe(200);
    expect((await listGET(req('GET'), context())).status).toBe(200);
    // A viewer cannot edit — role access, not just access.
    expect((await detailPUT(req('PUT', { title: 'Nope' }), context())).status).toBe(403);
  });

  it('control: an author can never be removed or demoted, and a stranger cannot invite', async () => {
    await proposalStorage.put(id, base());
    expect((await DELETE(req('DELETE'), collabContext('owner'))).status).toBe(400);
    expect((await PATCH(req('PATCH', { role: 'viewer' }), collabContext('owner'))).status).toBe(400);
    asUser('stranger');
    expect((await invitePOST(req('POST', { userId: 'target', role: 'admin' }), context())).status).toBe(403);
  });
});
