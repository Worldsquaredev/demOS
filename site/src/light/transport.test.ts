import { fetchFromPeers } from './transport';

/**
 * Fetch is stubbed end-to-end: seeds come from the site's static
 * peers.json, exchange adds candidates, and sync pages paginate on the
 * receive-sequence cursor. The client must only ever issue GETs to the
 * two public read endpoints.
 */
const requests: string[] = [];

const respond = (url: string) => {
  if (url === '/peers.json') {
    return { peers: ['https://seed.example'] };
  }
  if (url === 'https://seed.example/api/public/peers') {
    return { peers: [{ origin: 'https://peer2.example', did: 'did:ethr:0x' + 'ab'.repeat(20), lastSeen: 1 }] };
  }
  if (url === 'https://peer2.example/api/public/peers') {
    return { peers: [] };
  }
  if (url === 'https://seed.example/api/public/sync?afterSeq=0&limit=500') {
    return { data: [{ cid: 'c1', data: { type: 'x', id: '1' }, timestamp: 1, signature: 's', publicKey: 'p' }], nextSeq: 5, count: 1 };
  }
  if (url === 'https://seed.example/api/public/sync?afterSeq=5&limit=500') {
    return { data: [], nextSeq: 5, count: 0 };
  }
  if (url === 'https://peer2.example/api/public/sync?afterSeq=0&limit=500') {
    // Duplicate of c1 plus a new record — dedupe happens by cid.
    return {
      data: [
        { cid: 'c1', data: { type: 'x', id: '1' }, timestamp: 1, signature: 's', publicKey: 'p' },
        { cid: 'c2', data: { type: 'x', id: '2' }, timestamp: 1, signature: 's', publicKey: 'p' },
      ],
      nextSeq: 0, count: 2,
    };
  }
  throw new Error(`unexpected request: ${url}`);
};

beforeEach(() => {
  requests.length = 0;
  (globalThis as any).fetch = jest.fn(async (url: string, init?: RequestInit) => {
    requests.push(url);
    if (init?.method && init.method !== 'GET') throw new Error('non-GET request attempted');
    return { ok: true, json: async () => respond(url) } as Response;
  });
});

describe('light-client transport', () => {
  it('bootstraps from peers.json, exchanges, paginates and dedupes', async () => {
    const out = await fetchFromPeers();
    expect(out.peersOk).toEqual(expect.arrayContaining(['https://seed.example', 'https://peer2.example']));
    expect(out.records.map((r) => r.cid).sort()).toEqual(['c1', 'c2']);
    // Seed pulled both pages; discovered peer joined via exchange.
    expect(requests).toContain('https://seed.example/api/public/sync?afterSeq=5&limit=500');
    expect(requests).toContain('https://seed.example/api/public/peers');
    // Only the two public read endpoints were touched.
    expect(requests.every((u) =>
      u === '/peers.json' || u.includes('/api/public/sync') || u.includes('/api/public/peers'))).toBe(true);
  });

  it('reports no reachable peers instead of failing', async () => {
    (globalThis as any).fetch = jest.fn(async () => { throw new Error('network down'); });
    const out = await fetchFromPeers();
    expect(out.peersOk).toEqual([]);
    expect(out.records).toEqual([]);
  });
});
