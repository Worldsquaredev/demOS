// Comment threads inherit target visibility. Real storage adapters;
// only the session is synthetic.
import { getServerSession } from 'next-auth/next';
import { GET, POST } from './route';
import hybridStorage from '@/lib/hybrid-storage';
import { proposalStorage } from '@/lib/hybrid-storage-proposal';
import { pollStorage } from '@/lib/hybrid-storage-poll-vote';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { commentStorage } from '@/lib/hybrid-storage-social';
// engine enforcement covered by lib/core/records/engine.test.ts and m2b1.test.ts
import { optOutOfEngine } from '@/test-utils/engine-opt-out';
optOutOfEngine();

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/api/auth/[...nextauth]/route', () => ({ authOptions: {} }));

const asUser = (user: any | null) =>
  jest.mocked(getServerSession).mockResolvedValue((user ? { user } : null) as any);

const getReq = (targetId: string) =>
  new Request(`https://t.test/api/comments?targetId=${targetId}`);
const postReq = (body: any) =>
  new Request('https://t.test/api/comments', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

beforeEach(async () => {
  jest.clearAllMocks();
  await hybridStorage.clear();
});

describe('comment thread visibility', () => {
  it('hides a private proposal thread from anonymous readers (404, not the discussion)', async () => {
    await proposalStorage.put('priv-prop', {
      id: 'priv-prop', title: 'Private', authorId: 'owner', status: 'published',
    });
    asUser({ id: 'owner', name: 'Owner', email: 'owner@example.invalid' });
    await POST(postReq({ targetId: 'priv-prop', content: 'secret thread' }));

    asUser(null);
    const res = await GET(getReq('priv-prop'));
    expect(res.status).toBe(404);
  });

  it('rejects an outsider posting to a proposal they cannot read', async () => {
    await proposalStorage.put('priv-prop', {
      id: 'priv-prop', title: 'Private', authorId: 'owner', status: 'published',
    });
    asUser({ id: 'outsider', email: 'out@example.invalid' });
    const res = await POST(postReq({ targetId: 'priv-prop', content: 'should fail' }));
    expect(res.status).toBe(404);
  });

  it('lets a community member read and post on the community proposal', async () => {
    await communityStorage.put('comm-1', {
      id: 'comm-1', name: 'C', memberIds: ['member'], createdById: 'member',
    });
    await proposalStorage.put('comm-prop', {
      id: 'comm-prop', title: 'Community', authorId: 'owner',
      status: 'published', communityId: 'comm-1',
    });
    asUser({ id: 'member', name: 'M', email: 'm@example.invalid' });
    const res = await POST(postReq({ targetId: 'comm-prop', content: 'member comment' }));
    expect(res.status).toBe(201);
    const list = await (await GET(getReq('comm-prop'))).json();
    expect(list).toHaveLength(1);
  });

  it('lets anonymous readers see a public poll thread but not a private one', async () => {
    await pollStorage.put('pub-poll', { id: 'pub-poll', status: 'PUBLISHED', isPublic: true, options: [] });
    await pollStorage.put('priv-poll', { id: 'priv-poll', status: 'PUBLISHED', isPublic: false, createdById: 'c', options: [] });
    asUser(null);
    expect((await GET(getReq('pub-poll'))).status).toBe(200);
    expect((await GET(getReq('priv-poll'))).status).toBe(404);
  });

  it('404s threads on targets that do not exist', async () => {
    asUser({ id: 'u' });
    expect((await GET(getReq('missing'))).status).toBe(404);
  });

  it('never leaks the commenter email address in responses', async () => {
    await pollStorage.put('pub-poll', { id: 'pub-poll', status: 'PUBLISHED', isPublic: true, options: [] });
    asUser({ id: 'owner', name: 'Owner', email: 'owner@example.invalid' });
    const created = await (await POST(postReq({ targetId: 'pub-poll', content: 'hi' }))).json();
    expect(JSON.stringify(created)).not.toContain('owner@example.invalid');

    asUser(null);
    const list = await (await GET(getReq('pub-poll'))).json();
    expect(JSON.stringify(list)).not.toContain('owner@example.invalid');
    expect(list[0].user.name).toBe('Owner');
  });

  it('keeps author-owned edit/delete behavior working', async () => {
    await pollStorage.put('pub-poll', { id: 'pub-poll', status: 'PUBLISHED', isPublic: true, options: [] });
    asUser({ id: 'owner', name: 'Owner' });
    await POST(postReq({ targetId: 'pub-poll', content: 'mine' }));
    const all = await commentStorage.getForTarget('pub-poll');
    expect(all).toHaveLength(1);
    await commentStorage.delete(all[0].id);
    expect(await commentStorage.getForTarget('pub-poll')).toHaveLength(0);
  });
});
