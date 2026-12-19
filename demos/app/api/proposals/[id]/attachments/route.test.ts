import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { getServerSession } from 'next-auth/next';
import { proposalAttachmentStorage, persistAttachmentFile, removeAttachmentFile } from '@/lib/proposals/local-attachment-storage';
import { pollStorage } from '@/lib/hybrid-storage-poll-vote';
import { GET, POST } from './route';
import { GET as GET_ONE, DELETE } from './[attachmentId]/route';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/api/auth/[...nextauth]/route', () => ({ authOptions: {} }));

let proposal: any = null;
let attachments: any[] = [];
let polls: any[] = [];
let storedFile: Buffer | null = null;

jest.mock('@/lib/proposals/local-attachment-storage', () => {
  const actual = jest.requireActual<typeof import('@/lib/proposals/local-attachment-storage')>(
    '@/lib/proposals/local-attachment-storage'
  );
  return {
    ...actual,
    persistAttachmentFile: jest.fn(async () => ({ storageName: 'uuid-1.pdf', type: 'application/pdf', size: 5 })),
    readAttachmentFile: jest.fn(async () => storedFile ?? Promise.reject(new Error('missing'))),
    removeAttachmentFile: jest.fn(async () => {}),
    proposalAttachmentStorage: {
      get: jest.fn(async (id: string) => attachments.find((a) => a.id === id) ?? null),
      forProposal: jest.fn(async (pid: string) => attachments.filter((a) => a.proposalId === pid)),
      put: jest.fn(async (r: any) => { attachments.push(r); }),
      delete: jest.fn(async (id: string) => {
        const n = attachments.length;
        attachments = attachments.filter((a) => a.id !== id);
        return attachments.length < n;
      }),
    },
  };
});
jest.mock('@/lib/hybrid-storage-proposal', () => ({
  proposalStorage: { get: jest.fn(async () => proposal) },
}));
jest.mock('@/lib/hybrid-storage-community', () => ({
  communityStorage: { isMember: jest.fn(async () => false) },
}));
jest.mock('@/lib/hybrid-storage-poll-vote', () => ({
  pollStorage: { getAll: jest.fn(async () => polls) },
}));

const params = { params: Promise.resolve({ id: 'prop-1' }) };
const oneParams = { params: Promise.resolve({ id: 'prop-1', attachmentId: 'att-1' }) };
const asUser = (id: string | null, name = 'User') =>
  jest.mocked(getServerSession).mockResolvedValue(id ? ({ user: { id, name } } as any) : (null as any));

// The route only calls request.formData(); jsdom's multipart parsing is
// unreliable, so stub it directly.
const uploadReq = () =>
  ({
    formData: async () => ({
      get: (key: string) =>
        key === 'file'
          ? { name: 'doc.pdf', type: 'application/pdf', size: 3, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }
          : null,
    }),
  }) as unknown as Request;
const getReq = () => new Request('https://example.test/api/proposals/prop-1/attachments');
const oneReq = (method = 'GET') =>
  new Request('https://example.test/api/proposals/prop-1/attachments/att-1', { method });

const attachment = (overrides: Record<string, unknown> = {}) => ({
  id: 'att-1', proposalId: 'prop-1', name: 'doc.pdf', type: 'application/pdf', size: 5,
  storageName: 'uuid-1.pdf', createdAt: '2026-01-01', uploadedById: 'author', uploadedByName: 'A',
  ...overrides,
});

describe('proposal attachments API', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    attachments = [attachment()];
    polls = [];
    storedFile = Buffer.from('%PDF-x');
    proposal = {
      id: 'prop-1',
      authorId: 'author',
      communityId: 'comm-1',
      collaborators: [
        { userId: 'editor', role: 'editor', status: 'accepted', acceptedAt: 'x' },
        { userId: 'viewer', role: 'viewer', status: 'accepted', acceptedAt: 'x' },
      ],
    };
    asUser('author');
  });

  it('requires sign-in', async () => {
    asUser(null);
    expect((await GET(getReq() as any, params as any)).status).toBe(401);
    expect((await POST(uploadReq() as any, params as any)).status).toBe(401);
    expect((await GET_ONE(oneReq() as any, oneParams as any)).status).toBe(401);
  });

  it('lets a writer upload and returns public metadata only', async () => {
    const res = await POST(uploadReq() as any, params as any);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.url).toBe('/api/proposals/prop-1/attachments/' + body.id);
    expect(body.storageName).toBeUndefined();
    expect(body.uploadedById).toBeUndefined();
    expect(jest.mocked(proposalAttachmentStorage.put)).toHaveBeenCalledTimes(1);
  });

  it('lets an editor upload but not a viewer or stranger', async () => {
    asUser('editor');
    expect((await POST(uploadReq() as any, params as any)).status).toBe(201);
    asUser('viewer');
    expect((await POST(uploadReq() as any, params as any)).status).toBe(403);
    asUser('stranger');
    expect((await POST(uploadReq() as any, params as any)).status).toBe(403);
  });

  it('lets a community member list and download but not write', async () => {
    const { communityStorage } = jest.requireMock('@/lib/hybrid-storage-community') as any;
    communityStorage.isMember.mockResolvedValue(true);
    asUser('member-1');
    expect((await GET(getReq() as any, params as any)).status).toBe(200);
    const dl = await GET_ONE(oneReq() as any, oneParams as any);
    expect(dl.status).toBe(200);
    expect((await POST(uploadReq() as any, params as any)).status).toBe(403);
    expect((await DELETE(oneReq('DELETE') as any, oneParams as any)).status).toBe(403);
  });

  it('returns safe download headers and never leaks storage names', async () => {
    const res = await GET_ONE(oneReq() as any, oneParams as any);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/pdf');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Content-Security-Policy')).toBe("default-src 'none'; sandbox");
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(res.headers.get('Content-Disposition')).toContain('attachment');
    expect(res.headers.get('Content-Disposition')).not.toContain('uuid-1');
  });

  it('404s on an attachment that belongs to another proposal', async () => {
    attachments = [attachment({ proposalId: 'other-prop' })];
    expect((await GET_ONE(oneReq() as any, oneParams as any)).status).toBe(404);
    expect((await DELETE(oneReq('DELETE') as any, oneParams as any)).status).toBe(404);
  });

  it('enforces the 10-file cap', async () => {
    attachments = Array.from({ length: 10 }, (_, i) => attachment({ id: `a${i}` }));
    const res = await POST(uploadReq() as any, params as any);
    expect(res.status).toBe(409);
    expect(jest.mocked(persistAttachmentFile)).not.toHaveBeenCalled();
  });

  it('freezes uploads and deletes once voting opened — no writes at all', async () => {
    polls = [{ id: 'poll-1', proposalId: 'prop-1' }];
    expect((await POST(uploadReq() as any, params as any)).status).toBe(409);
    expect((await DELETE(oneReq('DELETE') as any, oneParams as any)).status).toBe(409);
    expect(jest.mocked(persistAttachmentFile)).not.toHaveBeenCalled();
    expect(jest.mocked(removeAttachmentFile)).not.toHaveBeenCalled();
    expect(jest.mocked(proposalAttachmentStorage.delete)).not.toHaveBeenCalled();
  });

  it('lets a writer delete, removing file and metadata', async () => {
    const res = await DELETE(oneReq('DELETE') as any, oneParams as any);
    expect(res.status).toBe(204);
    expect(jest.mocked(removeAttachmentFile)).toHaveBeenCalledTimes(1);
    expect(jest.mocked(proposalAttachmentStorage.delete)).toHaveBeenCalledWith('att-1');
  });

  it('surfaces file validation failures as 400', async () => {
    const { AttachmentValidationError } = jest.requireActual('@/lib/proposals/local-attachment-storage') as any;
    jest.mocked(persistAttachmentFile).mockRejectedValueOnce(new AttachmentValidationError('This file type is not allowed'));
    const res = await POST(uploadReq() as any, params as any);
    expect(res.status).toBe(400);
    expect(await res.text()).toBe('This file type is not allowed');
  });
});
