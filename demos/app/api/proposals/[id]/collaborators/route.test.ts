import { describe, it, expect, beforeEach, jest } from '@jest/globals';
// engine enforcement covered by lib/core/records/engine.test.ts and m2b1.test.ts
import { optOutOfEngine } from '@/test-utils/engine-opt-out';
optOutOfEngine();
jest.mock('@/lib/records/write', () => require('@/test-utils/records-mocks').writeModule);
jest.mock('@/lib/records/entries', () => require('@/test-utils/records-mocks').entriesModule);
jest.mock('@/lib/records/server-view', () => require('@/test-utils/records-mocks').serverViewModule);
import { getServerSession } from 'next-auth/next';
import { GET as listGET, POST } from './route';
import { PATCH, DELETE } from './[collaboratorId]/route';
import { proposalStorage } from '@/lib/hybrid-storage-proposal';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/api/auth/[...nextauth]/route', () => ({ authOptions: {} }));

let proposal: any = null;
let polls: any[] = [];
let users: Record<string, any> = {};

jest.mock('@/lib/hybrid-storage-proposal', () => ({
  serializeProposalMutation: jest.requireActual<any>('@/lib/hybrid-storage-proposal').serializeProposalMutation,
  proposalStorage: {
    get: jest.fn(async () => proposal),
    put: jest.fn(async (_id: string, p: any) => { proposal = { ...p, id: 'prop-1' }; return p; }),
    update: jest.fn(async (_id: string, fields: any) => ({ ...proposal, ...fields })),
  },
}));
jest.mock('@/lib/hybrid-storage-poll-vote', () => ({
  pollStorage: { getAll: jest.fn(async () => polls) },
}));
jest.mock('@/lib/prisma', () => ({
  prisma: {
    user: {
      findUnique: jest.fn(async ({ where }: any) =>
        users[where?.id] ?? Object.values(users).find((u) => u.email === where?.email) ?? null
      ),
    },
  },
}));

const params = { params: Promise.resolve({ id: 'prop-1' }) };
const collabParams = (collaboratorId: string) =>
  ({ params: Promise.resolve({ id: 'prop-1', collaboratorId }) }) as any;
const req = (method: string, body?: unknown) =>
  new Request('https://example.test/api/proposals/prop-1/collaborators', {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
const asUser = (id: string | null, email?: string) =>
  jest.mocked(getServerSession).mockResolvedValue(id ? ({ user: { id, email } } as any) : (null as any));

const baseProposal = (overrides: Record<string, unknown> = {}) => ({
  id: 'prop-1',
  title: 'P',
  authorId: 'author-1',
  communityId: null,
  collaborators: [
    { id: 'c-author', userId: 'author-1', role: 'admin', status: 'accepted', acceptedAt: 'x' },
    { id: 'c-admin', userId: 'admin-1', role: 'admin', status: 'accepted', acceptedAt: 'x' },
    { id: 'c-editor', userId: 'editor-1', role: 'editor', status: 'accepted', acceptedAt: 'x' },
    { id: 'c-pending', userId: 'pending-1', role: 'viewer', status: 'pending', invitedAt: 'x', acceptedAt: null },
  ],
  sections: [],
  ...overrides,
});

describe('collaborators API', () => {
  beforeEach(() => {
    require('@/test-utils/records-mocks').resetSeed();
    jest.clearAllMocks();
    proposal = baseProposal();
    polls = [];
    users = {
      'new-1': { id: 'new-1', email: 'new@example.com', name: 'New User' },
      'pending-1': { id: 'pending-1', email: 'pending@example.com', name: 'Pending' },
      'author-1': { id: 'author-1', email: 'author@example.com', name: 'Author' },
    };
  });

  describe('GET', () => {
    it('lists collaborators for the author, collaborators, and pending invitees; denies strangers', async () => {
      for (const uid of ['author-1', 'admin-1', 'pending-1']) {
        asUser(uid);
        const res = await listGET(req('GET') as any, params as any);
        expect(res.status).toBe(200);
        expect((await res.json()).length).toBe(4);
      }
      asUser('stranger');
      expect((await listGET(req('GET') as any, params as any)).status).toBe(403);
      asUser(null);
      expect((await listGET(req('GET') as any, params as any)).status).toBe(401);
    });
  });

  describe('POST invite', () => {
    it('records a pending invitation for an existing user — never claims delivered', async () => {
      asUser('author-1');
      const res = await POST(req('POST', { userId: 'new-1', role: 'editor' }) as any, params as any);
      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body).toMatchObject({ userId: 'new-1', role: 'editor', status: 'pending', invitedById: 'author-1' });
      expect(body.acceptedAt).toBeNull();
      expect(jest.mocked(require('@/test-utils/records-mocks').writeRecordMock)).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'collaboration', id: 'prop-1|new-1', collaboratorId: 'new-1', role: 'editor', status: 'invited' }),
        expect.anything(),
      );
    });

    it('invites by userId too', async () => {
      asUser('admin-1');
      const res = await POST(req('POST', { userId: 'new-1', role: 'viewer' }) as any, params as any);
      expect(res.status).toBe(201);
      expect((await res.json()).role).toBe('viewer');
    });

    it('404s an unknown user and 400s a duplicate or self/author invite', async () => {
      asUser('author-1');
      expect((await POST(req('POST', { userId: 'ghost-1' }) as any, params as any)).status).toBe(404);
      expect((await POST(req('POST', { userId: 'pending-1' }) as any, params as any)).status).toBe(400);
      users['author-1'] = { id: 'author-1', email: 'author@example.com' };
      expect((await POST(req('POST', { userId: 'author-1' }) as any, params as any)).status).toBe(400);
      expect(jest.mocked(proposalStorage.update)).not.toHaveBeenCalled();
    });

    it('denies invites from non-managers including pending invitees', async () => {
      for (const uid of ['editor-1', 'pending-1', 'stranger']) {
        asUser(uid);
        expect((await POST(req('POST', { userId: 'new-1', role: 'viewer' }) as any, params as any)).status).toBe(403);
      }
      asUser(null);
      expect((await POST(req('POST', { userId: 'new-1' }) as any, params as any)).status).toBe(401);
    });

    it('re-invites a declined invitee back to pending', async () => {
      proposal.collaborators.push({ id: 'c-decl', userId: 'new-1', role: 'viewer', status: 'declined' });
      asUser('author-1');
      const res = await POST(req('POST', { userId: 'new-1', role: 'editor' }) as any, params as any);
      expect(res.status).toBe(200);
      expect(jest.mocked(require('@/test-utils/records-mocks').writeRecordMock)).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'collaboration', collaboratorId: 'new-1', role: 'editor', status: 'invited' }),
        expect.anything(),
      );
    });

    it('blocks invites on a frozen proposal with the 409 freeze message', async () => {
      polls = [{ id: 'poll-1', proposalId: 'prop-1' }];
      asUser('author-1');
      const res = await POST(req('POST', { userId: 'new-1' }) as any, params as any);
      expect(res.status).toBe(409);
      expect(await res.text()).toBe('This proposal is frozen because voting has opened.');
    });
  });

  describe('PATCH', () => {
    it('lets the invitee accept — flipping them to an accepted collaborator', async () => {
      asUser('pending-1');
      const res = await PATCH(req('PATCH', { status: 'accepted' }) as any, collabParams('pending-1'));
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.status).toBe('accepted');
      expect(body.acceptedAt).toBeTruthy();
      expect(jest.mocked(require('@/test-utils/records-mocks').writeRecordMock)).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'collaboration', collaboratorId: 'pending-1', status: 'accepted' }),
        expect.anything(),
      );
    });

    it('lets the invitee decline; nobody else may answer their invite', async () => {
      asUser('pending-1');
      expect((await PATCH(req('PATCH', { status: 'declined' }) as any, collabParams('c-pending'))).status).toBe(200);
      proposal = baseProposal();
      for (const uid of ['author-1', 'admin-1']) {
        asUser(uid);
        expect((await PATCH(req('PATCH', { status: 'accepted' }) as any, collabParams('pending-1'))).status).toBe(403);
      }
    });

    it('lets author/admin change roles but never their own, and a non-admin cannot grant anything', async () => {
      asUser('author-1');
      const res = await PATCH(req('PATCH', { role: 'commenter' }) as any, collabParams('editor-1'));
      expect(res.status).toBe(200);

      proposal = baseProposal();
      asUser('admin-1'); // admin changing own role — self-escalation guard
      expect((await PATCH(req('PATCH', { role: 'viewer' }) as any, collabParams('admin-1'))).status).toBe(400);

      for (const uid of ['editor-1', 'pending-1']) {
        asUser(uid);
        expect((await PATCH(req('PATCH', { role: 'admin' }) as any, collabParams('editor-1'))).status).toBe(403);
      }
    });

    it('lets author/admin revoke a collaborator — revoking the author is impossible', async () => {
      asUser('author-1');
      expect((await PATCH(req('PATCH', { status: 'revoked' }) as any, collabParams('editor-1'))).status).toBe(200);
      proposal = baseProposal();
      expect((await PATCH(req('PATCH', { status: 'revoked' }) as any, collabParams('author-1'))).status).toBe(400);
      asUser('editor-1');
      expect((await PATCH(req('PATCH', { status: 'revoked' }) as any, collabParams('admin-1'))).status).toBe(403);
    });

    it('protects the last admin from demotion', async () => {
      proposal = baseProposal({ collaborators: [
        { id: 'c-admin', userId: 'admin-1', role: 'admin', status: 'accepted' },
      ] });
      asUser('author-1');
      expect((await PATCH(req('PATCH', { role: 'viewer' }) as any, collabParams('admin-1'))).status).toBe(400);
    });

    it('blocks collaborator changes on a frozen proposal with 409', async () => {
      polls = [{ id: 'poll-1', proposalId: 'prop-1' }];
      asUser('pending-1');
      const res = await PATCH(req('PATCH', { status: 'accepted' }) as any, collabParams('pending-1'));
      expect(res.status).toBe(409);
      expect(await res.text()).toBe('This proposal is frozen because voting has opened.');
    });
  });

  describe('DELETE', () => {
    it('removes a collaborator for author/admin, but never the author or last admin', async () => {
      asUser('author-1');
      expect((await DELETE(req('DELETE') as any, collabParams('editor-1'))).status).toBe(204);
      expect(jest.mocked(require('@/test-utils/records-mocks').writeRecordMock)).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'collaboration', collaboratorId: 'editor-1', status: 'revoked' }),
        expect.anything(),
      );

      proposal = baseProposal();
      jest.mocked(require('@/test-utils/records-mocks').writeRecordMock).mockClear();
      expect((await DELETE(req('DELETE') as any, collabParams('author-1'))).status).toBe(400);
      expect(jest.mocked(require('@/test-utils/records-mocks').writeRecordMock)).not.toHaveBeenCalled();
    });

    it('denies removal by non-managers and freezes with the proposal', async () => {
      asUser('editor-1');
      expect((await DELETE(req('DELETE') as any, collabParams('pending-1'))).status).toBe(403);

      proposal = baseProposal({ collaborators: [
        { id: 'c-admin', userId: 'admin-1', role: 'admin', status: 'accepted' },
      ] });
      asUser('author-1');
      expect((await DELETE(req('DELETE') as any, collabParams('admin-1'))).status).toBe(400);

      proposal = baseProposal();
      polls = [{ id: 'poll-1', proposalId: 'prop-1' }];
      asUser('author-1');
      expect((await DELETE(req('DELETE') as any, collabParams('editor-1'))).status).toBe(409);
    });
  });
});
