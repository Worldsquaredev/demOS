import { getServerSession } from 'next-auth/next';
// engine enforcement covered by lib/core/records/engine.test.ts and m2b1.test.ts
import { optOutOfEngine } from '@/test-utils/engine-opt-out';
optOutOfEngine();
import { proposalStorage, proposalVersionStorage } from '@/lib/hybrid-storage-proposal';
import { tagStorage } from '@/lib/hybrid-storage-tag';
import { POST } from './route';
import { GET, PUT } from './[id]/route';
import { POST as invite } from './[id]/collaborators/route';
import { PATCH } from './[id]/collaborators/[collaboratorId]/route';
import { GET as versionsGET } from './[id]/versions/route';

// Real HybridStorage InMemoryAdapter, proposal/tag adapters and pickHeads.
// Only authentication, the user directory and unrelated community/poll edges
// are stubbed. No disk data, real accounts or running server are involved.
jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/api/auth/[...nextauth]/route', () => ({ authOptions: {} }));
jest.mock('@/lib/hybrid-storage-community', () => ({
  communityStorage: { get: jest.fn(), isMember: jest.fn(async () => false) },
}));
jest.mock('@/lib/hybrid-storage-poll-vote', () => ({
  pollStorage: { getAll: jest.fn(async () => []) },
}));
jest.mock('@/lib/prisma', () => ({
  prisma: {
    user: {
      findUnique: jest.fn(async ({ where }: any) =>
        where.id === 'acceptance-invitee' || where.email === 'acceptance-invitee@example.invalid'
          ? { id: 'acceptance-invitee', email: 'acceptance-invitee@example.invalid', name: 'Synthetic Invitee' }
          : null
      ),
    },
  },
}));

const author = 'acceptance-author';
const invitee = 'acceptance-invitee';
const asUser = (id: string) =>
  (getServerSession as jest.Mock).mockResolvedValue({ user: { id, email: `${id}@example.invalid` } });
const context = (id: string) => ({ params: Promise.resolve({ id }) });
const request = (method: string, body?: unknown) =>
  new Request('http://localhost/api/proposals', {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

afterEach(() => jest.restoreAllMocks());

it('persists the tagged collaboration/edit/restore workflow and rolls back a failed revision write', async () => {
  asUser(author);
  const existing = await tagStorage.findOrCreate('Acceptance Existing', author);
  expect(existing).not.toBeNull();
  const response = await POST(request('POST', {
    title: 'Acceptance v1',
    description: 'Synthetic private proposal',
    content: { summary: 'Original content' },
    sections: [{ id: 'acceptance-section', title: 'Original section', content: 'Original text', order: 0 }],
    tags: ['Acceptance New', { id: existing!.id }],
  }));
  expect(response.status).toBe(201);
  const created = await response.json();
  const { id } = created;
  const read = async () => {
    const result = await GET(request('GET'), context(id));
    expect(result.status).toBe(200);
    return result.json();
  };
  const initial = await read();
  const newTag = (await tagStorage.getAll()).find(t => t.name === 'Acceptance New');
  expect(newTag).toBeDefined();
  const expectedTags = [
    { id: existing!.id, name: 'Acceptance Existing' },
    { id: newTag!.id, name: 'Acceptance New' },
  ];
  expect(initial.title).toBe('Acceptance v1');
  expect(initial.tags).toEqual(expectedTags);
  expect(initial.communityId).toBeFalsy(); // Membership must not mask revoked access.

  const invited = await invite(request('POST', {
    userId: 'acceptance-invitee', role: 'editor',
  }), context(id));
  expect(invited.status).toBe(201);
  const invitation = await invited.json();
  const collaborator = async () =>
    (await proposalStorage.get(id))?.collaborators.find((c: any) => c.id === invitation.id);
  expect(await collaborator()).toMatchObject({ id: invitation.id, userId: invitee, role: 'editor', status: 'pending' });
  const collaboratorContext = () => ({ params: Promise.resolve({ id, collaboratorId: invitation.id }) });

  asUser(invitee);
  expect((await PATCH(request('PATCH', { status: 'accepted' }), collaboratorContext())).status).toBe(200);
  expect(await collaborator()).toMatchObject({ status: 'accepted', role: 'editor', acceptedAt: expect.any(String) });
  expect((await GET(request('GET'), context(id))).status).toBe(200);

  asUser(author);
  expect((await PATCH(request('PATCH', { role: 'viewer' }), collaboratorContext())).status).toBe(200);
  expect(await collaborator()).toMatchObject({ status: 'pending', role: 'viewer', acceptedAt: null });
  expect((await PATCH(request('PATCH', { status: 'accepted' }), collaboratorContext())).status).toBe(403);
  asUser(invitee);
  expect((await PATCH(request('PATCH', { status: 'accepted' }), collaboratorContext())).status).toBe(200);
  expect(await collaborator()).toMatchObject({ status: 'accepted', role: 'viewer' });
  asUser(author);
  expect((await PATCH(request('PATCH', { status: 'revoked' }), collaboratorContext())).status).toBe(200);
  // Revoked collaborators leave the compat list; the entry head is the
  // audit trail.
  const { serverView } = await import('@/lib/records/server-view');
  const revoked = (await serverView.head('collaboration', `${id}|${invitee}`))?.data;
  expect(revoked).toMatchObject({ collaboratorId: invitee, status: 'revoked' });
  asUser(invitee);
  expect([403, 404]).toContain((await GET(request('GET'), context(id))).status);
  asUser(author);
  await read();

  const historyResponse = await versionsGET(request('GET'), context(id));
  expect(historyResponse.status).toBe(200);
  const initialHistory = await historyResponse.json();
  expect(initialHistory).toHaveLength(1);
  const v1 = initialHistory[0];
  expect(v1).toMatchObject({ version: 1, title: initial.title, tagIds: initial.tagIds });
  expect((await PUT(request('PUT', {
    title: 'Acceptance v2', content: { summary: 'Edited content' },
  }), context(id))).status).toBe(200);
  expect((await read()).title).toBe('Acceptance v2');
  expect(await proposalVersionStorage.getAll(id)).toHaveLength(2);

  // Same restore payload as proposal-editor-enhanced.restoreVersion: the
  // versions GET supplies the snapshot, PUT appends rather than erases history.
  expect((await PUT(request('PUT', {
    title: v1.title,
    description: v1.description ?? '',
    content: v1.content ?? {},
    sections: (v1.sections ?? []).map((s: any, i: number) => ({
      id: s.id, title: s.title, content: s.content, order: s.order ?? i,
      attachments: s.attachments ?? [],
    })),
  }), context(id))).status).toBe(200);
  const restored = await read();
  expect(restored).toMatchObject({
    title: initial.title, description: initial.description,
    content: initial.content, sections: initial.sections, tags: expectedTags,
  });
  const history = await proposalVersionStorage.getAll(id);
  expect(history.map(v => ({ version: v.version, title: v.title }))).toEqual([
    { version: 3, title: 'Acceptance v1' },
    { version: 2, title: 'Acceptance v2' },
    { version: 1, title: 'Acceptance v1' },
  ]);
  expect(history.find(v => v.id === v1.id)).toEqual(v1);

  // Reopen via fresh handler invocations against the same underlying in-memory
  // storage (not a process/disk restart and not cached response objects).
  const verifyReopened = async () => {
    asUser(author);
    expect(await read()).toMatchObject({ title: initial.title, tags: expectedTags });
    expect(((await serverView.head('collaboration', `${id}|${invitee}`))?.data)).toMatchObject(revoked); // Audit record survives restore.
    const versions = await versionsGET(request('GET'), context(id));
    expect(versions.status).toBe(200);
    expect(await versions.json()).toEqual(history);
    asUser(invitee);
    expect([403, 404]).toContain((await GET(request('GET'), context(id))).status);
  };
  await verifyReopened();

  asUser(author);
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(proposalVersionStorage, 'put').mockRejectedValueOnce(new Error('acceptance revision failure'));
  expect((await PUT(request('PUT', {
    title: 'Must not persist', tags: ['Acceptance Failed Save'],
  }), context(id))).status).toBe(500);
  expect(await read()).toMatchObject({ title: restored.title, tagIds: restored.tagIds, tags: expectedTags });
  expect(await proposalVersionStorage.getAll(id)).toEqual(history);
  expect((await tagStorage.getAll()).some(t => t.name === 'Acceptance Failed Save')).toBe(false);
  await verifyReopened();
});
