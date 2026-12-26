// @jest-environment node
// M4b-4 relay: verified-key route selection and the persisted pool
// (replay guard, delay, forward/deliver flush, counters, drop rules).
import { bytesToHex, randomBytes } from '@noble/hashes/utils';
import { buildOnion, peelOnion, relayPubKey } from '../../../lib/core/relay/onion';
import { pubKeyToAddress } from '../../../lib/core/records/sealed';
import { pickRoute, clearRelayKeyCache } from './client';
import { addCandidate } from '../network/discovery';
import {
  markSeen, enqueue, flushRelayPool, relayCounters, poolSize, SEEN_CAP,
} from './pool';

const node = () => {
  const priv = bytesToHex(randomBytes(32));
  const pub = relayPubKey(priv);
  return { priv, pub, did: `did:ethr:${pubKeyToAddress(pub)}` };
};

const record = (n = 0): any => ({
  cid: `cid-${n}-${Math.random().toString(36).slice(2)}`,
  data: { type: 'anon-ballot', id: `v|${n}`, voteKind: 'poll', voteId: 'p', ballotKey: '0x' + 'aa'.repeat(20), choiceHash: '0x' + 'bb'.repeat(32) },
  publicKey: '0x' + 'ab'.repeat(20), timestamp: 1, vectorClock: {}, signature: '0x' + 'cc'.repeat(64),
});

describe('pickRoute', () => {
  let realFetch: typeof global.fetch;
  beforeEach(() => { clearRelayKeyCache(); realFetch = global.fetch; });
  afterEach(() => { global.fetch = realFetch; jest.restoreAllMocks(); });

  const serve = (map: Record<string, { did: string; publicKey: string }>) => {
    global.fetch = (async (url: any) => {
      const u = String(url);
      for (const [origin, body] of Object.entries(map)) {
        if (u === `${origin}/api/relay/key`) {
          return { ok: true, json: async () => body } as any;
        }
      }
      return { ok: false } as any;
    }) as any;
  };

  it('selects two distinct verified hops and excludes self', async () => {
    const self = node(); const a = node(); const b = node();
    addCandidate({ origin: 'http://self:1', did: self.did, source: 'bootstrap' });
    addCandidate({ origin: 'http://a:2', did: a.did, source: 'bootstrap' });
    addCandidate({ origin: 'http://b:3', did: b.did, source: 'bootstrap' });
    serve({
      'http://a:2': { did: a.did, publicKey: a.pub },
      'http://b:3': { did: b.did, publicKey: b.pub },
    });
    const route = await pickRoute(self.did);
    expect(route).not.toBeNull();
    expect(route!.length).toBe(2);
    const dids = route!.map((h) => h.did).sort();
    expect(dids).toEqual([a.did, b.did].sort());
    expect(dids).not.toContain(self.did);
  });

  it('never mixes LAN and onion addresses, so one device cannot be both hops (ADR 085)', async () => {
    // Device C answers as its device key on the LAN and as its network key
    // over Tor; B is reachable over Tor only (lab, 2026-12-19).
    const cLan = node(); const cTor = node(); const bTor = node();
    const onionC = `http://${'c'.repeat(56)}.onion`;
    const onionB = `http://${'b'.repeat(56)}.onion`;
    addCandidate({ origin: 'http://10.0.2.17:43183', did: '', source: 'lan' });
    addCandidate({ origin: onionC, did: '', source: 'configured' });
    addCandidate({ origin: onionB, did: '', source: 'configured' });
    serve({
      'http://10.0.2.17:43183': { did: cLan.did, publicKey: cLan.pub },
      [onionC]: { did: cTor.did, publicKey: cTor.pub },
      [onionB]: { did: bTor.did, publicKey: bTor.pub },
    });
    for (let i = 0; i < 10; i++) {
      clearRelayKeyCache();
      const route = await pickRoute('did:ethr:0x' + '0'.repeat(40));
      expect(route!.map((h) => h.origin).sort()).toEqual([onionB, onionC].sort());
    }
  });

  it('excludes this node’s own onion address (its network key)', async () => {
    const { networkSigner } = await import('../network/network-key');
    const own = networkSigner();
    const a = node();
    const onionSelf = `http://${'s'.repeat(56)}.onion`.replace(/s/g, 'q');
    const onionA = `http://${'a'.repeat(56)}.onion`;
    addCandidate({ origin: onionSelf, did: '', source: 'exchange' });
    addCandidate({ origin: onionA, did: '', source: 'configured' });
    const { relayPubKey: pubOf } = await import('../../../lib/core/relay/onion');
    serve({
      [onionSelf]: { did: own.did, publicKey: pubOf(own.privateKey.replace(/^0x/, '')) },
      [onionA]: { did: a.did, publicKey: a.pub },
    });
    const route = await pickRoute('did:ethr:0x' + '0'.repeat(40));
    expect(route === null || !route.some((h) => h.did === own.did)).toBe(true);
  });

  it('accepts a locked hop that answers with its bound duty did (ADR 076)', async () => {
    // A locked node serves its DUTY did from /api/relay/key while the
    // candidate learned its DEVICE did — the duty-key record binds them.
    const devA = node(); const dutyA = node(); const b = node();
    addCandidate({ origin: 'http://a:2', did: devA.did, source: 'bootstrap' });
    addCandidate({ origin: 'http://b:3', did: b.did, source: 'bootstrap' });
    serve({
      'http://a:2': { did: dutyA.did, publicKey: dutyA.pub },
      'http://b:3': { did: b.did, publicKey: b.pub },
    });
    // Without the binding resolver the mismatch drops the hop → no route.
    expect(await pickRoute('did:ethr:0x' + '0'.repeat(40))).toBeNull();
    const boundDids = async (deviceDid: string) =>
      deviceDid === devA.did ? [devA.did, dutyA.did] : [deviceDid];
    const route = await pickRoute('did:ethr:0x' + '0'.repeat(40), 2, undefined, boundDids);
    expect(route).not.toBeNull();
    expect(route!.map((h) => h.did).sort()).toEqual([dutyA.did, b.did].sort());
    // An UNBOUND duty did is still refused — no record links them.
    clearRelayKeyCache();
    const impostor = node();
    serve({
      'http://a:2': { did: impostor.did, publicKey: impostor.pub },
      'http://b:3': { did: b.did, publicKey: b.pub },
    });
    expect(await pickRoute('did:ethr:0x' + '0'.repeat(40), 2, undefined, boundDids)).toBeNull();
  });

  it('returns null with fewer than two eligible hops', async () => {
    const a = node();
    addCandidate({ origin: 'http://only:9', did: a.did, source: 'bootstrap' });
    serve({ 'http://only:9': { did: a.did, publicKey: a.pub } });
    expect(await pickRoute('did:ethr:0x' + '0'.repeat(40))).toBeNull();
  });

  it('excludes a stale candidate (lastSeen beyond DEMOS_RELAY_FRESH_MS)', async () => {
    const a = node(); const b = node();
    addCandidate({ origin: 'http://a:2', did: a.did, source: 'bootstrap' });
    addCandidate({ origin: 'http://b:3', did: b.did, source: 'bootstrap' });
    serve({
      'http://a:2': { did: a.did, publicKey: a.pub },
      'http://b:3': { did: b.did, publicKey: b.pub },
    });
    // Negative freshness window → every candidate is stale.
    const saved = process.env.DEMOS_RELAY_FRESH_MS;
    process.env.DEMOS_RELAY_FRESH_MS = '-1';
    try {
      expect(await pickRoute('did:ethr:0x' + '0'.repeat(40))).toBeNull();
    } finally {
      if (saved === undefined) delete process.env.DEMOS_RELAY_FRESH_MS;
      else process.env.DEMOS_RELAY_FRESH_MS = saved;
    }
    // And with the default window they are eligible again.
    expect(await pickRoute('did:ethr:0x' + '0'.repeat(40))).not.toBeNull();
  });

  it('includes relayOnly hops only while their announce is fresh (<=120 s)', async () => {
    const phone = node(); const a = node(); const b = node();
    addCandidate({ origin: 'http://a:2', did: a.did, source: 'lan' });
    addCandidate({ origin: 'http://b:3', did: b.did, source: 'lan' });
    addCandidate({ origin: 'http://phone:43183', did: phone.did, source: 'lan', relayOnly: true });
    serve({
      'http://a:2': { did: a.did, publicKey: a.pub },
      'http://b:3': { did: b.did, publicKey: b.pub },
      'http://phone:43183': { did: phone.did, publicKey: phone.pub },
    });
    // Fresh announce → the phone may be picked as a hop.
    for (let i = 0; i < 8; i++) {
      const route = await pickRoute('did:ethr:0x' + '0'.repeat(40), 3);
      expect(route!.map((h) => h.did).sort()).toEqual([a.did, b.did, phone.did].sort());
    }
    // Age the phone's lastSeen past 120 s → ineligible even though the
    // normal 15 min freshness window still holds for the others.
    const peers = (globalThis as any).__demosDiscovery.peers as any[];
    const p = peers.find((x) => x.origin === 'http://phone:43183');
    p.lastSeen = Date.now() - 121_000;
    const route = await pickRoute('did:ethr:0x' + '0'.repeat(40));
    expect(route).not.toBeNull();
    expect(route!.map((h) => h.did).sort()).toEqual([a.did, b.did].sort());
    // A stale relayOnly hop never fills a missing leg.
    p.lastSeen = Date.now() - 121_000;
    peers.splice(peers.indexOf(peers.find((x) => x.origin === 'http://b:3')), 1);
    expect(await pickRoute('did:ethr:0x' + '0'.repeat(40))).toBeNull();
  });

  it('never makes a relayOnly hop the final hop', async () => {
    const d = node(); const p = node();
    addCandidate({ origin: 'http://d:2', did: d.did, source: 'lan' });
    addCandidate({ origin: 'http://p:43183', did: p.did, source: 'lan', relayOnly: true });
    serve({
      'http://d:2': { did: d.did, publicKey: d.pub },
      'http://p:43183': { did: p.did, publicKey: p.pub },
    });
    for (let i = 0; i < 200; i++) {
      const route = await pickRoute('did:ethr:0x' + '0'.repeat(40));
      expect(route!.map((h) => h.did)).toEqual([p.did, d.did]);
    }
  });

  it('returns null when every eligible hop is relayOnly', async () => {
    const p1 = node(); const p2 = node();
    addCandidate({ origin: 'http://p1:43183', did: p1.did, source: 'lan', relayOnly: true });
    addCandidate({ origin: 'http://p2:43183', did: p2.did, source: 'lan', relayOnly: true });
    serve({
      'http://p1:43183': { did: p1.did, publicKey: p1.pub },
      'http://p2:43183': { did: p2.did, publicKey: p2.pub },
    });
    expect(await pickRoute('did:ethr:0x' + '0'.repeat(40))).toBeNull();
  });

  it('picks the final hop uniformly among non-relayOnly; phones only earlier', async () => {
    const d1 = node(); const d2 = node(); const p = node();
    addCandidate({ origin: 'http://d1:2', did: d1.did, source: 'lan' });
    addCandidate({ origin: 'http://d2:3', did: d2.did, source: 'lan' });
    addCandidate({ origin: 'http://p3:43183', did: p.did, source: 'lan', relayOnly: true });
    serve({
      'http://d1:2': { did: d1.did, publicKey: d1.pub },
      'http://d2:3': { did: d2.did, publicKey: d2.pub },
      'http://p3:43183': { did: p.did, publicKey: p.pub },
    });
    const firsts = new Set<string>();
    const finals = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const route = await pickRoute('did:ethr:0x' + '0'.repeat(40));
      expect(route).not.toBeNull();
      expect(route![1].did).not.toBe(p.did);
      firsts.add(route![0].did);
      finals.add(route![1].did);
    }
    expect(firsts.has(p.did)).toBe(true);
    expect(finals.has(d1.did)).toBe(true);
    expect(finals.has(d2.did)).toBe(true);
  });

  it('never routes through another device of the sender account', async () => {
    const own = node(); const a = node(); const b = node();
    addCandidate({ origin: 'http://own:1', did: own.did, source: 'lan' });
    addCandidate({ origin: 'http://a:2', did: a.did, source: 'lan' });
    addCandidate({ origin: 'http://b:3', did: b.did, source: 'lan' });
    serve({
      'http://own:1': { did: own.did, publicKey: own.pub },
      'http://a:2': { did: a.did, publicKey: a.pub },
      'http://b:3': { did: b.did, publicKey: b.pub },
    });
    const selfDid = 'did:ethr:0x' + 'f'.repeat(40);
    // own + a + b → the own device is never a hop.
    const route = await pickRoute(selfDid, 2, [own.did, 'did:ethr:0x' + 'e'.repeat(40)]);
    expect(route!.map((h) => h.did).sort()).toEqual([a.did, b.did].sort());
    // own + a alone → strict-wait: null rather than the own device.
    const peers = (globalThis as any).__demosDiscovery.peers as any[];
    peers.splice(peers.indexOf(peers.find((x) => x.origin === 'http://b:3')), 1);
    expect(await pickRoute(selfDid, 2, [own.did])).toBeNull();
  });

  it('rejects a key whose address does not match the advertised did', async () => {
    const a = node(); const b = node(); const evil = node();
    addCandidate({ origin: 'http://a:2', did: a.did, source: 'bootstrap' });
    addCandidate({ origin: 'http://b:3', did: b.did, source: 'bootstrap' });
    serve({
      // a advertises a pubkey whose address is not its did's address.
      'http://a:2': { did: a.did, publicKey: evil.pub },
      'http://b:3': { did: b.did, publicKey: b.pub },
    });
    expect(await pickRoute('did:ethr:0x' + '0'.repeat(40))).toBeNull();
  });
});

describe('relay pool', () => {
  beforeEach(() => {
    process.env.DEMOS_RELAY_MIN_DELAY_MS = '0';
    process.env.DEMOS_RELAY_MAX_DELAY_MS = '0';
  });
  afterEach(() => {
    delete process.env.DEMOS_RELAY_MIN_DELAY_MS;
    delete process.env.DEMOS_RELAY_MAX_DELAY_MS;
    jest.restoreAllMocks();
  });

  const hopOf = (n: ReturnType<typeof node>, origin: string) =>
    ({ did: n.did, publicKey: n.pub, origin });

  it('rejects replayed ciphertext', () => {
    const a = node();
    const msg = buildOnion(record(1), [hopOf(a, 'http://x')], Date.now());
    expect(markSeen(msg)).toBe(true);
    expect(markSeen(msg)).toBe(false);
  });

  it('bounds the replay guard, forgetting the oldest entry first', () => {
    const msg = (ct: string) => ({ ct }) as any;
    for (let i = 0; i <= SEEN_CAP; i++) markSeen(msg(`cap-${i}`), 1);
    expect(markSeen(msg(`cap-${SEEN_CAP}`), 1)).toBe(false);
    expect(markSeen(msg('cap-0'), 1)).toBe(true);
  });

  it('forwards a peeled next-layer to next.origin', async () => {
    const a = node(); const b = node();
    const outer = buildOnion(record(2), [
      hopOf(a, 'http://a'), hopOf(b, 'http://b'),
    ], Date.now());
    const peeled = peelOnion(outer, a.priv);
    if (!('next' in peeled)) throw new Error('expected next');
    expect(enqueue(peeled)).toBe(true);
    const posts: string[] = [];
    const realFetch = global.fetch;
    global.fetch = (async (url: any) => {
      const u = String(url);
      // The forwarding check verifies the next hop's relay key first.
      if (u === 'http://b/api/relay/key') {
        return { ok: true, json: async () => ({ did: b.did, publicKey: b.pub }) } as any;
      }
      posts.push(u);
      return { ok: true } as any;
    }) as any;
    const signForTarget = jest.fn(async (_target: string) => ({}));
    try {
      await flushRelayPool(signForTarget, async () => 'stored');
    } finally { global.fetch = realFetch; }
    expect(signForTarget).toHaveBeenCalledWith('http://b/api/relay/onion');
    expect(posts).toEqual(['http://b/api/relay/onion']);
    expect(relayCounters().forwarded).toBeGreaterThanOrEqual(1);
  });

  it('drops a next-layer whose origin key does not verify to next.did', async () => {
    const a = node(); const b = node(); const evil = node();
    const outer = buildOnion(record(6), [
      hopOf(a, 'http://a'), hopOf(b, 'http://evil'),
    ], Date.now());
    const peeled = peelOnion(outer, a.priv);
    if (!('next' in peeled)) throw new Error('expected next');
    expect(enqueue(peeled)).toBe(true);
    const posts: string[] = [];
    const realFetch = global.fetch;
    global.fetch = (async (url: any) => {
      const u = String(url);
      // 'evil' serves a key whose did is NOT peeled.next.did.
      if (u === 'http://evil/api/relay/key') {
        return { ok: true, json: async () => ({ did: evil.did, publicKey: evil.pub }) } as any;
      }
      posts.push(u);
      return { ok: true } as any;
    }) as any;
    try {
      await flushRelayPool(async () => ({}), async () => 'stored');
    } finally { global.fetch = realFetch; }
    // Forwarded nowhere; dropped instead of relaying to a liar.
    expect(posts.filter((u) => u.includes('/api/relay/onion'))).toHaveLength(0);
    expect(relayCounters().dropped).toBeGreaterThanOrEqual(1);
  });

  it('drops a next-layer with a non-http origin', async () => {
    const a = node();
    const msg = buildOnion(record(7), [hopOf(a, 'http://a')], Date.now());
    const peeled = { next: { origin: 'file:///etc/passwd', did: a.did }, inner: msg };
    expect(enqueue(peeled as any)).toBe(true);
    const posts: string[] = [];
    const realFetch = global.fetch;
    global.fetch = (async (url: any) => { posts.push(String(url)); return { ok: true } as any; }) as any;
    try {
      await flushRelayPool(async () => ({}), async () => 'stored');
    } finally { global.fetch = realFetch; }
    expect(posts).toHaveLength(0);
  });

  it('delivers anon records through ingest and drops non-anon', async () => {
    const good = record(3);
    const bad = { ...record(4), data: { type: 'post', id: 'x' } };
    const before = poolSize(); // other suites share this worker's pool file
    expect(enqueue({ record: good })).toBe(true);
    expect(enqueue({ record: bad })).toBe(true);
    const ingested: any[] = [];
    await flushRelayPool(async () => ({}), async (o) => { ingested.push(o); return 'stored'; });
    expect(ingested.map((o) => o.cid)).toEqual([good.cid]);
    const c = relayCounters();
    expect(c.delivered).toBeGreaterThanOrEqual(1);
    expect(c.dropped).toBeGreaterThanOrEqual(1);
    expect(poolSize()).toBe(before);
  });

  it('drops a forward entry on a non-retryable answer from the next hop', async () => {
    clearRelayKeyCache();
    const a = node(); const b = node();
    const outer = buildOnion(record(8), [
      hopOf(a, 'http://a'), hopOf(b, 'http://b'),
    ], Date.now());
    const peeled = peelOnion(outer, a.priv);
    if (!('next' in peeled)) throw new Error('expected next');
    expect(enqueue(peeled)).toBe(true);
    const before = poolSize();
    const posts: string[] = [];
    const realFetch = global.fetch;
    global.fetch = (async (url: any) => {
      const u = String(url);
      if (u === 'http://b/api/relay/key') {
        return { ok: true, json: async () => ({ did: b.did, publicKey: b.pub }) } as any;
      }
      posts.push(u);
      return { ok: false, status: 400 } as any;
    }) as any;
    try {
      await flushRelayPool(async () => ({}), async () => 'stored');
    } finally { global.fetch = realFetch; }
    // One attempt, one permanent drop — no retry storm on a dead layer.
    expect(posts).toEqual(['http://b/api/relay/onion']);
    expect(poolSize()).toBe(before - 1);
  });

  it('keeps a forward entry on a retryable answer from the next hop', async () => {
    clearRelayKeyCache();
    const a = node(); const b = node();
    const outer = buildOnion(record(9), [
      hopOf(a, 'http://a'), hopOf(b, 'http://b'),
    ], Date.now());
    const peeled = peelOnion(outer, a.priv);
    if (!('next' in peeled)) throw new Error('expected next');
    expect(enqueue(peeled)).toBe(true);
    const before = poolSize();
    const realFetch = global.fetch;
    global.fetch = (async (url: any) => {
      const u = String(url);
      if (u === 'http://b/api/relay/key') {
        return { ok: true, json: async () => ({ did: b.did, publicKey: b.pub }) } as any;
      }
      return { ok: false, status: 500 } as any;
    }) as any;
    try {
      await flushRelayPool(async () => ({}), async () => 'stored');
    } finally { global.fetch = realFetch; }
    expect(poolSize()).toBe(before); // still queued for the retry
    // Retire it so later flushes stay cheap.
    const items = (globalThis as any).__demosRelayPool.items as any[];
    items.splice(items.findIndex((i) => i.inner), 1);
  });

  it('expires a queued item after 7 days without touching the network', async () => {
    const before = poolSize();
    expect(enqueue({ record: record(10) },
      Date.now() - 8 * 24 * 3600_000)).toBe(true);
    const ingest = jest.fn(async () => 'stored');
    const realFetch = global.fetch;
    const fetches: string[] = [];
    global.fetch = (async (url: any) => { fetches.push(String(url)); return { ok: true } as any; }) as any;
    try {
      await flushRelayPool(async () => ({}), ingest);
    } finally { global.fetch = realFetch; }
    expect(ingest).not.toHaveBeenCalled();
    expect(fetches).toHaveLength(0);
    expect(poolSize()).toBe(before);
    expect(relayCounters().dropped).toBeGreaterThanOrEqual(1);
  });

  it('persists the sent counter to relay-pool.json', async () => {
    const { countSent } = await import('./pool');
    countSent();
    const f = JSON.parse(require('fs').readFileSync(
      `${process.env.DEMOS_DATA_DIR}/relay-pool.json`, 'utf8'));
    expect(f.counters.sent).toBeGreaterThanOrEqual(1);
    expect(relayCounters().sent).toBeGreaterThanOrEqual(1);
  });

  it('drops engine-invalid deliveries rather than storing', async () => {
    expect(enqueue({ record: record(5) })).toBe(true);
    await flushRelayPool(async () => ({}), async () => 'unauthorized');
    expect(relayCounters().dropped).toBeGreaterThanOrEqual(1);
  });
});
