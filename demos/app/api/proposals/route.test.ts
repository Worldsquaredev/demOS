import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { getServerSession } from 'next-auth/next';
import { proposalStorage, proposalVersionStorage } from '@/lib/hybrid-storage-proposal';
import { POST } from './route';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/api/auth/[...nextauth]/route', () => ({ authOptions: {} }));

jest.mock('@/lib/hybrid-storage-proposal', () => ({
  proposalStorage: {
    getForUser: jest.fn(async () => []),
    put: jest.fn(async () => ({})),
  },
  proposalVersionStorage: {
    put: jest.fn(async () => ({})),
  },
}));

let community: any = null;
jest.mock('@/lib/hybrid-storage-community', () => ({
  communityStorage: { get: jest.fn(async () => community) },
}));

const req = (body: unknown) =>
  new Request('https://example.test/api/proposals', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

describe('POST /api/proposals', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getServerSession).mockResolvedValue({ user: { id: 'author-1', name: 'A' } } as any);
  });

  it('writes version 1 of the new proposal', async () => {
    const res = await POST(req({
      title: 'My proposal',
      description: 'desc',
      sections: [{ id: 's1', title: 'S1', content: 'text', order: 0 }],
    }) as any);
    expect(res.status).toBe(201);
    const created = await res.json();

    expect(jest.mocked(proposalVersionStorage.put)).toHaveBeenCalledTimes(1);
    const [versionId, version] = jest.mocked(proposalVersionStorage.put).mock.calls[0];
    expect(versionId).toBe(version.id);
    expect(version.proposalId).toBe(created.id);
    expect(version.version).toBe(1);
    expect(version.title).toBe('My proposal');
    expect(version.description).toBe('desc');
    expect(version.sections).toEqual(created.sections);
    expect(version.authorId).toBe('author-1');
  });

  it('canonicalizes attachment urls and drops unsafe attachment ids on create', async () => {
    const res = await POST(req({
      title: 'With files',
      sections: [{
        id: 's1', title: 'S', content: 'x', order: 0,
        attachments: [
          { id: 'att 1', name: 'a.pdf', url: 'javascript:alert(1)', thumbnailUrl: 'https://evil.example/i.png' },
          { id: '../escape', name: 'bad' },
          { name: 'missing-id' },
        ],
      }],
    }) as any);
    expect(res.status).toBe(201);
    const created = await res.json();
    const atts = created.sections[0].attachments;
    expect(atts).toHaveLength(1);
    expect(atts[0].url).toBe(`/api/proposals/${created.id}/attachments/${encodeURIComponent('att 1')}`);
    expect(atts[0].thumbnailUrl).toBeUndefined();
    expect(JSON.stringify(created)).not.toContain('javascript:');
    expect(JSON.stringify(created)).not.toContain('evil.example');
  });

  it('404s a proposal for a community that does not exist, writing nothing', async () => {
    community = null;
    const res = await POST(req({ title: 'T', communityId: 'missing' }) as any);
    expect(res.status).toBe(404);
    expect(jest.mocked(proposalStorage.put)).not.toHaveBeenCalled();
    expect(jest.mocked(proposalVersionStorage.put)).not.toHaveBeenCalled();
  });

  it('403s a community proposal by a non-member, writing nothing', async () => {
    community = { id: 'comm-1', memberIds: ['m2'], createdById: 'm2' };
    const res = await POST(req({ title: 'T', communityId: 'comm-1' }) as any);
    expect(res.status).toBe(403);
    expect(jest.mocked(proposalStorage.put)).not.toHaveBeenCalled();
    expect(jest.mocked(proposalVersionStorage.put)).not.toHaveBeenCalled();
  });

  it('creates a community proposal for a member', async () => {
    community = { id: 'comm-1', memberIds: ['m2', 'author-1'], createdById: 'm2' };
    const res = await POST(req({ title: 'T', communityId: 'comm-1' }) as any);
    expect(res.status).toBe(201);
    expect((await res.json()).communityId).toBe('comm-1');
  });

  it('stores the new proposal as published (Windows has no draft stage)', async () => {
    const res = await POST(req({ title: 'T' }) as any);
    expect(res.status).toBe(201);
    const [, stored] = jest.mocked(proposalStorage.put).mock.calls[0];
    expect(stored.status).toBe('published');
    expect(stored.publishedAt).toEqual(expect.any(String));
  });
});
