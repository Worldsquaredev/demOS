/** Store-and-forward to entry nodes (network/forward.ts) and the built-in entry node list. */
const pages: Array<{ data: any[]; nextSeq: number; headSeq: number }> = [];
jest.mock('../hybrid-storage', () => ({
  __esModule: true,
  default: {
    _impl: { storeId: async () => 'store-1' },
    peerAuthHeaders: async () => ({ 'x-demos-node-did': 'did:ethr:0xme' }),
  },
}));
jest.mock('../public-read', () => ({
  servablePage: jest.fn(async ({ afterSeq }: { afterSeq: number }) =>
    pages.find((p) => p.nextSeq > afterSeq) ?? { data: [], nextSeq: afterSeq, headSeq: afterSeq }),
}));

import fs from 'fs';
import os from 'os';
import path from 'path';
import { batches, forwardTo, notePulledFrom } from './forward';
import { SHIPPED_ENTRY_NODES, starterConfig, withStarterContacts } from '../../../lib/core/records/peers';

const rec = (cid: string, seq: number) => ({ cid, recvSeq: seq, data: { type: 'post', body: 'x'.repeat(10) }, signature: 's' });
const ENTRY = 'https://node.test';

const tempDirs: string[] = [];
afterAll(() => { for (const d of tempDirs) fs.rmSync(d, { recursive: true, force: true }); });

beforeEach(() => {
  process.env.DEMOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'demos-forward-'));
  tempDirs.push(process.env.DEMOS_DATA_DIR);
  (globalThis as any).__demosForward = undefined;
  pages.length = 0;
});

describe('forwardTo', () => {
  it('sends everything new in order, without the receive sequence, then remembers where it got to', async () => {
    pages.push({ data: [rec('a', 1), rec('b', 2)], nextSeq: 2, headSeq: 3 }, { data: [rec('c', 3)], nextSeq: 3, headSeq: 3 });
    const posts: any[] = [];
    const post = jest.fn(async (url: string, init: any) => { posts.push({ url, body: JSON.parse(init.body), headers: init.headers }); return { ok: true } as any; });
    const fwd = forwardTo;
    expect(await fwd(ENTRY, post as any)).toBe(3);
    expect(posts.map((p) => p.url)).toEqual([`${ENTRY}/api/storage/sync`, `${ENTRY}/api/storage/sync`]);
    expect(posts.flatMap((p) => p.body.objects.map((o: any) => o.cid))).toEqual(['a', 'b', 'c']);
    expect(posts[0].body.objects[0]).not.toHaveProperty('recvSeq');
    expect(posts[0].headers['x-demos-node-did']).toBe('did:ethr:0xme');
    const saved = JSON.parse(fs.readFileSync(path.join(process.env.DEMOS_DATA_DIR!, 'forward-cursors.json'), 'utf8'));
    expect(saved[ENTRY]).toEqual({ storeId: 'store-1', seq: 3 });
    post.mockClear();
    expect(await fwd(ENTRY, post as any)).toBe(0);
    expect(post).not.toHaveBeenCalled();
  });

  it('does not echo records that came from the same entry node', async () => {
    pages.push({ data: [rec('a', 1), rec('b', 2)], nextSeq: 2, headSeq: 2 });
    notePulledFrom(ENTRY, 'a');
    const sent: string[] = [];
    await forwardTo(ENTRY, (async (_u: string, init: any) => { sent.push(...JSON.parse(init.body).objects.map((o: any) => o.cid)); return { ok: true }; }) as any);
    expect(sent).toEqual(['b']);
  });

  it('keeps its place when the entry node refuses or cannot be reached', async () => {
    pages.push({ data: [rec('a', 1)], nextSeq: 1, headSeq: 1 });
    expect(await forwardTo(ENTRY, (async () => ({ ok: false, status: 503 })) as any)).toBe(0);
    expect(fs.existsSync(path.join(process.env.DEMOS_DATA_DIR!, 'forward-cursors.json'))).toBe(false);
    const sent: string[] = [];
    await forwardTo(ENTRY, (async (_u: string, init: any) => { sent.push(...JSON.parse(init.body).objects.map((o: any) => o.cid)); return { ok: true }; }) as any);
    expect(sent).toEqual(['a']);
  });

  it('splits large pages under the transfer limit', () => {
    const big = Array.from({ length: 10 }, (_, i) => ({ cid: String(i), data: { body: 'y'.repeat(9000) } }));
    const parts = batches(big as any, 48 * 1024);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.flat().map((o) => o.cid)).toEqual(big.map((o) => o.cid));
    for (const part of parts) expect(JSON.stringify(part).length).toBeLessThanOrEqual(48 * 1024 + part.length + 2);
  });

  it('counts the transfer limit in bytes, not characters', () => {
    const wide = Array.from({ length: 10 }, (_, i) => ({ cid: String(i), data: { body: '€'.repeat(9000) } }));
    for (const part of batches(wide as any, 48 * 1024)) {
      expect(Buffer.byteLength(JSON.stringify(part))).toBeLessThanOrEqual(48 * 1024 + 2);
    }
  });
});

describe('built-in entry nodes', () => {
  it('release builds use the shipped entry node; labs and tests turn it off with an empty value', () => {
    expect(starterConfig(undefined, true)).toBe(SHIPPED_ENTRY_NODES.join(','));
    expect(starterConfig(undefined, false)).toBe('');
    expect(starterConfig('', true)).toBe('');
    expect(starterConfig('https://lab.test', true)).toBe('https://lab.test');
    expect(withStarterContacts([], 'https://relay.test').map((p) => [p.origin, p.source])).toEqual([['https://relay.test', 'bootstrap']]);
    // ADR 085: starting points are onion addresses; plain http and LAN addresses never are.
    const onion = `http://${'a'.repeat(56)}.onion`;
    expect(withStarterContacts([], `${onion},http://192.168.0.26:43180,http://${'a'.repeat(55)}.onion`).map((p) => p.origin)).toEqual([onion]);
  });
});
