// Impact: ISO timestamps must not crash the score path, and view
// tracking is a read-gated mutation, not an open updatedAt writer.
import { getServerSession } from 'next-auth/next';
import { GET, POST } from './route';
import hybridStorage from '@/lib/hybrid-storage';
import { proposalStorage } from '@/lib/hybrid-storage-proposal';
// engine enforcement covered by lib/core/records/engine.test.ts and m2b1.test.ts
import { optOutOfEngine } from '@/test-utils/engine-opt-out';
optOutOfEngine();

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));

const asUser = (user: any | null) =>
  jest.mocked(getServerSession).mockResolvedValue((user ? { user } : null) as any);

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const postReq = (body: any) =>
  new Request('https://t.test/x', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const seed = async (over: any = {}) => {
  await proposalStorage.put('prop-1', {
    id: 'prop-1', title: 'T', authorId: 'author', status: 'published',
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    ...over,
  });
};

beforeEach(async () => {
  jest.clearAllMocks();
  await hybridStorage.clear();
});

describe('GET /api/proposals/[id]/impact', () => {
  it('computes a score on ISO-string timestamps without crashing', async () => {
    await seed();
    asUser(null);
    const res = await GET(new Request('https://t.test/x'), params('prop-1') as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(typeof body.score).toBe('number');
  });
});

describe('POST /api/proposals/[id]/impact', () => {
  it('forbids outsiders from recording views (and bumping updatedAt)', async () => {
    await seed();
    const before = (await proposalStorage.get('prop-1')).updatedAt;
    asUser({ id: 'outsider' });
    const res = await POST(postReq({ duration: 5 }), params('prop-1') as any);
    expect(res.status).toBe(403);
    expect((await proposalStorage.get('prop-1')).updatedAt).toBe(before);
  });

  it('lets the author track a view', async () => {
    await seed();
    asUser({ id: 'author' });
    const res = await POST(postReq({ duration: 5 }), params('prop-1') as any);
    expect(res.status).toBe(200);
  });
});
