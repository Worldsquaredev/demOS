/** The service's 15 s `onNodeTick` drives the same work the JS timers
 *  do — pullOnce, voting/gpoll duty, LAN announce, relay pool flush —
 *  exactly once per tick, coalescing with any in-flight timer run. */

jest.mock('expo-modules-core', () => {
  const listeners: Record<string, () => void> = {};
  const native: Record<string, unknown> = {};
  return {
    __listeners: listeners,
    __native: native,
    requireOptionalNativeModule: () => native,
    EventEmitter: class {
      addListener(e: string, f: () => void) {
        listeners[e] = f;
        return { remove() { delete listeners[e]; } };
      }
    },
  };
});
jest.mock('@react-native-async-storage/async-storage', () => {
  const values = new Map<string, string>();
  return { __esModule: true, default: {
    getItem: async (key: string) => values.get(key) ?? null,
    setItem: async (key: string, value: string) => { values.set(key, value); },
    removeItem: async (key: string) => { values.delete(key); },
    getAllKeys: async () => [...values.keys()],
    multiRemove: async (keys: string[]) => { keys.forEach(key => values.delete(key)); },
  } };
});
jest.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {} }));
jest.mock('expo-local-authentication', () => ({ hasHardwareAsync: async () => false, isEnrolledAsync: async () => false }));
jest.mock('../node/voting-duty', () => ({ startVotingDuty: () => null, runVotingDuty: jest.fn(async () => {}) }));
jest.mock('../node/relay-server', () => ({
  flushRelayPoolNow: jest.fn(async () => {}),
  relayRunning: () => false, startRelay: jest.fn(async () => false), stopRelay: jest.fn(async () => {}),
}));
jest.mock('../node/lan', () => ({
  announceNow: jest.fn(), startLan: jest.fn(async () => true), stopLan: jest.fn(async () => {}),
}));

import { GPOLL_RESET_AT } from '../vendor/core/gpolls';
import { createAccount } from '../vendor/core/identity';
import { CryptoUtilsViem } from '../vendor/hybrid/crypto';
import { newBallotKey } from '../vendor/core/voting/anon';
import { newPollSecret, pollPublicKey } from '../vendor/core/voting/ring';
import { AppState } from 'react-native';
import { _setUnlockedForTests } from '../node/account';
import { _storage } from '../node/node';

const runVotingDuty = (require('../node/voting-duty') as any).runVotingDuty as jest.Mock;
const flushRelayPoolNow = (require('../node/relay-server') as any).flushRelayPoolNow as jest.Mock;
const announceNow = (require('../node/lan') as any).announceNow as jest.Mock;
const tickListeners = (require('expo-modules-core') as any).__listeners as Record<string, () => void>;

const originalFetch = global.fetch;
let hanging = false;
let failing: string | null = null;

beforeAll(async () => {
  jest.spyOn(global, 'setInterval').mockReturnValue(0 as any);
  const account = await createAccount({ label: 'Tick fixture', platform: 'android' });
  await _storage.put(account.genesis as any);
  _setUnlockedForTests({ accountId: account.accountId, device: account.device, displayName: 'Tick fixture' });
  global.fetch = jest.fn(async (_input, init) => {
    if (failing && String(_input).startsWith(failing)) throw new Error('unreachable');
    if (hanging) {
      return new Promise((_, reject) => {
        (init?.signal as AbortSignal | undefined)?.addEventListener('abort', () => reject(new Error('timed-out')));
      }) as never;
    }
    return { ok: true, status: 200, json: async () => ({ data: [], nextSeq: 0, headSeq: 0, storeId: 's' }) } as never;
  });
});
afterEach(() => {
  runVotingDuty.mockClear(); flushRelayPoolNow.mockClear(); announceNow.mockClear();
  (global.fetch as jest.Mock).mockClear();
});
afterAll(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

it('each onNodeTick drives pullOnce + duties + announce + flush once', async () => {
  const node = require('../node/node') as typeof import('../node/node');
  await node.setPeerUrl('http://192.0.2.50:3150'); // arms pull + subscribes
  for (let i = 0; i < 100 && !tickListeners.onNodeTick; i++) await new Promise(r => setTimeout(r, 10));
  expect(typeof tickListeners.onNodeTick).toBe('function');
  tickListeners.onNodeTick();
  tickListeners.onNodeTick();
  for (let i = 0; i < 100 && (global.fetch as jest.Mock).mock.calls.length < 2; i++)
    await new Promise(r => setTimeout(r, 10));
  expect(runVotingDuty).toHaveBeenCalledTimes(2);
  expect(flushRelayPoolNow).toHaveBeenCalledTimes(2);
  expect(announceNow).toHaveBeenCalledTimes(2);
  await node.setPeerUrl(null);
});

it('a tick while a pull is in flight does not start a second pull', async () => {
  hanging = true;
  const node = require('../node/node') as typeof import('../node/node');
  const callsTo51 = () => (global.fetch as jest.Mock).mock.calls
    .filter(([u]) => String(u).startsWith('http://192.0.2.51')).length;
  await node.setPeerUrl('http://192.0.2.51:3150');
  // Wait until the kick-off pull actually issues its fetch (it hangs).
  for (let i = 0; i < 100 && callsTo51() < 1; i++) await new Promise(r => setTimeout(r, 10));
  expect(callsTo51()).toBe(1);
  tickListeners.onNodeTick?.();
  tickListeners.onNodeTick?.();
  await new Promise(r => setTimeout(r, 50));
  expect(callsTo51()).toBe(1); // `pulling` deduped the ticks
  hanging = false;
  await node.setPeerUrl(null);
});

it('a fetch hung across a lock boundary is swept by the next tick, releasing pullOnce', async () => {
  jest.useFakeTimers(); // JS timers frozen, as RN suspends them while locked
  try {
    const node = require('../node/node') as typeof import('../node/node');
    const callsTo52 = () => (global.fetch as jest.Mock).mock.calls
      .filter(([u]) => String(u).startsWith('http://192.0.2.52')).length;
    // The previous test left `pulling` wedged on purpose — expire every
    // deadline and let the freed pull finish on healthy fetches.
    jest.setSystemTime(Date.now() + 60_000);
    await node._nodeTickForTests();
    for (let i = 0; i < 500; i++) await Promise.resolve();
    // Now wedge a fresh pull on a fetch that only settles on abort.
    hanging = true;
    await node.setPeerUrl('http://192.0.2.52:3150');
    for (let i = 0; i < 500 && callsTo52() < 1; i++) await Promise.resolve();
    expect(callsTo52()).toBe(1); // stuck mid-pull; suspended timers can't abort it
    // Screen stays off; the wall clock passes the fetch's deadline.
    jest.setSystemTime(Date.now() + 16_000);
    await node._nodeTickForTests();           // the tick sweeps the expired deadline
    hanging = false;                          // remaining fetches resolve normally
    for (let i = 0; i < 500; i++) await Promise.resolve();
    const before = callsTo52();
    await node._nodeTickForTests();           // released `pulling` allows a new pull
    for (let i = 0; i < 500 && callsTo52() <= before; i++) await Promise.resolve();
    expect(callsTo52()).toBeGreaterThan(before); // a later tick issues a new sync fetch
    await node.setPeerUrl(null);
  } finally {
    hanging = false;
    jest.useRealTimers();
  }
});

const drain = async (n = 500) => { for (let i = 0; i < n; i++) await Promise.resolve(); };
const callsTo = (prefix: string) => (global.fetch as jest.Mock).mock.calls
  .filter(([u]) => String(u).startsWith(prefix)).length;

it('a discovered candidate failing 3 pulls backs off while the configured peer keeps being pulled', async () => {
  jest.useFakeTimers();
  try {
    const node = require('../node/node') as typeof import('../node/node');
    // Expire any wedge left by the earlier tests, then drain the freed pull.
    jest.setSystemTime(Date.now() + 120_000);
    await node._nodeTickForTests();
    await drain();
    node._addCandidateForTests({
      origin: 'http://192.0.2.60:43183', did: `did:ethr:0x${'d'.repeat(40)}`,
      source: 'exchange', lastSeen: Date.now(),
    });
    failing = 'http://192.0.2.60';
    await node.setPeerUrl('http://192.0.2.50:3150');
    // Tick until the recorded failures reach 3 — the selection rotation
    // means .60 is not necessarily picked every cycle.
    const AsyncStorage = require('@react-native-async-storage/async-storage').default;
    const failures60 = async () => {
      const stored = JSON.parse(await AsyncStorage.getItem('demos.node.v2.candidates') ?? '[]');
      return stored.find((p: { origin: string }) => p.origin === 'http://192.0.2.60:43183')?.failures ?? 0;
    };
    for (let t = 0; t < 12 && (await failures60()) < 3; t++) {
      jest.setSystemTime(Date.now() + 16_000);
      await node._nodeTickForTests();
      await drain();
    }
    expect(await failures60()).toBeGreaterThanOrEqual(3);
    const deadAt = callsTo('http://192.0.2.60');
    const peerAt = callsTo('http://192.0.2.50');
    for (let t = 0; t < 3; t++) {
      jest.setSystemTime(Date.now() + 16_000);
      await node._nodeTickForTests();
      await drain();
    }
    expect(callsTo('http://192.0.2.60')).toBe(deadAt);            // in backoff — skipped
    expect(callsTo('http://192.0.2.50')).toBeGreaterThan(peerAt); // peer always tried
    // Once the 60 s backoff elapses, the candidate is due again.
    jest.setSystemTime(Date.now() + 61_000);
    await node._nodeTickForTests();
    await drain();
    expect(callsTo('http://192.0.2.60')).toBeGreaterThan(deadAt);
    await node.setPeerUrl(null);
  } finally {
    failing = null;
    jest.useRealTimers();
  }
});

it('prunes candidates older than 7 days on the pull tick and persists the prune', async () => {
  jest.useFakeTimers();
  try {
    const node = require('../node/node') as typeof import('../node/node');
    const AsyncStorage = require('@react-native-async-storage/async-storage').default;
    node._addCandidateForTests({
      origin: 'http://192.0.2.61:43183', did: `did:ethr:0x${'e'.repeat(40)}`,
      source: 'exchange', lastSeen: Date.now() - 8 * 24 * 60 * 60 * 1000,
    });
    jest.setSystemTime(Date.now() + 16_000);
    await node._nodeTickForTests();
    await drain();
    expect(callsTo('http://192.0.2.61')).toBe(0); // pruned — never selected
    const stored = JSON.parse(await AsyncStorage.getItem('demos.node.v2.candidates') ?? '[]');
    expect(stored.some((p: { origin: string }) => p.origin === 'http://192.0.2.61:43183')).toBe(false);
  } finally {
    jest.useRealTimers();
  }
});

it('lanUnicastHosts skips candidates already in backoff (failures >= 3)', () => {
  const node = require('../node/node') as typeof import('../node/node');
  node._addCandidateForTests({
    origin: 'http://192.0.2.62:43183', did: `did:ethr:0x${'b'.repeat(40)}`,
    source: 'exchange', lastSeen: Date.now(), failures: 5, lastAttempt: Date.now(),
  });
  node._addCandidateForTests({
    origin: 'http://192.0.2.63:43183', did: `did:ethr:0x${'c'.repeat(40)}`,
    source: 'exchange', lastSeen: Date.now(),
  });
  const hosts = node._lanUnicastHostsForTests();
  expect(hosts).not.toContain('192.0.2.62');
  expect(hosts).toContain('192.0.2.63');
});

it('a retryable refusal holds the pull cursor until the record stores; drops after 40', async () => {
  const node = require('../node/node') as typeof import('../node/node');
  const AsyncStorage = require('@react-native-async-storage/async-storage').default;
  const prevFetch = global.fetch;
  // A foreign account's profile: valid signature, but its sigchain is
  // not held — ingest returns 'unauthorized' (retryable) until genesis
  // lands.
  const foreign = await createAccount({ label: 'Foreign author', platform: 'android' });
  const gseq = (foreign.genesis.data as { seq?: number }).seq ?? 0;
  const signRec = async (name: string) => {
    const data = { type: 'profile', id: foreign.accountId,
      authorId: foreign.accountId, name, chainSeq: gseq };
    const toSign = { data, publicKey: foreign.device.address,
      timestamp: 1, vectorClock: {}, previousCid: undefined };
    const cid = await CryptoUtilsViem.generateCID(toSign as never);
    const withCid = { ...toSign, cid };
    return { ...withCid,
      signature: await CryptoUtilsViem.signData(withCid as never, foreign.device.privateKey) } as any;
  };
  const origin = 'http://192.0.2.70:3150';
  const cursorOf = async () => (JSON.parse(
    await AsyncStorage.getItem('demos.node.v2.pullCursors') ?? '{}'))[origin]?.seq;
  const rec = await signRec('Foreign');
  let served1 = 0;
  global.fetch = jest.fn(async (input: any) => {
    const u = String(input);
    if (u.startsWith(`${origin}/api/storage/sync`)) {
      const afterSeq = Number(u.match(/afterSeq=(\d+)/)?.[1] ?? '0');
      if (afterSeq < 5) served1++;
      return { ok: true, status: 200, json: async () => afterSeq < 5
        ? { data: [{ ...rec, recvSeq: 5 }], nextSeq: 5, headSeq: 5, storeId: 'fx' }
        : { data: [], nextSeq: 5, headSeq: 5, storeId: 'fx' } } as never;
    }
    if (u.startsWith(`${origin}/api/storage/peers`))
      return { ok: true, status: 200, json: async () => [] } as never;
    return { ok: true, status: 200, json: async () => ({}) } as never;
  }) as never;
  // setPeerUrl fires an unawaited pull — synchronize() may land on a
  // stale in-flight pull, so gate on serves rather than pull counts.
  const pullUntil = async (cond: () => boolean | Promise<boolean>, max = 60) => {
    for (let i = 0; i < max && !(await cond()); i++) await node.synchronize();
  };
  try {
    await node.setPeerUrl(origin);
    await pullUntil(() => served1 > 0);
    expect(await _storage.get(rec.cid)).toBeUndefined(); // 'unauthorized'
    expect(await cursorOf()).toBe(4);                    // floored at recvSeq-1
    await _storage.put(foreign.genesis as any);          // dependency lands
    await pullUntil(async () => !!(await _storage.get(rec.cid)));
    expect(await _storage.get(rec.cid)).toBeTruthy();    // re-served, stored
    expect(await cursorOf()).toBe(5);
  } finally {
    await node.setPeerUrl(null);
  }

  // Second origin: a record that NEVER becomes valid — dropped after 40
  // refusals and the cursor advances past it.
  const foreign2 = await createAccount({ label: 'Foreign author 2', platform: 'android' });
  const gseq2 = (foreign2.genesis.data as { seq?: number }).seq ?? 0;
  const data2 = { type: 'profile', id: foreign2.accountId,
    authorId: foreign2.accountId, name: 'Never', chainSeq: gseq2 };
  const toSign2 = { data: data2, publicKey: foreign2.device.address,
    timestamp: 1, vectorClock: {}, previousCid: undefined };
  const cid2 = await CryptoUtilsViem.generateCID(toSign2 as never);
  const rec2 = { ...toSign2, cid: cid2,
    signature: await CryptoUtilsViem.signData({ ...toSign2, cid: cid2 } as never, foreign2.device.privateKey) } as any;
  const origin2 = 'http://192.0.2.71:3150';
  const cursorOf2 = async () => (JSON.parse(
    await AsyncStorage.getItem('demos.node.v2.pullCursors') ?? '{}'))[origin2]?.seq;
  let served2 = 0;
  global.fetch = jest.fn(async (input: any) => {
    const u = String(input);
    if (u.startsWith(`${origin2}/api/storage/sync`)) {
      const afterSeq = Number(u.match(/afterSeq=(\d+)/)?.[1] ?? '0');
      if (afterSeq < 5) served2++;
      return { ok: true, status: 200, json: async () => afterSeq < 5
        ? { data: [{ ...rec2, recvSeq: 5 }], nextSeq: 5, headSeq: 5, storeId: 'fx' }
        : { data: [], nextSeq: 5, headSeq: 5, storeId: 'fx' } } as never;
    }
    if (u.startsWith(`${origin2}/api/storage/peers`))
      return { ok: true, status: 200, json: async () => [] } as never;
    return { ok: true, status: 200, json: async () => ({}) } as never;
  }) as never;
  try {
    await node.setPeerUrl(origin2);
    // Count refusals, not serves — a pull that faults mid-batch still
    // served the page without reaching the record. Bounded so the old
    // (never-retry) code fails instead of hanging.
    for (let i = 0; i < 55 && (node._pullRetryCountForTests?.(cid2) ?? 0) < 40; i++) {
      await node.synchronize();
    }
    expect(node._pullRetryCountForTests?.(cid2) ?? 0).toBe(40);
    expect(await cursorOf2()).toBe(4);        // still retrying at 40
    await node.synchronize();                  // 41st refusal → drop
    expect(await cursorOf2()).toBe(5);
    expect(await _storage.get(cid2)).toBeUndefined();
  } finally {
    await node.setPeerUrl(null);
    global.fetch = prevFetch;
  }
});

it.each(['cellular', 'offline'] as const)('keeps the remembered PC on %s and syncs on the next tick back', async (away) => {
  const node = require('../node/node') as typeof import('../node/node');
  const AsyncStorage = require('@react-native-async-storage/async-storage').default;
  const { setUseMobileData } = require('../node/api/mutes') as typeof import('../node/api/mutes');
  const native = require('expo-modules-core').__native;
  const savedFetch = global.fetch;
  const origin = `http://10.0.2.${away === 'cellular' ? 2 : 3}:3194`;
  const otherLan = 'http://192.168.20.7:3195';
  const staleLan = 'http://192.168.20.8:3195';
  const internet = 'https://public-peer.example.test';
  let network: 'lan' | typeof away = 'lan';
  let incoming = false;
  const sent: string[] = [];
  const owner = await createAccount({ label: `Desktop fixture ${away}`, platform: 'windows' });
  const body = { data: { type: 'profile', id: owner.accountId, authorId: owner.accountId, name: 'Desktop fixture',
    chainSeq: (owner.genesis.data as { seq?: number }).seq ?? 0 }, publicKey: owner.device.address,
    timestamp: 1, vectorClock: {}, previousCid: undefined };
  const cid = await CryptoUtilsViem.generateCID(body as never);
  const signed = { ...body, cid };
  const profile = { ...signed, signature: await CryptoUtilsViem.signData(signed as never, owner.device.privateKey), recvSeq: 9 };
  await _storage.put(owner.genesis as any);
  native.peerSyncNetwork = () => network;
  native.isOnCellular = () => network === 'cellular';
  global.fetch = jest.fn(async (input, init) => {
    const url = String(input);
    if (network !== 'lan' && (url.startsWith(origin) || url.startsWith(otherLan))) throw new Error('LAN not reachable');
    if (url.startsWith(origin) && init?.method === 'POST') {
      sent.push(...JSON.parse(String(init.body)).objects.map((object: { cid: string }) => object.cid));
    }
    const changed = incoming && url.startsWith(`${origin}/api/storage/sync?`) && !url.includes('afterSeq=9');
    return { ok: true, status: 200, json: async () => ({ data: changed ? [profile] : [],
      nextSeq: changed ? 9 : 4, headSeq: incoming ? 9 : 4, storeId: 'reconnect-fixture' }) } as never;
  });
  const now = Date.now();
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
  try {
    await node.setPeerUrl(origin, 'auto');
    await node.synchronize();
    expect((await node.getStatus()).connectivity).toBe('connected');
    node._addCandidateForTests({ origin: otherLan, did: '', source: 'exchange', lastSeen: now });
    node._addCandidateForTests({ origin: staleLan, did: '', source: 'exchange', lastSeen: now - 25 * 60 * 60_000 });
    node._addCandidateForTests({ origin: internet, did: '', source: 'configured', lastSeen: now });
    network = away;
    const queued = await node.writeTestNote();
    const outboundKey = `demos.node.v2.outbound:${queued.cid}`;
    const cursor = async () => JSON.parse(await AsyncStorage.getItem('demos.node.v2.pullCursors') ?? '{}')[origin]?.seq;
    (global.fetch as jest.Mock).mockClear();
    sent.length = 0;
    for (const seconds of [130, 145, 160, 180]) {
      clock.mockReturnValue(now + seconds * 1000);
      await node.synchronize();
    }
    expect(await node.getStatus()).toMatchObject({ peer: origin, peerSource: 'auto', peerFailures: 0 });
    expect(callsTo(origin)).toBe(0);
    expect(callsTo(otherLan)).toBe(0);
    if (away === 'cellular') expect(callsTo(internet)).toBeGreaterThan(0);
    else expect(callsTo(internet)).toBe(0);
    expect(await cursor()).toBe(4);
    expect(await AsyncStorage.getItem(outboundKey)).toBe('1');
    if (away === 'cellular') {
      await setUseMobileData(false);
      (global.fetch as jest.Mock).mockClear();
      await node.synchronize();
      expect(global.fetch).not.toHaveBeenCalled();
      expect((await node.getStatus()).connectivity).toBe('mobile-data-off');
    }

    network = 'lan';
    incoming = true;
    await node._nodeTickForTests();
    await node.synchronize();
    expect(await node.getStatus()).toMatchObject({ peer: origin, peerSource: 'auto', connectivity: 'connected', peerFailures: 0 });
    expect(await cursor()).toBe(9);
    expect(await _storage.get(cid)).toBeTruthy();
    expect(await AsyncStorage.getItem(outboundKey)).toBeNull();
    await node.synchronize();
    expect(sent.filter((id) => id === queued.cid)).toHaveLength(1);
    expect(callsTo(staleLan)).toBe(0);
  } finally {
    await setUseMobileData(true);
    await node.setPeerUrl(null);
    await node.synchronize();
    clock.mockRestore();
    global.fetch = savedFetch;
    delete native.peerSyncNetwork;
    delete native.isOnCellular;
  }
});

it('ignores an in-flight failure from the old route and coalesces recovery ticks', async () => {
  const node = require('../node/node') as typeof import('../node/node');
  const native = require('expo-modules-core').__native;
  const savedFetch = global.fetch;
  const origin = 'http://10.0.2.4:3194';
  let network: 'lan' | 'cellular' = 'lan';
  let mode: 'ok' | 'fail' | 'hold' = 'ok';
  let rejectPull!: (error: Error) => void;
  let signalPull!: () => void;
  const started = new Promise<void>((resolve) => { signalPull = resolve; });
  let recovered = 0;
  native.peerSyncNetwork = () => network;
  const now = Date.now();
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
  global.fetch = jest.fn(async (input) => {
    if (String(input).startsWith(`${origin}/api/storage/sync?`)) {
      if (mode === 'fail') throw new Error('PC temporarily unavailable');
      if (mode === 'hold') {
        signalPull();
        return new Promise((_, reject) => { rejectPull = reject; });
      }
      recovered++;
    }
    return { ok: true, status: 200, json: async () => ({ data: [], headSeq: 0, storeId: 'fixture' }) } as never;
  }) as typeof fetch;
  try {
    await node.synchronize();
    await node.setPeerUrl(origin, 'auto');
    await node.synchronize();
    clock.mockReturnValue(now + 180_000);
    mode = 'fail';
    await node.synchronize();
    await node.synchronize();
    expect((await node.getStatus()).peerFailures).toBe(2);
    mode = 'hold';
    const interrupted = node.synchronize();
    await started;
    network = 'cellular';
    await node._nodeTickForTests();
    expect((await node.getStatus()).connectivity).toBe('waiting-for-wifi');
    network = 'lan';
    const before = recovered;
    const next = [node.synchronize(), node.synchronize()];
    await Promise.resolve();
    mode = 'ok';
    rejectPull(new Error('old route disconnected'));
    await Promise.all([interrupted, ...next]);
    expect(await node.getStatus()).toMatchObject({ peer: origin, peerFailures: 0, connectivity: 'connected' });
    expect(recovered - before).toBe(1);
  } finally {
    rejectPull?.(new Error('fixture cleanup'));
    await node.setPeerUrl(null);
    await node.synchronize();
    clock.mockRestore();
    global.fetch = savedFetch;
    delete native.peerSyncNetwork;
  }
});

it.each(['auto', 'user'] as const)('recovers a moved PC only when the peer choice is %s', async (source) => {
  const node = require('../node/node') as typeof import('../node/node');
  const native = require('expo-modules-core').__native;
  const origin = `http://192.168.35.${source === 'auto' ? 20 : 30}:3194`;
  const moved = `http://192.168.35.${source === 'auto' ? 21 : 31}:3194`;
  const did = `did:ethr:0x${(source === 'auto' ? '1' : '2').repeat(40)}`;
  const now = Date.now();
  native.peerSyncNetwork = () => 'lan';
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
  try {
    await node.synchronize();
    node._addCandidateForTests({ origin, did, source: 'link', lastSeen: now });
    await node.setPeerUrl(origin, source);
    await node.synchronize();
    expect((await node.getStatus()).connectivity).toBe('connected');
    clock.mockReturnValue(now + 180_000);
    failing = origin;
    node._addCandidateForTests({ origin: moved, did, source: 'lan', lastSeen: Date.now() });
    for (let i = 0; i < 3; i++) await node.synchronize();
    if (source === 'auto') {
      expect(await node.getStatus()).toMatchObject({ peer: moved, peerSource: 'auto', peerFailures: 0 });
      await node.synchronize();
      expect((await node.getStatus()).connectivity).toBe('connected');
    } else {
      expect(await node.getStatus()).toMatchObject({ peer: origin, peerSource: 'user', connectivity: 'unreachable-or-rejected' });
    }
  } finally {
    failing = null;
    await node.setPeerUrl(null);
    await node.synchronize();
    clock.mockRestore();
    delete native.peerSyncNetwork;
  }
});

/* The R9 finding: JS sees AppState 'active' while the activity is
 * backgrounded on the service-tick path — the native lifecycle flag is
 * the authoritative deferral gate. */
it('the native foreground flag gates gpoll-answer deferral over AppState (R9)', async () => {
  const node = require('../node/node') as typeof import('../node/node');
  const AsyncStorage = require('@react-native-async-storage/async-storage').default;
  const native = (require('expo-modules-core') as any)
    .__native as Record<string, unknown>;
  const DEFER_KEY = 'demos.node.v2.gpollDeferred';
  const CURSORS = 'demos.node.v2.pullCursors';
  const cursorOf = async (origin: string) => (JSON.parse(
    await AsyncStorage.getItem(CURSORS) ?? '{}'))[origin]?.seq;
  const queued = async (cid: string) => (await node._gpollDeferredForTests())
    .find((e) => e.obj.cid === cid);
  // A well-formed answer whose ring keys are NOT held: passes the cheap
  // envelope checks, so ingest (if reached) refuses 'unauthorized'
  // (missing-ring-key, retryable) — the R9 refusal.
  const mkAnswer = async (salt: number) => {
    const { privateKey, ballotKey } = newBallotKey();
    const tag = pollPublicKey(newPollSecret());
    const data = { type: 'gpoll-answer',
      id: `gpoll-answer|gpoll-01|${tag}|${ballotKey}`,
      pollId: 'gpoll-01', choice: 0, seq: 1,
      ring: [pollPublicKey(newPollSecret()),
        pollPublicKey(newPollSecret())].sort(),
      tag, ringSig: {}, ballotKey };
    // Stamped after the 0.1.6 global poll restart (ADR 077).
    const toSign = { data, publicKey: ballotKey, timestamp: GPOLL_RESET_AT + salt,
      vectorClock: {}, previousCid: undefined };
    const cid = await CryptoUtilsViem.generateCID(toSign as never);
    const withCid = { ...toSign, cid };
    return { ...withCid,
      signature: await CryptoUtilsViem.signData(withCid as never, privateKey) } as any;
  };
  const serve = (origin: string, obj: any, seq: number) => {
    global.fetch = jest.fn(async (input: any) => {
      const u = String(input);
      if (u.startsWith(`${origin}/api/storage/sync`)) {
        const afterSeq = Number(u.match(/afterSeq=(\d+)/)?.[1] ?? '0');
        return { ok: true, status: 200, json: async () => afterSeq < seq
          ? { data: [{ ...obj, recvSeq: seq }], nextSeq: seq, headSeq: seq, storeId: 'fx' }
          : { data: [], nextSeq: seq, headSeq: seq, storeId: 'fx' } } as never;
      }
      if (u.startsWith(`${origin}/api/storage/peers`))
        return { ok: true, status: 200, json: async () => [] } as never;
      return { ok: true, status: 200, json: async () => ({}) } as never;
    }) as never;
  };
  const pullUntil = async (cond: () => Promise<boolean>, max = 30) => {
    for (let i = 0; i < max && !(await cond()); i++) await node.synchronize();
  };
  const prevFetch = global.fetch;
  try {
    await AsyncStorage.removeItem(DEFER_KEY);
    node._resetGpollDeferredForTests();

    // A) Native 'false' defers even while JS thinks the app is active:
    //    queued with no attempts and NO ingest — the R9 gate now holds.
    native.isForeground = () => false;
    (AppState as any).currentState = 'active';
    const originA = 'http://192.0.2.80:3150';
    const ansA = await mkAnswer(10);
    serve(originA, ansA, 3);
    await node.setPeerUrl(originA);
    await pullUntil(async () => !!(await queued(ansA.cid)));
    expect(await queued(ansA.cid)).toBeTruthy();
    expect((await queued(ansA.cid))!.attempts ?? 0).toBe(0);
    expect(await _storage.get(ansA.cid)).toBeUndefined();
    expect(node._pullRetryCountForTests(ansA.cid)).toBe(0); // never saw ingest
    expect(await cursorOf(originA)).toBe(3);              // cursor advanced

    // B) Native null falls back to AppState: 'background' still defers.
    native.isForeground = () => null;
    (AppState as any).currentState = 'background';
    const originB = 'http://192.0.2.81:3150';
    const ansB = await mkAnswer(20);
    serve(originB, ansB, 4);
    await node.setPeerUrl(originB);
    await pullUntil(async () => !!(await queued(ansB.cid)));
    expect((await queued(ansB.cid))!.attempts ?? 0).toBe(0);

    // C) Native 'true' overrides AppState 'background': the pull loop
    //    ingests, the retryable refusal parks it (attempts>0) instead of
    //    deferring or dropping it.
    native.isForeground = () => true;
    (AppState as any).currentState = 'background';
    const originC = 'http://192.0.2.82:3150';
    const ansC = await mkAnswer(30);
    serve(originC, ansC, 5);
    await node.setPeerUrl(originC);
    await pullUntil(async () => !!(await queued(ansC.cid)));
    expect((await queued(ansC.cid))!.attempts).toBeGreaterThanOrEqual(1);
    expect(await cursorOf(originC)).toBe(5);   // parked — cursor advanced
  } finally {
    delete native.isForeground;
    (AppState as any).currentState = 'active';
    await node.setPeerUrl(null);
    await AsyncStorage.removeItem(DEFER_KEY);
    await AsyncStorage.removeItem(CURSORS);
    node._resetGpollDeferredForTests();
    global.fetch = prevFetch;
  }
});

it.each(['after a pull', 'during a share check'])('recovers Windows 0.1.5 proposal history when joining %s', async (when) => {
  const node = require('../node/node') as typeof import('../node/node');
  const AsyncStorage = require('@react-native-async-storage/async-storage').default;
  const { groupShare, shareIndex, inShare } = require('../vendor/core/records/sealed') as typeof import('../vendor/core/records/sealed');
  const share = require('../vendor/core/records/share') as typeof import('../vendor/core/records/share');
  const { getCommunity, joinCommunity } = require('../node/api/communities') as typeof import('../node/api/communities');
  const { getProposal, listProposals } = require('../node/api/proposals') as typeof import('../node/api/proposals');
  const { listComments } = require('../node/api/comments') as typeof import('../node/api/comments');
  const { listVotes } = require('../node/api/votes') as typeof import('../node/api/votes');
  const prevFetch = global.fetch;
  const race = when === 'during a share check';
  const origin = `http://127.0.0.1:${race ? 3192 : 3190}`;
  // ADR 085: a group's records share one share. Pick a group outside this
  // phone's share, so everything but the spine is skipped until it joins.
  const netIndex = shareIndex((await node.networkSigner()).did);
  let communityId = `f2-comm-${when}`;
  for (let i = 0; groupShare(communityId) === netIndex; i++) communityId = `f2-comm-${when}-${i}`;
  const proposalId = `${communityId}-prop`;
  const cursorOf = async () => (JSON.parse(
    await AsyncStorage.getItem('demos.node.v2.pullCursors') ?? '{}'))[origin]?.seq;

  const me = await createAccount({ label: 'f2 joiner', platform: 'android' });
  await _storage.put(me.genesis as any);
  _setUnlockedForTests({ accountId: me.accountId, device: me.device, displayName: 'f2 joiner' });
  const owner = await createAccount({ label: 'f2 owner', platform: 'windows' });
  const gseq = (owner.genesis.data as { seq?: number }).seq ?? 0;
  const signAs = async (data: Record<string, unknown>) => {
    const toSign = {
      data: { chainSeq: gseq, createdAt: new Date().toISOString(), ...data, authorId: owner.accountId },
      publicKey: owner.device.address, timestamp: Date.now(), vectorClock: {}, previousCid: undefined,
    };
    const cid = await CryptoUtilsViem.generateCID(toSign as never);
    const withCid = { ...toSign, cid };
    return { ...withCid,
      signature: await CryptoUtilsViem.signData(withCid as never, owner.device.privateKey) } as any;
  };
  const community = await signAs({ type: 'community', id: communityId, name: 'Join history lab garden', visibility: 'public', ownerId: owner.accountId });
  const membership = await signAs({ type: 'membership', id: `${communityId}|${owner.accountId}`, communityId, accountId: owner.accountId, status: 'joined' });
  // Records of the group follow the group's share; `matches` picks the
  // record's own cid share (the fallback for a record whose group can't be
  // resolved, like a comment on a skipped proposal).
  const withShareMatch = async (data: Record<string, unknown>, matches: boolean) => {
    for (let i = 0; i < 256; i++) {
      const record = await signAs({ ...data, updatedAt: new Date(1_700_000_000_000 + i).toISOString() });
      if (inShare(record.cid, netIndex) === matches) return record;
    }
    throw new Error('Could not generate a record with the requested share match');
  };
  // Windows 0.1.5 proposals had no status field; its comments resolved
  // community scope through the target instead of carrying communityId.
  const proposal = await withShareMatch({
    type: 'proposal', id: proposalId, title: 'Add a potting bench', communityId, ownerId: owner.accountId,
  }, false);
  const body = 'There is space in the shed.';
  // In share by its own cid: skipped only because its parent was.
  const comment = await withShareMatch({
    type: 'comment', id: `${proposalId}-comment`, body, content: body, targetType: 'proposal', targetId: proposalId,
  }, true);
  const vote = { communityId, ownerId: owner.accountId, createdBy: owner.accountId, isPublic: true };
  const poll = await withShareMatch({ ...vote, type: 'poll', id: `${communityId}-poll`, title: 'Open poll',
    status: 'PUBLISHED', eligibleVoterIds: [owner.accountId], endDate: new Date(Date.now() + 86_400_000).toISOString() }, true);
  const election = await withShareMatch({ ...vote, type: 'election', id: `${communityId}-election`,
    title: 'Draft election', status: 'DRAFT' }, true);
  const records = [owner.genesis, community, membership, proposal, comment, poll, election]
    .map((record, i) => ({ ...record, recvSeq: i + 1 }));

  let releaseCheck!: () => void;
  let checked!: () => void;
  const checkGate = new Promise<void>((resolve) => { releaseCheck = resolve; });
  const preJoinDecision = new Promise<void>((resolve) => { checked = resolve; });
  const shouldHold = share.shouldHold;
  const spy = jest.spyOn(share, 'shouldHold').mockImplementation(async (obj, ...args) => {
    const hold = await shouldHold(obj, ...args);
    if (race && obj.cid === proposal.cid && !hold) {
      checked();
      await checkGate;
    }
    return hold;
  });

  const afterSeqSeen: number[] = [];
  global.fetch = jest.fn(async (input: any) => {
    const u = String(input);
    if (u.startsWith(`${origin}/api/storage/sync?`)) {
      const afterSeq = Number(new URL(u).searchParams.get('afterSeq'));
      afterSeqSeen.push(afterSeq);
      return { ok: true, status: 200, json: async () => ({
        data: records.filter((record) => record.recvSeq > afterSeq),
        nextSeq: records.length, headSeq: records.length, storeId: 'f2',
      }) } as never;
    }
    if (u.startsWith(`${origin}/api/storage/peers`))
      return { ok: true, status: 200, json: async () => [] } as never;
    return { ok: true, status: 200, json: async () => ({}) } as never;
  }) as never;
  try {
    await node.setPeerUrl(origin);
    const firstPull = node.synchronize();
    if (race) {
      await Promise.race([preJoinDecision, firstPull.then(() => {
        throw new Error('Pull finished before reaching the proposal share check');
      })]);
    } else {
      await firstPull;
      // A pass stops after 1.5 s (the next one continues); under a loaded
      // test run the first pass can stop early. Wait for state, not passes.
      for (let i = 0; i < 10 && (await cursorOf()) !== records.length; i++) await node.synchronize();
      expect(await cursorOf()).toBe(records.length);
      await node.synchronize();
      expect(afterSeqSeen.at(-1)).toBe(records.length);
      // Outside this phone's share and not yet a member: nothing held.
      expect(await listVotes(communityId)).toEqual([]);
    }
    expect(await getCommunity(communityId)).toMatchObject({ myRole: null, memberCount: 1 });
    expect(await listProposals(communityId)).toEqual([]);
    await expect(getProposal(proposalId)).rejects.toMatchObject({ code: 'not-found' });
    await expect(listComments(proposalId)).rejects.toMatchObject({ code: 'not-found' });
    expect(await joinCommunity(communityId)).toMatchObject({ myRole: 'member', memberCount: 2 });

    releaseCheck();
    await firstPull;
    afterSeqSeen.length = 0;
    await node.synchronize();
    // A quiet join does a bounded replay: rewind to the earliest
    // pending record (the proposal at recvSeq 4 → afterSeq 3), not 0 —
    // earlier records are already held and skipped cheaply on
    // re-delivery. A join racing an in-flight pull still discards the
    // whole pass and restarts at 0.
    expect(afterSeqSeen[0]).toBe(race ? 0 : 3);
    const decisions = await listVotes(communityId);
    expect(decisions).toHaveLength(2);
    expect(decisions).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'election', status: 'draft' }),
      expect.objectContaining({ kind: 'poll', status: 'open' }),
    ]));
    expect(await listProposals(communityId)).toMatchObject([{ id: proposalId, title: 'Add a potting bench', status: 'published' }]);
    expect(await getProposal(proposalId)).toMatchObject({ id: proposalId });
    expect(await listComments(proposalId)).toMatchObject([{ body }]);
  } finally {
    releaseCheck();
    spy.mockRestore();
    await node.setPeerUrl(null);
    await node.synchronize();
    global.fetch = prevFetch;
  }
});

it('F2 race: a join during an in-flight pull still restarts the cursor', async () => {
  const node = require('../node/node') as typeof import('../node/node');
  const AsyncStorage = require('@react-native-async-storage/async-storage').default;
  const { writeRecord } = require('../node/write') as typeof import('../node/write');
  const prevFetch = global.fetch;
  const origin = 'http://192.0.2.91:3150';
  const cursorOf = async () => (JSON.parse(
    await AsyncStorage.getItem('demos.node.v2.pullCursors') ?? '{}'))[origin]?.seq;

  const me = await createAccount({ label: 'f2 race', platform: 'android' });
  await _storage.put(me.genesis as any);
  _setUnlockedForTests({ accountId: me.accountId, device: me.device, displayName: 'f2 race' });

  // Hold the sync response open until the join lands mid-pass.
  let release: (v?: unknown) => void = () => {};
  const gate = new Promise((r) => { release = r; });
  global.fetch = jest.fn(async (input: any) => {
    const u = String(input);
    if (u.startsWith(`${origin}/api/storage/sync?`)) {
      await gate;
      return { ok: true, status: 200, json: async () => ({
        data: [], nextSeq: 9, headSeq: 9, storeId: 'race',
      }) } as never;
    }
    if (u.startsWith(`${origin}/api/storage/peers`))
      return { ok: true, status: 200, json: async () => [] } as never;
    return { ok: true, status: 200, json: async () => ({}) } as never;
  }) as never;
  try {
    await node.setPeerUrl(origin);
    const pull = node.synchronize();
    await writeRecord({ type: 'community', id: 'race-comm', name: 'r', visibility: 'public' });
    await writeRecord({
      type: 'membership', id: `race-comm|${me.accountId}`, communityId: 'race-comm',
      accountId: me.accountId, status: 'joined',
    });
    release();
    await pull;
    // The pass must not write its advanced cursor back over seq 0 — the
    // next pull re-serves everything skipped before the membership.
    expect(await cursorOf()).toBe(0);
  } finally {
    await node.setPeerUrl(null);
    global.fetch = prevFetch;
  }
});

it('unlock replay rewinds to the earliest dropped record, not 0, and skips held records', async () => {
  const node = require('../node/node') as typeof import('../node/node');
  const AsyncStorage = require('@react-native-async-storage/async-storage').default;
  const prevFetch = global.fetch;
  const origin = 'http://192.0.2.95:3150';
  const cursorOf = async () => (JSON.parse(
    await AsyncStorage.getItem('demos.node.v2.pullCursors') ?? '{}'))[origin]?.seq;

  // A foreign profile: 'unauthorized' (retryable) until its sigchain
  // genesis is held — the record this replay must recover.
  const foreign = await createAccount({ label: 'Foreign replay', platform: 'android' });
  const gseq = (foreign.genesis.data as { seq?: number }).seq ?? 0;
  const toSign = { data: { type: 'profile', id: foreign.accountId,
    authorId: foreign.accountId, name: 'F', chainSeq: gseq },
    publicKey: foreign.device.address, timestamp: 1, vectorClock: {},
    previousCid: undefined };
  const rec = { ...toSign, cid: await CryptoUtilsViem.generateCID(toSign as never),
    signature: await CryptoUtilsViem.signData(
      { ...toSign, cid: await CryptoUtilsViem.generateCID(toSign as never) } as never,
      foreign.device.privateKey) } as any;

  global.fetch = jest.fn(async (input: any) => {
    const u = String(input);
    if (u.startsWith(`${origin}/api/storage/sync`)) {
      const afterSeq = Number(u.match(/afterSeq=(\d+)/)?.[1] ?? '0');
      return { ok: true, status: 200, json: async () => afterSeq < 9
        ? { data: [{ ...rec, recvSeq: 5 }], nextSeq: 9, headSeq: 9, storeId: 'fx' }
        : { data: [], nextSeq: 9, headSeq: 9, storeId: 'fx' } } as never;
    }
    if (u.startsWith(`${origin}/api/storage/peers`))
      return { ok: true, status: 200, json: async () => [] } as never;
    return { ok: true, status: 200, json: async () => ({}) } as never;
  }) as never;

  const pullUntil = async (cond: () => boolean | Promise<boolean>, max = 60) => {
    for (let i = 0; i < max && !(await cond()); i++) await node.synchronize();
  };
  try {
    await node.setPeerUrl(origin);
    await pullUntil(async () => (await cursorOf()) === 4);  // floored at rec-1
    // A held record later on the page survives replay even if re-served
    // corrupted — the fast-path skips it before signature verify.
    const me = await createAccount({ label: 'held replay', platform: 'android' });
    await _storage.put(me.genesis as any);
    node.resetPullState();
    expect(await cursorOf()).toBe(4);
    await _storage.put(foreign.genesis as any);            // dependency lands
    global.fetch = jest.fn(async (input: any) => {
      const u = String(input);
      if (u.startsWith(`${origin}/api/storage/sync`)) {
        const afterSeq = Number(u.match(/afterSeq=(\d+)/)?.[1] ?? '0');
        return { ok: true, status: 200, json: async () => afterSeq < 9
          ? { data: [{ ...rec, recvSeq: 5 },
              { ...me.genesis, recvSeq: 9, signature: '0x00' }],
            nextSeq: 9, headSeq: 9, storeId: 'fx' }
          : { data: [], nextSeq: 9, headSeq: 9, storeId: 'fx' } } as never;
      }
      if (u.startsWith(`${origin}/api/storage/peers`))
        return { ok: true, status: 200, json: async () => [] } as never;
      return { ok: true, status: 200, json: async () => ({}) } as never;
    }) as never;
    await pullUntil(async () => !!(await _storage.get(rec.cid)));
    expect((await _storage.get(me.genesis.cid))!.signature).not.toBe('0x00');
    expect(await _storage.get(rec.cid)).toBeTruthy();
    expect(await cursorOf()).toBe(9);
  } finally {
    await node.setPeerUrl(null);
    await node.synchronize();
    global.fetch = prevFetch;
  }
}, 60_000);

it('records that keep failing do not starve fresh records behind them in the pull window', async () => {
  // Lab 5d13: a phone sat for minutes with zero progress — every pass spent
  // its 8-record budget re-validating the same refused records (each holds
  // the cursor for up to 40 passes) and never reached the valid records
  // queued after them. Fresh records must be tried before retries.
  const node = require('../node/node') as typeof import('../node/node');
  const prevFetch = global.fetch;
  const sign = async (acct: Awaited<ReturnType<typeof createAccount>>, name: string) => {
    const gseq = (acct.genesis.data as { seq?: number }).seq ?? 0;
    const data = { type: 'profile', id: acct.accountId, authorId: acct.accountId, name, chainSeq: gseq };
    const toSign = { data, publicKey: acct.device.address, timestamp: 1, vectorClock: {}, previousCid: undefined };
    const cid = await CryptoUtilsViem.generateCID(toSign as never);
    return { ...toSign, cid, signature: await CryptoUtilsViem.signData({ ...toSign, cid } as never, acct.device.privateKey) } as any;
  };
  // 12 profiles whose authors' sigchains we never hold: 'unauthorized', retried.
  const stuck: any[] = [];
  for (let i = 0; i < 12; i++) stuck.push(await sign(await createAccount({ label: `Stuck ${i}`, platform: 'android' }), `Stuck ${i}`));
  // One valid profile: its author's genesis is held.
  const okAcct = await createAccount({ label: 'Reachable', platform: 'android' });
  await _storage.put(okAcct.genesis as any);
  const good = await sign(okAcct, 'Reachable');
  const page = [...stuck.map((r, i) => ({ ...r, recvSeq: i + 1 })), { ...good, recvSeq: 13 }];
  const origin = 'http://192.0.2.72:3150';
  let serves = 0;
  global.fetch = jest.fn(async (input: any) => {
    const u = String(input);
    if (u.startsWith(`${origin}/api/storage/sync`)) {
      const after = Number(u.match(/afterSeq=(\d+)/)?.[1] ?? '0');
      serves++;
      const data = page.filter((r) => r.recvSeq > after);
      return { ok: true, status: 200, json: async () => ({ data, nextSeq: 13, headSeq: 13, storeId: 'fx3' }) } as never;
    }
    if (u.startsWith(`${origin}/api/storage/peers`)) return { ok: true, status: 200, json: async () => [] } as never;
    return { ok: true, status: 200, json: async () => ({}) } as never;
  }) as never;
  try {
    await node.setPeerUrl(origin);
    for (let i = 0; i < 6 && !(await _storage.get(good.cid)); i++) await node.synchronize();
    expect(serves).toBeGreaterThan(0);
    expect(await _storage.get(good.cid)).toBeTruthy();   // reached within a few passes, not 40+
    expect(await _storage.get(stuck[0].cid)).toBeUndefined();
    expect(node._pullRetryCountForTests?.(stuck[0].cid) ?? 0).toBeGreaterThan(0); // still retried, not dropped
  } finally {
    await node.setPeerUrl(null);
    global.fetch = prevFetch;
  }
});

it('out of budget, the cursor floors below every unprocessed record, not just the next in order', async () => {
  // Twin of the desktop test: ingest order is by rank, not receive seq.
  const node = require('../node/node') as typeof import('../node/node');
  const prevFetch = global.fetch;
  const sign = async (acct: Awaited<ReturnType<typeof createAccount>>, data: Record<string, unknown>) => {
    const toSign = { data: { ...data, authorId: acct.accountId, chainSeq: 0 }, publicKey: acct.device.address, timestamp: 1, vectorClock: {}, previousCid: undefined };
    const cid = await CryptoUtilsViem.generateCID(toSign as never);
    return { ...toSign, cid, signature: await CryptoUtilsViem.signData({ ...toSign, cid } as never, acct.device.privateKey) } as any;
  };
  // Authors whose sigchains we never hold: every record is refused and retried.
  const late = await sign(await createAccount({ label: 'Late', platform: 'android' }), { type: 'pullNote', id: 'floor-late' });
  const page: any[] = [{ ...late, recvSeq: 1 }];
  for (let i = 0; i < 10; i++) {
    const a = await createAccount({ label: `Floor ${i}`, platform: 'android' });
    page.push({ ...(await sign(a, { type: 'profile', id: a.accountId, name: `Floor ${i}` })), recvSeq: i + 2 });
  }
  const origin = 'http://192.0.2.74:3150';
  global.fetch = jest.fn(async (input: any) => {
    const u = String(input);
    if (u.startsWith(`${origin}/api/storage/sync`)) {
      const after = Number(u.match(/afterSeq=(\d+)/)?.[1] ?? '0');
      return { ok: true, status: 200, json: async () => ({ data: page.filter((r) => r.recvSeq > after), nextSeq: 11, headSeq: 11, storeId: 'fx-floor' }) } as never;
    }
    if (u.startsWith(`${origin}/api/storage/peers`)) return { ok: true, status: 200, json: async () => [] } as never;
    return { ok: true, status: 200, json: async () => ({}) } as never;
  }) as never;
  try {
    await node.setPeerUrl(origin);
    await node.synchronize();
    const AsyncStorage = require('@react-native-async-storage/async-storage').default;
    const cursors = JSON.parse((await AsyncStorage.getItem('demos.node.v2.pullCursors')) ?? '{}');
    expect(cursors[origin]?.seq).toBe(0);
  } finally {
    await node.setPeerUrl(null);
    global.fetch = prevFetch;
  }
});

it('the pull loop recognises already-held records from the index, without reading each one', async () => {
  // Lab 5d13 measurement: each held-record read took ~0.56 s on the phone
  // (74 reads = 41.8 s), so every pass spent its 1.5 s budget skipping
  // records it already had and validated nothing new.
  const node = require('../node/node') as typeof import('../node/node');
  const AsyncStorage = require('@react-native-async-storage/async-storage').default;
  const prevFetch = global.fetch;
  const held: any[] = [];
  for (let i = 0; i < 30; i++) {
    const a = await createAccount({ label: `Held ${i}`, platform: 'android' });
    await _storage.put(a.genesis as any);
    const gseq = (a.genesis.data as { seq?: number }).seq ?? 0;
    const data = { type: 'profile', id: a.accountId, authorId: a.accountId, name: `Held ${i}`, chainSeq: gseq };
    const toSign = { data, publicKey: a.device.address, timestamp: 1, vectorClock: {}, previousCid: undefined };
    const cid = await CryptoUtilsViem.generateCID(toSign as never);
    const rec = { ...toSign, cid, signature: await CryptoUtilsViem.signData({ ...toSign, cid } as never, a.device.privateKey) } as any;
    await _storage.put(rec);
    held.push({ ...rec, recvSeq: i + 1 });
  }
  const origin = 'http://192.0.2.73:3150';
  global.fetch = jest.fn(async (input: any) => {
    const u = String(input);
    if (u.startsWith(`${origin}/api/storage/sync`)) {
      const after = Number(u.match(/afterSeq=(\d+)/)?.[1] ?? '0');
      return { ok: true, status: 200, json: async () => ({ data: held.filter((r) => r.recvSeq > after), nextSeq: 30, headSeq: 30, storeId: 'fx4' }) } as never;
    }
    if (u.startsWith(`${origin}/api/storage/peers`)) return { ok: true, status: 200, json: async () => [] } as never;
    return { ok: true, status: 200, json: async () => ({}) } as never;
  }) as never;
  const heldKeys = new Set(held.map((r) => `demos.node.v2.obj:${r.cid}`));
  const spy = jest.spyOn(AsyncStorage, 'getItem');
  try {
    const reads = () => spy.mock.calls.filter(([k]) => heldKeys.has(String(k))).length;
    await node.setPeerUrl(origin); // a peer change re-reads own records once (push baseline)
    const before = reads();
    await node.synchronize();
    await node.synchronize();
    expect(reads() - before).toBe(0); // pull passes: index only
    const cursor = (JSON.parse(await AsyncStorage.getItem('demos.node.v2.pullCursors') ?? '{}'))[origin]?.seq;
    expect(cursor).toBe(30);
  } finally {
    spy.mockRestore();
    await node.setPeerUrl(null);
    global.fetch = prevFetch;
  }
});

// Staging buffer: the persisted cursor floors at the first record a pass
// did not store, so without a buffer every pass re-downloaded the whole
// backlog (lab: 750-1350 records, 2-3 pages, 1.3-35 s) just to validate
// the next 8. The stage keeps the unprocessed tail in memory instead.
const signProfileFor = async (acct: Awaited<ReturnType<typeof createAccount>>, name: string) => {
  const gseq = (acct.genesis.data as { seq?: number }).seq ?? 0;
  const data = { type: 'profile', id: acct.accountId, authorId: acct.accountId, name, chainSeq: gseq };
  const toSign = { data, publicKey: acct.device.address, timestamp: 1, vectorClock: {}, previousCid: undefined };
  const cid = await CryptoUtilsViem.generateCID(toSign as never);
  return { ...toSign, cid, signature: await CryptoUtilsViem.signData({ ...toSign, cid } as never, acct.device.privateKey) } as any;
};

it('a backlog larger than the pass budget is staged, not re-fetched from the floor', async () => {
  const node = require('../node/node') as typeof import('../node/node');
  const AsyncStorage = require('@react-native-async-storage/async-storage').default;
  const prevFetch = global.fetch;
  const recs: any[] = [];
  for (let i = 0; i < 30; i++) {
    const a = await createAccount({ label: `Staged ${i}`, platform: 'android' });
    await _storage.put(a.genesis as any);
    recs.push({ ...(await signProfileFor(a, `Staged ${i}`)), recvSeq: i + 1 });
  }
  const origin = 'http://192.0.2.75:3150';
  const afterSeqs: number[] = [];
  global.fetch = jest.fn(async (input: any) => {
    const u = String(input);
    if (u.startsWith(`${origin}/api/storage/sync`)) {
      const after = Number(u.match(/afterSeq=(\d+)/)?.[1] ?? '0');
      afterSeqs.push(after);
      return { ok: true, status: 200, json: async () => ({ data: recs.filter((r) => r.recvSeq > after), nextSeq: 30, headSeq: 30, storeId: 'fx5' }) } as never;
    }
    if (u.startsWith(`${origin}/api/storage/peers`)) return { ok: true, status: 200, json: async () => [] } as never;
    return { ok: true, status: 200, json: async () => ({}) } as never;
  }) as never;
  const cursorOf = async () => (JSON.parse(
    await AsyncStorage.getItem('demos.node.v2.pullCursors') ?? '{}'))[origin]?.seq;
  try {
    await node.setPeerUrl(origin);
    // Early passes can still abort (network-revision flip) or finish under
    // a raced resetPullState (persists seq 0, no stage) — both legitimately
    // re-request 0. Wait for a positive cursor: by then a full pass has
    // run and the stage exists.
    for (let i = 0; i < 10 && !((await cursorOf()) > 0); i++) await node.synchronize();
    expect(afterSeqs[0]).toBe(0);
    // Cursor still floored below the first unprocessed record (recvSeq 9
    // → floor 8): restart safety is unchanged.
    expect(await cursorOf()).toBeLessThan(9);
    const firstPassDone = afterSeqs.length;
    for (let i = 0; i < 8; i++) await node.synchronize();
    for (const r of recs) expect(await _storage.get(r.cid)).toBeTruthy();
    // Every pass after the first reused the stage and paged from the head.
    // Every request after the first completed pass must be a staged
    // request at the head (30) or a full re-pull from 0 after a raced
    // pull-state reset — never the floored cursor (8). On the old code
    // every pass re-requested the floor.
    const later = afterSeqs.slice(firstPassDone);
    expect(later.length).toBeGreaterThanOrEqual(3);
    expect(later.some((a) => a >= 30)).toBe(true);
    expect(later.every((a) => a === 0 || a >= 30)).toBe(true);
  } finally {
    await node.setPeerUrl(null);
    global.fetch = prevFetch;
  }
}, 60_000);

it('a fresh history re-fetches from the persisted floor and loses nothing', async () => {
  const node = require('../node/node') as typeof import('../node/node');
  const prevFetch = global.fetch;
  const recs: any[] = [];
  for (let i = 0; i < 30; i++) {
    const a = await createAccount({ label: `Restart ${i}`, platform: 'android' });
    await _storage.put(a.genesis as any);
    recs.push({ ...(await signProfileFor(a, `Restart ${i}`)), recvSeq: i + 1 });
  }
  const origin = 'http://192.0.2.76:3150';
  const afterSeqs: number[] = [];
  global.fetch = jest.fn(async (input: any) => {
    const u = String(input);
    if (u.startsWith(`${origin}/api/storage/sync`)) {
      const after = Number(u.match(/afterSeq=(\d+)/)?.[1] ?? '0');
      afterSeqs.push(after);
      return { ok: true, status: 200, json: async () => ({ data: recs.filter((r) => r.recvSeq > after), nextSeq: 30, headSeq: 30, storeId: 'fx6' }) } as never;
    }
    if (u.startsWith(`${origin}/api/storage/peers`)) return { ok: true, status: 200, json: async () => [] } as never;
    return { ok: true, status: 200, json: async () => ({}) } as never;
  }) as never;
  const cursorOf = async () => (JSON.parse(
    await (require('@react-native-async-storage/async-storage').default)
      .getItem('demos.node.v2.pullCursors') ?? '{}'))[origin]?.seq;
  try {
    await node.setPeerUrl(origin);
    for (let i = 0; i < 10 && !((await cursorOf()) > 0); i++) await node.synchronize();
    const mid = afterSeqs.length;                   // pass 1: stage filled, cursor floored
    node.resetPullState();                          // restart = empty history (rewinds too)
    for (let i = 0; i < 8; i++) await node.synchronize();
    for (const r of recs) expect(await _storage.get(r.cid)).toBeTruthy();
    // With no stage the reset re-fetched from the rewound floor (< head).
    expect(Math.min(...afterSeqs.slice(mid))).toBeLessThan(30);
  } finally {
    await node.setPeerUrl(null);
    global.fetch = prevFetch;
  }
}, 60_000);

it('a peer store reset clears the stage and re-pages from 0', async () => {
  const node = require('../node/node') as typeof import('../node/node');
  const prevFetch = global.fetch;
  const recs: any[] = [];
  for (let i = 0; i < 30; i++) {
    const a = await createAccount({ label: `Reset ${i}`, platform: 'android' });
    await _storage.put(a.genesis as any);
    recs.push({ ...(await signProfileFor(a, `Reset ${i}`)), recvSeq: i + 1 });
  }
  const origin = 'http://192.0.2.77:3150';
  const afterSeqs: number[] = [];
  let storeId = 'fx7a';
  global.fetch = jest.fn(async (input: any) => {
    const u = String(input);
    if (u.startsWith(`${origin}/api/storage/sync`)) {
      const after = Number(u.match(/afterSeq=(\d+)/)?.[1] ?? '0');
      afterSeqs.push(after);
      return { ok: true, status: 200, json: async () => ({ data: recs.filter((r) => r.recvSeq > after), nextSeq: 30, headSeq: 30, storeId }) } as never;
    }
    if (u.startsWith(`${origin}/api/storage/peers`)) return { ok: true, status: 200, json: async () => [] } as never;
    return { ok: true, status: 200, json: async () => ({}) } as never;
  }) as never;
  const cursorOf = async () => (JSON.parse(
    await (require('@react-native-async-storage/async-storage').default)
      .getItem('demos.node.v2.pullCursors') ?? '{}'))[origin]?.seq;
  try {
    await node.setPeerUrl(origin);
    for (let i = 0; i < 10 && !((await cursorOf()) > 0); i++) await node.synchronize();
    const mid = afterSeqs.length;                   // pass 1: stage filled under fx7a
    storeId = 'fx7b';                               // the peer wiped its store
    for (let i = 0; i < 8; i++) await node.synchronize();
    for (const r of recs) expect(await _storage.get(r.cid)).toBeTruthy();
    // The staged fx7a page at the head was answered with the new storeId;
    // the pass restarted and re-paged from 0.
    const later = afterSeqs.slice(mid);
    expect(later.some((a) => a >= 30)).toBe(true);  // stale stage tried once
    expect(later).toContain(0);                     // then a full re-pull
  } finally {
    await node.setPeerUrl(null);
    global.fetch = prevFetch;
  }
}, 60_000);

it('reports connected while the home PC waits for Wi-Fi but another route (Tor) syncs', async () => {
  const node = require('../node/node') as typeof import('../node/node');
  const native = require('expo-modules-core').__native;
  const savedFetch = global.fetch;
  const home = 'http://10.0.2.4:3195';
  const elsewhere = 'http://203.0.113.7:43180';
  let network: 'lan' | 'cellular' = 'lan';
  native.peerSyncNetwork = () => network;
  global.fetch = jest.fn(async () =>
    ({ ok: true, status: 200, json: async () => ({ data: [], headSeq: 0, storeId: 'fixture' }) }) as never) as typeof fetch;
  try {
    await node.setPeerUrl(home, 'auto');
    await node.synchronize();
    network = 'cellular';
    node._addCandidateForTests({ origin: elsewhere, did: 'did:ethr:0x' + '7'.repeat(40), source: 'exchange', lastSeen: Date.now() } as never);
    await node.synchronize();
    expect((await node.getStatus()).connectivity).toBe('connected');
    await node.synchronize();
    expect((await node.getStatus()).connectivity).toBe('connected');
  } finally {
    await node.setPeerUrl(null);
    await node.synchronize();
    global.fetch = savedFetch;
    delete native.peerSyncNetwork;
  }
});

it('skips a record whose parent this pull skipped (outside the share), whatever its own cid', async () => {
  const share = require('../vendor/core/records/share') as typeof import('../vendor/core/records/share');
  const skipped = new Set(['p1']);
  expect(share.scopeParentSkipped({ type: 'comment', targetType: 'proposal', targetId: 'p1' }, skipped)).toBe(true);
  expect(share.scopeParentSkipped({ type: 'ballot', pollId: 'p1' }, skipped)).toBe(true);
  expect(share.scopeParentSkipped({ type: 'comment', targetType: 'proposal', targetId: 'p2' }, skipped)).toBe(false);
  // A record naming its group directly is decided by the group, not a parent.
  expect(share.scopeParentSkipped({ type: 'poll', communityId: 'c', proposalId: 'p1' }, skipped)).toBe(false);
});
