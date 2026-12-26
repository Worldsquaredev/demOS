/** ADR 039/012: phone-as-relay handler, LAN discovery, inbound cap. */
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { PEER_AUTH_MESSAGE } from '../vendor/core/records/peer-auth';
import { buildOnion, relayPubKey } from '../vendor/core/relay/onion';
import { signAnnouncement } from '../vendor/core/records/lan-announce';
import { handleRelayRequest, markSeen, flushRelayPool, poolSize, _pushPoolItemForTests, _poolReset, _poolUnloadForTests, _rateReset, _rateForTests, _rateMapSize, setPoolDelayForTests, SEEN_CAP }
  from '../node/relay-server';
import { handleLanDatagram, startLan, stopLan, _lanReset, _announceOnceForTests } from '../node/lan';
import { mergePeerCandidates } from '../vendor/core/records/peers';

jest.mock('expo-modules-core', () => {
  const native = {
    startLan: jest.fn(async () => true),
    stopLan: jest.fn(async () => {}),
    lanRunning: jest.fn(async () => true),
    sendLanBroadcast: jest.fn(async (_t: string) => {}),
    sendLanUnicast: jest.fn(async (_h: string, _t: string) => {}),
  };
  return {
    requireOptionalNativeModule: () => native,
    EventEmitter: class { addListener() { return { remove() {} }; } },
  };
});
// The same object lan.ts captured at module load — assert against it.
const mockLanNative = (require('expo-modules-core') as any).requireOptionalNativeModule('x');
jest.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map<string, string>();
  return { __esModule: true, default: {
    getItem: async (k: string) => store.get(k) ?? null,
    setItem: async (k: string, v: string) => { store.set(k, v); },
    removeItem: async (k: string) => { store.delete(k); },
    getAllKeys: async () => [...store.keys()],
    multiRemove: async (ks: string[]) => { for (const k of ks) store.delete(k); },
  } };
});
jest.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {} }));
jest.mock('expo-local-authentication', () => ({ hasHardwareAsync: async () => false, isEnrolledAsync: async () => false }));
jest.mock('../node/voting-duty', () => ({ startVotingDuty: () => null }));

const phonePriv = generatePrivateKey();
const phoneDid = `did:ethr:${privateKeyToAccount(phonePriv).address.toLowerCase()}`;
const peerPriv = generatePrivateKey();
const peerDid = `did:ethr:${privateKeyToAccount(peerPriv).address.toLowerCase()}`;

const identity = () => ({ privateKey: phonePriv.slice(2), did: phoneDid });
const authHeaders = async () => ({});
const ingest = jest.fn(async () => 'stored');
const deps = { identity, authHeaders, ingest };

async function sign(body: string, host = 'h:1') {
  const ts = Date.now();
  const sig = await privateKeyToAccount(peerPriv)
    .signMessage({ message: PEER_AUTH_MESSAGE(peerDid, ts, `http://${host}/api/relay/onion`) });
  return { did: peerDid, ts: String(ts), sig };
}
const record = { cid: 'c1', data: { type: 'gpoll-answer' }, timestamp: 1 } as any;

beforeEach(() => { _poolReset(); _rateReset(); _lanReset(); ingest.mockClear(); });

describe('relay handler', () => {
  it('serves /api/relay/key with the device key', async () => {
    const r = await handleRelayRequest(
      { id: 'x', method: 'GET', path: '/api/relay/key', host: null,
        did: null, ts: null, sig: null, body: '', remoteAddress: '1.2.3.4' }, deps);
    expect(r.status).toBe(200);
    expect((r.body as any).did).toBe(phoneDid);
    expect((r.body as any).publicKey).toBe(relayPubKey(phonePriv.slice(2)));
  });

  it('401 on bad/missing peer auth', async () => {
    const base = { id: 'x', method: 'POST', path: '/api/relay/onion', host: 'h:1',
      body: '{}', remoteAddress: 'a' };
    expect((await handleRelayRequest({ ...base, did: null, ts: null, sig: null }, deps)).status).toBe(401);
    const s = await sign('{}', 'other-host:9'); // signed for a different Host
    expect((await handleRelayRequest({ ...base, ...s }, deps)).status).toBe(401);
  });

  it('409 replay and 400 bad layer', async () => {
    const msg = buildOnion(record, [{ did: phoneDid, publicKey: relayPubKey(phonePriv.slice(2)), origin: 'x' }]);
    const body = JSON.stringify(msg);
    const s = await sign(body);
    const ev = { id: 'x', method: 'POST', path: '/api/relay/onion', host: 'h:1',
      ...s, body, remoteAddress: 'a' };
    expect((await handleRelayRequest(ev, deps)).status).toBe(200);
    expect((await handleRelayRequest({ ...ev, id: 'y' }, deps)).status).toBe(409);
    const badBody = JSON.stringify({ v: 1, eph: msg.eph, nonce: '00', ct: 'AA==' });
    const s2 = await sign(badBody);
    const r = await handleRelayRequest(
      { ...ev, id: 'z', ...s2, body: badBody }, deps);
    expect([400, 409]).toContain(r.status); // bad layer (or deduped ct)
  });

  it('413 oversize body', async () => {
    const body = 'x'.repeat(64 * 1024 + 1);
    const s = await sign(body);
    expect((await handleRelayRequest(
      { id: 'x', method: 'POST', path: '/api/relay/onion', host: 'h:1',
        ...s, body, remoteAddress: 'a' }, deps)).status).toBe(413);
  });

  it('429 after 120 per-DID', async () => {
    const msg = JSON.stringify({ v: 1, eph: 'x', nonce: 'x', ct: 'AA==' });
    for (let i = 0; i < 120; i++) {
      const s = await sign(msg);
      await handleRelayRequest(
        { id: `r${i}`, method: 'POST', path: '/api/relay/onion', host: 'h:1',
          ...s, body: msg, remoteAddress: 'a' }, deps);
    }
    const s = await sign(msg);
    expect((await handleRelayRequest(
      { id: 'r121', method: 'POST', path: '/api/relay/onion', host: 'h:1',
        ...s, body: msg, remoteAddress: 'a' }, deps)).status).toBe(429);
  });

  it('per-DID map caps at 4096 keys, evicting the oldest-touched', () => {
    for (let i = 0; i < 120; i++) _rateForTests('did:old');
    expect(_rateForTests('did:old')).toBe(true);
    for (let i = 0; i < 4095; i++) _rateForTests(`did:${i}`);
    expect(_rateMapSize()).toBe(4096);
    _rateForTests('did:new'); // 4097th key evicts did:old — it loses its history
    expect(_rateMapSize()).toBe(4096);
    expect(_rateForTests('did:old')).toBe(false);
  });

  it('peer-auth signed exactly as postOnion/peerAuthHeaders form it verifies', async () => {
    // A sender signs `http://<origin>/api/relay/onion` where origin is
    // the http://host it POSTs to — the handler reconstructs the same.
    const body = JSON.stringify({ v: 1, eph: 'x', nonce: 'x', ct: 'AA==' });
    const s = await sign(body, '192.168.0.15:43183');
    const r = await handleRelayRequest(
      { id: 'x', method: 'POST', path: '/api/relay/onion', host: '192.168.0.15:43183',
        ...s, body, remoteAddress: 'a' }, deps);
    expect(r.status).not.toBe(401);
  });

  it('deliver path ingests with {source, inbound:true} after the delay', async () => {
    setPoolDelayForTests(0, 0); // before enqueue — dueAt is stamped then
    const msg = buildOnion(record, [{ did: phoneDid, publicKey: relayPubKey(phonePriv.slice(2)), origin: 'x' }]);
    const body = JSON.stringify(msg);
    const s = await sign(body);
    await handleRelayRequest(
      { id: 'x', method: 'POST', path: '/api/relay/onion', host: 'h:1',
        ...s, body, remoteAddress: 'a' }, deps);
    await flushRelayPool(authHeaders, ingest, Date.now() + 60_000);
    expect(ingest).toHaveBeenCalledWith(record, { source: peerDid, inbound: true });
  });

  it('a newly stored delivery is handed to onDelivered so it propagates (ADR 075)', async () => {
    setPoolDelayForTests(0, 0);
    const msg = buildOnion(record, [{ did: phoneDid, publicKey: relayPubKey(phonePriv.slice(2)), origin: 'x' }]);
    const body = JSON.stringify(msg);
    const s = await sign(body);
    await handleRelayRequest(
      { id: 'x', method: 'POST', path: '/api/relay/onion', host: 'h:1',
        ...s, body, remoteAddress: 'a' }, deps);
    const delivered = jest.fn(async () => {});
    (ingest as jest.Mock).mockResolvedValueOnce('stored');
    await flushRelayPool(authHeaders, ingest, Date.now() + 60_000, delivered);
    expect(delivered).toHaveBeenCalledWith(record);
  });

  it('a rejected delivery is not handed to onDelivered', async () => {
    setPoolDelayForTests(0, 0);
    const record2 = { cid: 'c2', data: { type: 'gpoll-answer' }, timestamp: 1 } as any;
    const msg = buildOnion(record2, [{ did: phoneDid, publicKey: relayPubKey(phonePriv.slice(2)), origin: 'x' }]);
    const body = JSON.stringify(msg);
    const s = await sign(body);
    await handleRelayRequest(
      { id: 'x', method: 'POST', path: '/api/relay/onion', host: 'h:1',
        ...s, body, remoteAddress: 'a' }, deps);
    const delivered = jest.fn(async () => {});
    (ingest as jest.Mock).mockResolvedValueOnce('rejected');
    await flushRelayPool(authHeaders, ingest, Date.now() + 60_000, delivered);
    expect(delivered).not.toHaveBeenCalled();
  });

  it('retries an accepted onion when the next hop key is temporarily unavailable', async () => {
    setPoolDelayForTests(0, 0);
    const exitKey = generatePrivateKey();
    const exit = {
      did: `did:ethr:${privateKeyToAccount(exitKey).address.toLowerCase()}`,
      publicKey: relayPubKey(exitKey),
      origin: 'http://127.0.0.1:43222',
    };
    const msg = buildOnion(record, [
      { did: phoneDid, publicKey: relayPubKey(phonePriv), origin: 'http://127.0.0.1:43223' },
      exit,
    ]);
    const body = JSON.stringify(msg);
    const host = '127.0.0.1:43223';
    const s = await sign(body, host);
    expect((await handleRelayRequest(
      { id: 'retry', method: 'POST', path: '/api/relay/onion', host, ...s, body, remoteAddress: '127.0.0.1' },
      deps)).status).toBe(200);

    let ready = false;
    const fetch = jest.spyOn(global, 'fetch').mockImplementation(async url => ({
      ok: String(url).endsWith('/api/relay/key') ? ready : true,
      json: async () => exit,
    }) as Response);
    try {
      const now = Date.now();
      await flushRelayPool(authHeaders, ingest, now);
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(fetch.mock.calls[0][0]).toBe(`${exit.origin}/api/relay/key`);
      ready = true;
      await flushRelayPool(authHeaders, ingest, now + 20_000);
      expect(fetch.mock.calls.map(([url]) => url)).toEqual([
        `${exit.origin}/api/relay/key`, `${exit.origin}/api/relay/key`, `${exit.origin}/api/relay/onion`,
      ]);
      expect(ingest).not.toHaveBeenCalled();
    } finally {
      fetch.mockRestore();
    }
  });

  it('drops a forward entry on a non-retryable answer from the next hop', async () => {
    const next = { priv: generatePrivateKey() };
    const nextPub = relayPubKey(next.priv.slice(2));
    const nextDid = `did:ethr:${privateKeyToAccount(next.priv as `0x${string}`).address.toLowerCase()}`;
    _pushPoolItemForTests({
      dueAt: Date.now(), queuedAt: Date.now(),
      next: { origin: 'http://next400:9', did: nextDid }, inner: {} as any,
    });
    const realFetch = global.fetch;
    const posts: string[] = [];
    global.fetch = (async (url: any) => {
      const u = String(url);
      if (u === 'http://next400:9/api/relay/key') {
        return { ok: true, json: async () => ({ did: nextDid, publicKey: nextPub }) } as any;
      }
      posts.push(u);
      return { ok: false, status: 400 } as any;
    }) as any;
    try {
      await flushRelayPool(authHeaders, ingest, Date.now() + 60_000);
    } finally { global.fetch = realFetch; }
    expect(posts).toEqual(['http://next400:9/api/relay/onion']);
    expect(poolSize()).toBe(0); // one attempt, one permanent drop
  });

  it('keeps a forward entry on a retryable answer from the next hop', async () => {
    const next = { priv: generatePrivateKey() };
    const nextPub = relayPubKey(next.priv.slice(2));
    const nextDid = `did:ethr:${privateKeyToAccount(next.priv as `0x${string}`).address.toLowerCase()}`;
    _pushPoolItemForTests({
      dueAt: Date.now(), queuedAt: Date.now(),
      next: { origin: 'http://next500:9', did: nextDid }, inner: {} as any,
    });
    const realFetch = global.fetch;
    global.fetch = (async (url: any) => {
      const u = String(url);
      if (u === 'http://next500:9/api/relay/key') {
        return { ok: true, json: async () => ({ did: nextDid, publicKey: nextPub }) } as any;
      }
      return { ok: false, status: 500 } as any;
    }) as any;
    try {
      await flushRelayPool(authHeaders, ingest, Date.now() + 60_000);
    } finally { global.fetch = realFetch; }
    expect(poolSize()).toBe(1); // still queued for the retry
  });

  it('expires a queued item after 7 days without touching the network', async () => {
    _pushPoolItemForTests({
      dueAt: 0, queuedAt: Date.now() - 8 * 24 * 3600_000, record,
    });
    const realFetch = global.fetch;
    const fetches: string[] = [];
    global.fetch = (async (url: any) => { fetches.push(String(url)); return { ok: true } as any; }) as any;
    try {
      await flushRelayPool(authHeaders, ingest, Date.now() + 60_000);
    } finally { global.fetch = realFetch; }
    expect(ingest).not.toHaveBeenCalled();
    expect(fetches).toHaveLength(0);
    expect(poolSize()).toBe(0);
  });

  it('a queued item survives a restart (pool persists in storage)', async () => {
    _pushPoolItemForTests({ dueAt: Date.now() + 60_000, queuedAt: Date.now(), record });
    // persist() is fire-and-forget — let the write land before "restart".
    await new Promise((r) => setImmediate(r));
    _poolUnloadForTests();
    expect(poolSize()).toBe(0); // in-memory state is gone…
    // …but the next flush reloads it from AsyncStorage.
    const realFetch = global.fetch;
    global.fetch = (async () => ({ ok: true }) as any) as any;
    try {
      await flushRelayPool(authHeaders, ingest, Date.now() + 120_000);
    } finally { global.fetch = realFetch; }
    expect(ingest).toHaveBeenCalledWith(record, expect.objectContaining({ inbound: true }));
  });
});

describe('LAN discovery', () => {
  const lanDeps = () => {
    const state: { peers: any[]; adopted: string[] } = { peers: [], adopted: [] };
    return { state, deps: {
      identity,
      mergeCandidates: (c: any) => { state.peers = mergePeerCandidates(state.peers, c); },
      persistCandidates: () => {},
      adoptPeer: jest.fn(async (origins: string[]) => { state.adopted.push(...origins); return origins[0]; }),
      unicastHosts: () => [],
    } };
  };
  it('verified desktop datagram adds candidate and adopts when unset', async () => {
    const { state, deps: d } = lanDeps();
    const a = await signAnnouncement(peerPriv, 43179);
    await handleLanDatagram(JSON.stringify(a), '192.168.0.26', d);
    expect(state.peers[0].origin).toBe('http://192.168.0.26:43179');
    expect(state.peers[0].relayOnly).toBeUndefined();
    expect(d.adoptPeer).toHaveBeenCalledWith(['http://192.168.0.26:43179'], a.did, 'lan');
  });
  it('relayOnly announce is merged but never adopted', async () => {
    const { state, deps: d } = lanDeps();
    const a = await signAnnouncement(peerPriv, 43183, ['relay']);
    await handleLanDatagram(JSON.stringify(a), '192.168.0.15', d);
    expect(state.peers[0].relayOnly).toBe(true);
    expect(d.adoptPeer).not.toHaveBeenCalled();
  });
  it('self and replayed datagrams are ignored', async () => {
    const { state, deps: d } = lanDeps();
    const self = await signAnnouncement(phonePriv, 43183, ['relay']);
    await handleLanDatagram(JSON.stringify(self), '192.168.0.15', d);
    const a = await signAnnouncement(peerPriv, 43180);
    await handleLanDatagram(JSON.stringify(a), '192.168.0.26', d);
    await handleLanDatagram(JSON.stringify(a), '192.168.0.26', d);
    expect(state.peers).toHaveLength(1);
  });
  it('non-object datagrams are ignored', async () => {
    const { state, deps: d } = lanDeps();
    for (const text of ['null', '7', '"x"', '{']) {
      await expect(handleLanDatagram(text, '192.168.0.26', d)).resolves.toBeUndefined();
    }
    expect(state.peers).toHaveLength(0);
  });
  it('each announce tick also unicasts the same datagram to the host list', async () => {
    const unicast: string[] = [];
    mockLanNative.sendLanUnicast.mockImplementation(async (h: string) => { unicast.push(h); });
    const { deps: d } = lanDeps();
    const started = await startLan({ ...d,
      identity: () => ({ privateKey: phonePriv, did: phoneDid }), // 0x-prefixed like signer()
      unicastHosts: () => ['192.168.0.26', '192.168.0.27'] });
    expect(started).toBe(true);
    await _announceOnceForTests();
    // startLan's own announce may coalesce with the explicit call via the
    // in-flight guard — wait for every host's datagram either way.
    for (let i = 0; i < 100 && unicast.length < 2; i++) await new Promise(r => setTimeout(r, 10));
    expect(mockLanNative.sendLanBroadcast).toHaveBeenCalled();
    expect(new Set(unicast)).toEqual(new Set(['192.168.0.26', '192.168.0.27']));
    // Every unicast carries the same signed datagram an announce broadcast.
    const bcastTexts = new Set(mockLanNative.sendLanBroadcast.mock.calls.map((c: any[]) => c[0]));
    for (const [, text] of mockLanNative.sendLanUnicast.mock.calls)
      expect(bcastTexts.has(text)).toBe(true);
    await stopLan();
    mockLanNative.sendLanUnicast.mockClear();
  });
  it.each(['cellular', 'offline'])('resumes LAN announcements on Wi-Fi after %s', async (away) => {
    const { deps: d } = lanDeps();
    let network = away;
    mockLanNative.peerSyncNetwork = () => network;
    mockLanNative.sendLanBroadcast.mockClear();
    mockLanNative.sendLanUnicast.mockClear();
    try {
      expect(await startLan({ ...d,
        identity: () => ({ privateKey: phonePriv, did: phoneDid }),
        unicastHosts: () => ['192.168.0.26'],
      })).toBe(true);
      await _announceOnceForTests();
      expect(mockLanNative.sendLanBroadcast).not.toHaveBeenCalled();
      expect(mockLanNative.sendLanUnicast).not.toHaveBeenCalled();
      network = 'lan';
      await _announceOnceForTests();
      expect(mockLanNative.sendLanBroadcast).toHaveBeenCalledTimes(1);
      expect(mockLanNative.sendLanUnicast).toHaveBeenCalledWith('192.168.0.26', expect.any(String));
    } finally {
      await stopLan();
      delete mockLanNative.peerSyncNetwork;
      mockLanNative.sendLanBroadcast.mockClear();
      mockLanNative.sendLanUnicast.mockClear();
    }
  });
  it('a rejected broadcast still sends every unicast (paths are independent)', async () => {
    // Rejects for every call: startLan's fire-and-forget announce and the
    // explicit tick may coalesce via the in-flight guard — either way all
    // unicast targets must still be sent.
    mockLanNative.sendLanBroadcast.mockRejectedValue(new Error('SecurityException'));
    const unicast: string[] = [];
    mockLanNative.sendLanUnicast.mockImplementation(async (h: string) => { unicast.push(h); });
    const { deps: d } = lanDeps();
    const started = await startLan({ ...d,
      identity: () => ({ privateKey: phonePriv, did: phoneDid }),
      unicastHosts: () => ['192.168.0.26', '192.168.0.27'] });
    expect(started).toBe(true);
    await _announceOnceForTests();
    for (let i = 0; i < 100 && unicast.length < 2; i++) await new Promise(r => setTimeout(r, 10));
    expect(new Set(unicast)).toEqual(new Set(['192.168.0.26', '192.168.0.27']));
    await stopLan();
    mockLanNative.sendLanUnicast.mockClear();
    mockLanNative.sendLanBroadcast.mockReset();
    mockLanNative.sendLanBroadcast.mockResolvedValue(undefined);
  });
  it('unicast host list is peer + fresh non-relay candidates, deduped, capped', async () => {
    const intervalSpy = jest.spyOn(global, 'setInterval').mockReturnValue(0 as any);
    (globalThis as any).fetch = jest.fn(async () => { throw new Error('no-net'); });
    const node = require('../node/node') as typeof import('../node/node');
    await node.setPeerUrl('http://192.168.0.26:3150');
    // Same host as the peer at a different port — deduped to one entry.
    node._addCandidateForTests({ origin: 'http://192.168.0.26:9999', did: peerDid,
      source: 'exchange', lastSeen: Date.now() });
    node._addCandidateForTests({ origin: 'http://192.168.0.27:3151', did: `did:ethr:0x${'e'.repeat(40)}`,
      source: 'lan', lastSeen: Date.now() });
    // relayOnly and >24 h-stale candidates are never unicast targets.
    node._addCandidateForTests({ origin: 'http://192.168.0.28:43183', did: `did:ethr:0x${'f'.repeat(40)}`,
      source: 'lan', lastSeen: Date.now(), relayOnly: true });
    node._addCandidateForTests({ origin: 'http://192.168.0.29:3151', did: `did:ethr:0x${'1'.repeat(40)}`,
      source: 'exchange', lastSeen: Date.now() - 25 * 3600_000 });
    // Cap: 40 extra fresh hosts still yield ≤ 32 targets.
    for (let i = 0; i < 40; i++)
      node._addCandidateForTests({ origin: `http://10.0.0.${i + 1}:1`, did: `did:ethr:0x${String(i + 2).repeat(40).slice(0, 40)}`,
        source: 'exchange', lastSeen: Date.now() });
    const hosts = node._lanUnicastHostsForTests();
    expect(hosts[0]).toBe('192.168.0.26');
    expect(hosts).toContain('192.168.0.27');
    expect(hosts).not.toContain('192.168.0.28');
    expect(hosts).not.toContain('192.168.0.29');
    expect(hosts.length).toBeLessThanOrEqual(32);
    await node.setPeerUrl(null);
    await node.synchronize(); // drain the pull setPeerUrl kicked
    intervalSpy.mockRestore();
  });
});

describe('pickRoute: relayOnly freshness + own-device exclusion', () => {
  const relay = () => require('../node/relay') as typeof import('../node/relay');
  const node = () => require('../node/node') as typeof import('../node/node');
  const priv2 = generatePrivateKey();
  const did2 = `did:ethr:${privateKeyToAccount(priv2).address.toLowerCase()}`;
  const pub2 = relayPubKey(priv2.slice(2));
  const priv3 = generatePrivateKey();
  const did3 = `did:ethr:${privateKeyToAccount(priv3).address.toLowerCase()}`;
  const pub3 = relayPubKey(priv3.slice(2));

  beforeEach(() => {
    relay().clearRelayKeyCache();
    (globalThis as any).fetch = async (url: any) => {
      const u = String(url);
      if (u === 'http://a:2/api/relay/key') return { ok: true, json: async () => ({ did: did2, publicKey: pub2 }) };
      if (u === 'http://b:3/api/relay/key') return { ok: true, json: async () => ({ did: did3, publicKey: pub3 }) };
      return { ok: false };
    };
  });

  it('fresh relayOnly hop is eligible; own-device did is never picked', async () => {
    node()._addCandidateForTests({ origin: 'http://a:2', did: did2, source: 'lan', lastSeen: Date.now() });
    node()._addCandidateForTests({ origin: 'http://b:3', did: did3, source: 'lan', lastSeen: Date.now(), relayOnly: true });
    const route = await relay().pickRoute(phoneDid, 2, [phoneDid]);
    expect(route!.map((h) => h.did).sort()).toEqual([did2, did3].sort());
    // Only the own device + one other → null (strict wait).
    node()._addCandidateForTests({ origin: 'http://b:3', did: did3, source: 'lan', lastSeen: Date.now() - 121_000, relayOnly: true });
    expect(await relay().pickRoute(phoneDid, 2, [did3])).toBeNull();
  });

  const mknode = () => {
    const priv = generatePrivateKey();
    return { did: `did:ethr:${privateKeyToAccount(priv).address.toLowerCase()}`,
      pub: relayPubKey(priv.slice(2)) };
  };
  const serveKeys = (map: Record<string, { did: string; publicKey: string }>) => {
    (globalThis as any).fetch = async (url: any) => {
      const u = String(url);
      for (const [origin, body] of Object.entries(map)) {
        if (u === `${origin}/api/relay/key`) return { ok: true, json: async () => body };
      }
      return { ok: false };
    };
  };
  const self = 'did:ethr:0x' + '0'.repeat(40);

  it('accepts a locked hop answering with its bound duty did (ADR 076)', async () => {
    const devA = mknode(); const dutyA = mknode(); const b = mknode();
    node()._addCandidateForTests({ origin: 'http://da:2', did: devA.did, source: 'lan', lastSeen: Date.now() });
    node()._addCandidateForTests({ origin: 'http://db:3', did: b.did, source: 'lan', lastSeen: Date.now() });
    serveKeys({
      'http://da:2': { did: dutyA.did, publicKey: dutyA.pub },
      'http://db:3': { did: b.did, publicKey: b.pub },
    });
    expect(await relay().pickRoute(self)).toBeNull();
    const boundDids = async (deviceDid: string) =>
      deviceDid === devA.did ? [devA.did, dutyA.did] : [deviceDid];
    const route = await relay().pickRoute(self, 2, undefined, boundDids);
    expect(route!.map((h) => h.did).sort()).toEqual([dutyA.did, b.did].sort());
    relay().clearRelayKeyCache();
    const impostor = mknode();
    serveKeys({
      'http://da:2': { did: impostor.did, publicKey: impostor.pub },
      'http://db:3': { did: b.did, publicKey: b.pub },
    });
    expect(await relay().pickRoute(self, 2, undefined, boundDids)).toBeNull();
  });

  it('never makes a relayOnly hop the final hop', async () => {
    const d = mknode(); const p = mknode();
    node()._addCandidateForTests({ origin: 'http://fd:2', did: d.did, source: 'lan', lastSeen: Date.now() });
    node()._addCandidateForTests({ origin: 'http://fp:43183', did: p.did, source: 'lan', lastSeen: Date.now(), relayOnly: true });
    serveKeys({
      'http://fd:2': { did: d.did, publicKey: d.pub },
      'http://fp:43183': { did: p.did, publicKey: p.pub },
    });
    for (let i = 0; i < 200; i++) {
      const route = await relay().pickRoute(self);
      expect(route!.map((h) => h.did)).toEqual([p.did, d.did]);
    }
  });

  it('returns null when every eligible hop is relayOnly', async () => {
    const p1 = mknode(); const p2 = mknode();
    node()._addCandidateForTests({ origin: 'http://fp2:43183', did: p1.did, source: 'lan', lastSeen: Date.now(), relayOnly: true });
    node()._addCandidateForTests({ origin: 'http://fp3:43183', did: p2.did, source: 'lan', lastSeen: Date.now(), relayOnly: true });
    serveKeys({
      'http://fp2:43183': { did: p1.did, publicKey: p1.pub },
      'http://fp3:43183': { did: p2.did, publicKey: p2.pub },
    });
    expect(await relay().pickRoute(self)).toBeNull();
  });

  it('picks the final hop uniformly among non-relayOnly; phones only earlier', async () => {
    const d1 = mknode(); const d2 = mknode(); const p = mknode();
    node()._addCandidateForTests({ origin: 'http://fd2:4', did: d1.did, source: 'lan', lastSeen: Date.now() });
    node()._addCandidateForTests({ origin: 'http://fd3:5', did: d2.did, source: 'lan', lastSeen: Date.now() });
    node()._addCandidateForTests({ origin: 'http://fp4:43183', did: p.did, source: 'lan', lastSeen: Date.now(), relayOnly: true });
    serveKeys({
      'http://fd2:4': { did: d1.did, publicKey: d1.pub },
      'http://fd3:5': { did: d2.did, publicKey: d2.pub },
      'http://fp4:43183': { did: p.did, publicKey: p.pub },
    });
    const firsts = new Set<string>();
    const finals = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const route = await relay().pickRoute(self);
      expect(route).not.toBeNull();
      expect(route![1].did).not.toBe(p.did);
      firsts.add(route![0].did);
      finals.add(route![1].did);
    }
    expect(firsts.has(p.did)).toBe(true);
    expect(finals.has(d1.did)).toBe(true);
    expect(finals.has(d2.did)).toBe(true);
  });
});

describe('relay resource limits', () => {
  it('bounds the replay guard, forgetting the oldest entry first', () => {
    const msg = (ct: string) => ({ ct }) as any;
    for (let i = 0; i <= SEEN_CAP; i++) markSeen(msg(`cap-${i}`), 1);
    expect(markSeen(msg(`cap-${SEEN_CAP}`), 1)).toBe(false);
    expect(markSeen(msg('cap-0'), 1)).toBe(true);
  });
});
