// Public (unauthenticated) read endpoint. Uses the real route handler
// and real HybridStorage (InMemoryAdapter under jest). M8a: the static
// site's light client pulls through this route, so it must serve exactly
// the open-sync record set — and nothing else.
import { GET } from './route';
import hybridStorage from '@/lib/hybrid-storage';

const req = (url: string) => new Request(url, { method: 'GET' });

const put = async (data: Record<string, unknown>, timestamp = Date.now()) => {
  await hybridStorage.put({
    cid: `cid-${Math.random().toString(36).slice(2)}`,
    data,
    timestamp,
    signature: '',
    publicKey: 'test',
    vectorClock: {},
  } as any);
};

beforeEach(async () => {
  await hybridStorage.clear();
});

describe('GET /api/public/sync', () => {
  it('serves public records to an anonymous request with CORS open', async () => {
    await put({ type: 'poll', id: 'pub1', title: 'Public' });
    const res = await GET(req('https://n.test/api/public/sync'));
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    const body = await res.json();
    expect(body.data.some((o: any) => o.data.id === 'pub1')).toBe(true);
  });

  it('never returns credential-bearing objects or excluded types', async () => {
    await put({ type: 'profile', id: 'u1', name: 'A', metadata: { passwordHash: '$2a$HASH' } });
    await put({ type: 'passwordResetToken', id: 't1', token: 'tok', email: 'a@x' });
    await put({ type: 'custom', id: 'c1', nested: { deep: { privateKey: '0xdead' } } });
    await put({ type: 'poll', id: 'p1', title: 'Public' });

    for (const url of [
      'https://n.test/api/public/sync',
      'https://n.test/api/public/sync?type=passwordResetToken',
    ]) {
      const body = await (await GET(req(url))).json();
      const raw = JSON.stringify(body.data);
      expect(raw).not.toContain('passwordHash');
      expect(raw).not.toContain('privateKey');
      expect(raw).not.toContain('passwordResetToken');
    }
  });

  it('private-community content is unreachable without peer auth', async () => {
    await put({ type: 'community', id: 'priv1', name: 'Secret', visibility: 'private' });
    await put({ type: 'community', id: 'pub1', name: 'Open', visibility: 'public' });
    await put({ type: 'proposal', id: 'prop-priv', communityId: 'priv1', title: 'P' });
    await put({ type: 'poll', id: 'poll-priv', communityId: 'priv1', title: 'Q' });
    await put({ type: 'ballot', id: 'bal-priv', pollId: 'poll-priv', choice: 0 });
    await put({ type: 'comment', id: 'cmt-priv', targetType: 'proposal', targetId: 'prop-priv', body: 'hi' });
    await put({ type: 'proposal', id: 'prop-pub', communityId: 'pub1', title: 'Pub' });

    const body = await (await GET(req('https://n.test/api/public/sync'))).json();
    const raw = JSON.stringify(body.data);
    expect(raw).not.toContain('prop-priv');
    expect(raw).not.toContain('poll-priv');
    expect(raw).not.toContain('bal-priv');
    expect(raw).not.toContain('cmt-priv');
    expect(body.data.some((o: any) => o.data.id === 'prop-pub')).toBe(true);
  });

  it('paginates via the receive-sequence cursor like the peer route', async () => {
    for (let i = 0; i < 3; i++) await put({ type: 'auditSync', id: `a${i}` }, i);
    const p1 = await (await GET(req('https://n.test/api/public/sync?type=auditSync&limit=2'))).json();
    expect(p1.count).toBe(2);
    const p2 = await (await GET(req(`https://n.test/api/public/sync?type=auditSync&afterSeq=${p1.nextSeq}`))).json();
    expect(p2.count).toBe(1);
  });
});
