import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { getServerSession } from 'next-auth/next';
import { proposalVersionStorage } from '@/lib/hybrid-storage-proposal';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { GET } from './route';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/api/auth/[...nextauth]/route', () => ({ authOptions: {} }));

let proposal: any = null;
jest.mock('@/lib/hybrid-storage-proposal', () => ({
  proposalStorage: { get: jest.fn(async () => proposal) },
  proposalVersionStorage: {
    getAll: jest.fn(async () => [
      { id: 'v2', proposalId: 'prop-1', version: 2, title: 'T2' },
      { id: 'v1', proposalId: 'prop-1', version: 1, title: 'T1' },
    ]),
    put: jest.fn(),
  },
}));
jest.mock('@/lib/hybrid-storage-community', () => ({
  communityStorage: { isMember: jest.fn(async () => false) },
}));

const params = { params: Promise.resolve({ id: 'prop-1' }) };
const req = () => new Request('https://example.test/api/proposals/prop-1/versions');

const asUser = (id: string) =>
  jest.mocked(getServerSession).mockResolvedValue({ user: { id } } as any);

describe('GET /api/proposals/[id]/versions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    proposal = {
      id: 'prop-1',
      title: 'T',
      authorId: 'author-1',
      communityId: 'comm-1',
      collaborators: [{ userId: 'editor-1', role: 'editor' }],
    };
  });

  it('lets a member of the linked community read versions', async () => {
    asUser('member-1');
    jest.mocked(communityStorage.isMember).mockResolvedValue(true as never);
    const res = await GET(req() as any, params as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body[0].version).toBe(2);
    expect(jest.mocked(proposalVersionStorage.getAll)).toHaveBeenCalledWith('prop-1');
  });

  it('rejects an unrelated signed-in user', async () => {
    asUser('stranger-1');
    jest.mocked(communityStorage.isMember).mockResolvedValue(false as never);
    const res = await GET(req() as any, params as any);
    expect(res.status).toBe(403);
  });

  it('lets the author read versions without a community membership check', async () => {
    asUser('author-1');
    const res = await GET(req() as any, params as any);
    expect(res.status).toBe(200);
    expect(jest.mocked(communityStorage.isMember)).not.toHaveBeenCalled();
  });
});
