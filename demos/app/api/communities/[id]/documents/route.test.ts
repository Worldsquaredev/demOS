// Community documents are member content — real storage, synthetic session.
import { getServerSession } from 'next-auth/next';
import { GET, POST } from './route';
import hybridStorage from '@/lib/hybrid-storage';
import { communityStorage } from '@/lib/hybrid-storage-community';
// engine enforcement covered by lib/core/records/engine.test.ts and m2b1.test.ts
import { optOutOfEngine } from '@/test-utils/engine-opt-out';
optOutOfEngine();

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));

const asUser = (user: any | null) =>
  jest.mocked(getServerSession).mockResolvedValue((user ? { user } : null) as any);

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const getReq = (id: string) => new Request(`https://t.test/api/communities/${id}/documents`);
const postReq = (id: string, body: any) =>
  new Request(`https://t.test/api/communities/${id}/documents`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

beforeEach(async () => {
  jest.clearAllMocks();
  await hybridStorage.clear();
  await communityStorage.put('comm-1', {
    id: 'comm-1', name: 'C', memberIds: ['member-1'], createdById: 'member-1',
  });
});

describe('GET /api/communities/[id]/documents', () => {
  it('401s anonymous readers and 403s non-members', async () => {
    asUser({ id: 'member-1' });
    await POST(postReq('comm-1', { title: 'Secret doc', body: 'member only' }), params('comm-1') as any);

    asUser(null);
    expect((await GET(getReq('comm-1'), params('comm-1') as any)).status).toBe(401);

    asUser({ id: 'outsider' });
    expect((await GET(getReq('comm-1'), params('comm-1') as any)).status).toBe(403);
  });

  it('returns documents to members', async () => {
    asUser({ id: 'member-1' });
    await POST(postReq('comm-1', { title: 'Secret doc', body: 'member only' }), params('comm-1') as any);
    const res = await GET(getReq('comm-1'), params('comm-1') as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0].body).toBe('member only');
  });

  it('404s for a missing community', async () => {
    asUser({ id: 'member-1' });
    expect((await GET(getReq('nope'), params('nope') as any)).status).toBe(404);
  });
});
