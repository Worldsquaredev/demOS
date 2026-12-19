import { describe, it, expect, beforeEach, jest } from '@jest/globals';
// engine enforcement covered by lib/core/records/engine.test.ts and m2b1.test.ts
import { optOutOfEngine } from '@/test-utils/engine-opt-out';
optOutOfEngine();
jest.mock('@/lib/records/write', () => require('@/test-utils/records-mocks').writeModule);
jest.mock('@/lib/records/entries', () => require('@/test-utils/records-mocks').entriesModule);
jest.mock('@/lib/records/server-view', () => require('@/test-utils/records-mocks').serverViewModule);
import { getServerSession } from 'next-auth/next';
import { proposalStorage, proposalVersionStorage } from '@/lib/hybrid-storage-proposal';
import { pollStorage } from '@/lib/hybrid-storage-poll-vote';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { PUT } from './route';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/api/auth/[...nextauth]/route', () => ({ authOptions: {} }));

let proposal: any = null;
let versions: any[] = [];
let polls: any[] = [];

jest.mock('@/lib/hybrid-storage-proposal', () => ({
  serializeProposalMutation: jest.requireActual<any>('@/lib/hybrid-storage-proposal').serializeProposalMutation,
  proposalStorage: {
    get: jest.fn(async () => proposal),
    update: jest.fn(async (_id: string, fields: any) => ({ ...proposal, ...fields })),
  },
  proposalVersionStorage: {
    getAll: jest.fn(async () => versions),
    put: jest.fn(async (_id: string, v: any) => { versions.unshift(v); }),
  },
}));
jest.mock('@/lib/hybrid-storage-poll-vote', () => ({
  pollStorage: { getAll: jest.fn(async () => polls) },
}));
jest.mock('@/lib/hybrid-storage-community', () => ({
  communityStorage: { isMember: jest.fn(async () => false) },
}));

// The tag store runs on the real HybridStorage InMemoryAdapter — the
// tag tests exercise the actual resolve/dedupe path, not a mock.
import { tagStorage } from '@/lib/hybrid-storage-tag';

const params = { params: Promise.resolve({ id: 'prop-1' }) };
const req = (body: unknown) =>
  new Request('https://example.test/api/proposals/prop-1', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

const baseProposal = (overrides: Record<string, unknown> = {}) => ({
  id: 'prop-1',
  title: 'Old title',
  description: 'old',
  content: {},
  status: 'draft',
  communityId: null,
  authorId: 'author-1',
  collaborators: [
    // Legacy shape: no status, acceptedAt marks them accepted.
    { userId: 'author-1', role: 'admin', acceptedAt: '2026-01-01T00:00:00Z' },
    { userId: 'editor-1', role: 'editor', acceptedAt: '2026-01-01T00:00:00Z' },
    { userId: 'viewer-1', role: 'viewer', acceptedAt: '2026-01-01T00:00:00Z' },
    { userId: 'commenter-1', role: 'commenter', acceptedAt: '2026-01-01T00:00:00Z' },
    // A pending invite grants nothing.
    { userId: 'pending-1', role: 'editor', status: 'pending', invitedAt: '2026-01-01T00:00:00Z', acceptedAt: null },
  ],
  sections: [{ id: 's1', title: 'S1', content: 'text', order: 0 }],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
  ...overrides,
});

const asUser = (id: string) =>
  jest.mocked(getServerSession).mockResolvedValue({ user: { id } } as any);

describe('PUT /api/proposals/[id]', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    proposal = baseProposal();
    versions = [{ id: 'v1', proposalId: 'prop-1', version: 1 }];
    polls = [];
    // Idempotent: slug dedupe makes re-seeding a no-op.
    await tagStorage.findOrCreate('Budget', 'someone');
    asUser('author-1');
  });

  it('lets the author update title and sections before voting, and writes the next version', async () => {
    const res = await PUT(req({
      title: 'New title',
      sections: [
        { id: 's1', title: 'S1', content: 'revised', order: 0, attachments: [{ id: 'a1', name: 'f.pdf', type: 'pdf', size: 10, url: 'https://x', evil: 'drop-me' }], extra: 'ignored' },
        { id: 's3', title: 'S3', content: '', order: 2, attachments: [
          { id: 'a2', name: 'x.pdf', url: 'javascript:alert(1)', thumbnailUrl: 'https://evil.example/x.png' },
          { id: 'a/b', name: 'traversal' },
          { name: 'no-id' },
        ] },
        { title: 'S2', content: 'new section' },
      ],
    }) as any, params as any);

    expect(res.status).toBe(200);
    expect(jest.mocked(proposalStorage.update)).toHaveBeenCalledWith('prop-1', {
      title: 'New title',
      sections: [
        { id: 's1', title: 'S1', content: 'revised', order: 0, attachments: [{ id: 'a1', name: 'f.pdf', type: 'pdf', size: 10, url: '/api/proposals/prop-1/attachments/a1' }] },
        { id: 's3', title: 'S3', content: '', order: 2, attachments: [
          { id: 'a2', name: 'x.pdf', url: '/api/proposals/prop-1/attachments/a2' },
        ] },
        { id: 'section-2', title: 'S2', content: 'new section', order: 2, attachments: [] },
      ],
    });
    expect(jest.mocked(proposalVersionStorage.put)).toHaveBeenCalledTimes(1);
    const version = jest.mocked(proposalVersionStorage.put).mock.calls[0][1];
    expect(version.proposalId).toBe('prop-1');
    expect(version.version).toBe(2);
    expect(version.title).toBe('New title');
    expect(version.authorId).toBe('author-1');
  });

  it('lets a collaborator with role editor update', async () => {
    asUser('editor-1');
    const res = await PUT(req({ title: 'Editor title' }) as any, params as any);
    expect(res.status).toBe(200);
    expect(jest.mocked(proposalStorage.update)).toHaveBeenCalledWith('prop-1', { title: 'Editor title' });
    expect(jest.mocked(proposalVersionStorage.put)).toHaveBeenCalledTimes(1);
  });

  it('rejects viewer and commenter collaborators with 403 and no writes', async () => {
    for (const uid of ['viewer-1', 'commenter-1', 'stranger-1']) {
      asUser(uid);
      const res = await PUT(req({ title: 'Nope' }) as any, params as any);
      expect(res.status).toBe(403);
    }
    expect(jest.mocked(proposalStorage.update)).not.toHaveBeenCalled();
    expect(jest.mocked(proposalVersionStorage.put)).not.toHaveBeenCalled();
  });

  it('restores a revision intact: structured content and section attachments reach storage and the new version', async () => {
    // Simulates the editor's restore: PUT the stored snapshot — title,
    // description, content, sections including their attachments.
    const res = await PUT(req({
      title: 'Restored title',
      description: 'restored description',
      content: { blocks: [{ type: 'paragraph', text: 'old body' }] },
      sections: [
        {
          id: 's1', title: 'S1', content: 'restored section text', order: 0,
          attachments: [{ id: 'att-9', name: 'brief.pdf', type: 'application/pdf', size: 123, url: 'https://attacker.example/x' }],
        },
      ],
    }) as any, params as any);

    expect(res.status).toBe(200);
    const fields = jest.mocked(proposalStorage.update).mock.calls[0][1] as any;
    expect(fields.content).toEqual({ blocks: [{ type: 'paragraph', text: 'old body' }] });
    // The attachment reference survives — with the canonical URL rebuilt,
    // never the client-supplied one.
    expect(fields.sections[0].attachments).toEqual([
      expect.objectContaining({ id: 'att-9', name: 'brief.pdf', url: '/api/proposals/prop-1/attachments/att-9' }),
    ]);
    const version = jest.mocked(proposalVersionStorage.put).mock.calls[0][1] as any;
    expect(version.content).toEqual({ blocks: [{ type: 'paragraph', text: 'old body' }] });
    expect(version.sections[0].attachments).toEqual([
      expect.objectContaining({ id: 'att-9', url: '/api/proposals/prop-1/attachments/att-9' }),
    ]);
  });

  it('backfills the pre-edit state as version 1 for legacy proposals, then writes version 2', async () => {
    versions = [];
    const res = await PUT(req({ title: 'Revised title' }) as any, params as any);
    expect(res.status).toBe(200);

    const putMock = jest.mocked(proposalVersionStorage.put);
    expect(putMock).toHaveBeenCalledTimes(2);
    const [firstId, first] = putMock.mock.calls[0];
    expect(first.version).toBe(1);
    expect(first.title).toBe('Old title');
    expect(first.sections).toEqual(proposal.sections);
    expect(first.authorId).toBe('author-1');
    expect(first.createdAt).toBe(proposal.updatedAt ?? proposal.createdAt);
    const [secondId, second] = putMock.mock.calls[1];
    expect(second.version).toBe(2);
    expect(second.title).toBe('Revised title');
    expect(second.authorId).toBe('author-1');
    expect(firstId).not.toBe(secondId);
  });

  it.each([
    [{ status: 'invalid-status' }],
    [{ communityId: '' }],
    [{ communityId: 42 }],
    [{ content: 'not-an-object' }],
    [{ content: null }],
  ])('rejects invalid input %j with 400 and no writes', async (body) => {
    const res = await PUT(req(body) as any, params as any);
    expect(res.status).toBe(400);
    expect(jest.mocked(proposalStorage.update)).not.toHaveBeenCalled();
    expect(jest.mocked(proposalVersionStorage.put)).not.toHaveBeenCalled();
  });

  it('returns 409 with the freeze message when a linked poll exists, with no writes', async () => {
    polls = [{ id: 'poll-1', proposalId: 'prop-1' }];
    versions = [];
    const res = await PUT(req({ title: 'Too late' }) as any, params as any);
    expect(res.status).toBe(409);
    expect(await res.text()).toBe('This proposal is frozen because voting has opened.');
    expect(jest.mocked(proposalStorage.update)).not.toHaveBeenCalled();
    expect(jest.mocked(proposalVersionStorage.put)).not.toHaveBeenCalled();
  });

  it('assigns tags: resolves existing ids, dedupes and creates names, persists tagIds', async () => {
    const res = await PUT(req({
      tags: [
        { id: 'budget' },            // existing id wins
        { id: 'tag-123-fake', name: 'Transit' }, // unknown id falls back to name → create
        'budget',                      // name dedupes to the existing tag
        { name: 'parks' },             // new name → created by the caller
      ],
    }) as any, params as any);
    expect(res.status).toBe(200);
    const fields = jest.mocked(proposalStorage.update).mock.calls[0][1] as any;
    expect(fields.tagIds).toEqual(['budget', 'transit', 'parks']);
    // 'Transit' was created under the saving user's identity.
    const transit = await tagStorage.findBySlug('transit');
    expect(transit?.createdBy).toBe('author-1');
  });

  it.each([
    [Array.from({ length: 21 }, (_, i) => `tag-${i}`)],  // over the 20-tag cap
    [['']],                                             // empty name
    [['x'.repeat(41)]],                                 // name too long
    [[{ id: 'tag-ghost' }]],                            // unknown id, no name fallback
    [[{ name: 7 }]],                                    // non-string name
    [[42]],                                             // non-string/object item
    [[null]],
  ])('rejects invalid tags %j with 400 and no writes', async (bad) => {
    const res = await PUT(req({ tags: bad }) as any, params as any);
    expect(res.status).toBe(400);
    expect(jest.mocked(proposalStorage.update)).not.toHaveBeenCalled();
  });

  it('rejects a blank title with 400 and no writes', async () => {
    const res = await PUT(req({ title: '   ' }) as any, params as any);
    expect(res.status).toBe(400);
    expect(jest.mocked(proposalStorage.update)).not.toHaveBeenCalled();
  });

  it('rejects oversized sections with 400 and no writes', async () => {
    const res = await PUT(req({ sections: Array.from({ length: 51 }, () => ({ title: 's', content: '' })) }) as any, params as any);
    expect(res.status).toBe(400);
    expect(jest.mocked(proposalStorage.update)).not.toHaveBeenCalled();
  });

  it('does not set publishedAt unless status changes to published', async () => {
    const res = await PUT(req({ title: 'Draft stays draft' }) as any, params as any);
    expect(res.status).toBe(200);
    const fields = jest.mocked(proposalStorage.update).mock.calls[0][1] as any;
    expect(fields.publishedAt).toBeUndefined();
  });
});
