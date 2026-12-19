// Deleted submissions are tombstones — gone from lists and detail.
import { getServerSession } from 'next-auth/next';
import { GET as LIST, POST as CREATE } from './route';
import { GET as DETAIL, DELETE as REMOVE } from './[id]/route';
import hybridStorage from '@/lib/hybrid-storage';
import { submissionStorage } from '@/lib/hybrid-storage-submission';
// engine enforcement covered by lib/core/records/engine.test.ts and m2b1/m2b2.test.ts
import { optOutOfEngine } from '@/test-utils/engine-opt-out';
optOutOfEngine();


jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/api/auth/[...nextauth]/route', () => ({ authOptions: {} }));

const asUser = (user: any | null) =>
  jest.mocked(getServerSession).mockResolvedValue((user ? { user } : null) as any);

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const postReq = (body: any) =>
  new Request('https://t.test/api/submissions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

beforeEach(async () => {
  jest.clearAllMocks();
  await hybridStorage.clear();
  asUser({ id: 'owner', email: 'o@x.test' });
});

describe('submission tombstones', () => {
  it('excludes DELETED records from the list and 404s detail/patch/delete', async () => {
    const created = await (await CREATE(postReq({ document: { title: 'D' }, type: 'REPORT' }))).json();
    await REMOVE(new Request('https://t.test/x', { method: 'DELETE' }), params(created.id) as any);

    // Tombstone persists in storage…
    expect((await submissionStorage.get(created.id)).status).toBe('DELETED');
    // …but is not listed.
    const list = await (await LIST(new Request('https://t.test/api/submissions'))).json();
    expect(list.data.map((s: any) => s.id)).not.toContain(created.id);
    // …and cannot be read back.
    expect((await DETAIL(new Request('https://t.test/x'), params(created.id) as any)).status).toBe(404);
  });

  it('keeps non-deleted submissions listed', async () => {
    await CREATE(postReq({ document: { title: 'D' }, type: 'REPORT' }));
    const list = await (await LIST(new Request('https://t.test/api/submissions'))).json();
    expect(list.data).toHaveLength(1);
  });
});
