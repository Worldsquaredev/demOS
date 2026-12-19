/** @jest-environment node */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAccount } from '../../../packages/mobile/src/vendor/core/identity';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { verifyPeerAuth } from '../../app/lib/peer-auth';
import { discoveryAnnouncementMessage, discoveryPageMessage, DISCOVERY_PATH } from './records/lab-discovery';

jest.mock('@react-native-async-storage/async-storage', () => {
  const values = new Map<string, string>();
  return { __esModule: true, default: {
    getItem: async (key: string) => values.get(key) ?? null,
    setItem: async (key: string, value: string) => { values.set(key, value); },
    removeItem: async (key: string) => { values.delete(key); },
    getAllKeys: async () => [...values.keys()],
    multiRemove: async (keys: string[]) => { keys.forEach(key => values.delete(key)); },
  } };
}, { virtual: true });
jest.mock('react-native', () => ({ AppState: { currentState: 'active', addEventListener: jest.fn() } }), { virtual: true });
jest.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {} }), { virtual: true });
jest.mock('expo-local-authentication', () => ({ hasHardwareAsync: async () => false, isEnrolledAsync: async () => false }), { virtual: true });
jest.mock('../../../packages/mobile/src/node/voting-duty', () => ({ startVotingDuty: () => null }));
jest.mock('../../../packages/mobile/src/node/lan', () => ({ startLan: async () => {}, isLanStarted: () => false }));
jest.mock('../../../packages/mobile/src/node/relay-server', () => ({ startRelay: async () => {}, isRelayStarted: () => false }));

it('starts without an invite or saved peer, uses a reachable starter, and saves its introduction', async () => {
  const down = 'https://offline.example.test';
  const up = 'https://starter.example.test';
  const introduction = { origin: 'https://volunteer.example.test', did: 'did:ethr:0x' + 'bb'.repeat(20), contact: true };
  const account = await createAccount({ label: 'Starter test', platform: 'android' });
  const originalFetch = global.fetch;
  const prevConfig = process.env.EXPO_PUBLIC_DEMOS_STARTER_PEERS;
  process.env.EXPO_PUBLIC_DEMOS_STARTER_PEERS = `${down},${up}`;
  const ticks: Array<() => Promise<void>> = [];
  jest.spyOn(global, 'setInterval').mockImplementation((handler) => {
    ticks.push(handler as () => Promise<void>);
    return 1 as any;
  });
  const requests: string[] = [];
  let starterOnline = false;
  global.fetch = jest.fn(async (input, init) => {
    const url = String(input);
    requests.push(url);
    const headers = init?.headers as Record<string, string>;
    expect(headers['x-demos-node-signature']).toMatch(/^0x/);
    if (url.startsWith(down) || !starterOnline) return { ok: false, status: 503 } as Response;
    if (url === `${up}/api/storage/peers`) {
      expect(headers['x-demos-peer-contacts']).toBe('1');
      return { ok: true, json: async () => [introduction] } as Response;
    }
    expect(url).toMatch(/^https:\/\/starter\.example\.test\/api\/storage\/sync\?/);
    return { ok: true, json: async () => ({ data: [], nextSeq: 0, headSeq: 0, storeId: 'starter' }) } as Response;
  });
  try {
    const node = require('../../../packages/mobile/src/node/node') as typeof import('../../../packages/mobile/src/node/node');
    const { _setUnlockedForTests } = require('../../../packages/mobile/src/node/account') as typeof import('../../../packages/mobile/src/node/account');
    await node.synchronize();
    expect(requests).toEqual([]);
    expect((await node.getStatus()).connectivity).toBe('locked');
    expect(ticks).toHaveLength(1);
    await node._storage.put(account.genesis as any);
    _setUnlockedForTests({ accountId: account.accountId, device: account.device, displayName: 'Starter' });
    await ticks[0]();
    expect(requests.some(url => url.startsWith(down))).toBe(true);
    expect(await node.getStatus()).toMatchObject({ connectivity: 'unreachable-or-rejected', peer: null });
    starterOnline = true;
    await ticks[0]();
    expect(await node.getStatus()).toMatchObject({ connectivity: 'connected', peer: up, peerSource: 'auto' });
    const saved = JSON.parse((await AsyncStorage.getItem('demos.node.v2.candidates'))!);
    expect(saved).toContainEqual(expect.objectContaining({ ...introduction, source: 'exchange' }));
    expect(saved.some((p: { origin: string }) => p.origin === down)).toBe(false);
    expect(node._lanUnicastHostsForTests()).toEqual([]);
  } finally {
    jest.restoreAllMocks();
    global.fetch = originalFetch;
    if (prevConfig === undefined) delete process.env.EXPO_PUBLIC_DEMOS_STARTER_PEERS;
    else process.env.EXPO_PUBLIC_DEMOS_STARTER_PEERS = prevConfig;
  }
});

it('bootstraps invite-free through independent loopback discovery, and disconnects when that route is lost', async () => {
  jest.resetModules();
  const localStore = require('@react-native-async-storage/async-storage').default as typeof AsyncStorage;
  const client = await createAccount({ label: 'Cold launch', platform: 'android' });
  const remote = await createAccount({ label: 'Unknown remote', platform: 'windows' });
  const peerSigner = privateKeyToAccount(remote.device.privateKey);
  const did = `did:ethr:${peerSigner.address.toLowerCase()}`;
  const record = remote.genesis;
  let mode: 'unavailable' | 'stale' | 'peer-down' | 'wrong-peer' | 'tampered' | 'valid' = 'unavailable';
  const seen: string[] = [];
  const ticks: Array<() => Promise<void>> = [];
  const services: ReturnType<typeof createServer>[] = [];
  async function listen(handler: Parameters<typeof createServer>[1]) {
    const server = createServer(handler);
    services.push(server);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }
  const env = { ...process.env };
  const realFetch = global.fetch;
  try {
    const origin = await listen(async (req, res) => {
      const url = new URL(req.url!, `http://${req.headers.host}`);
      seen.push(url.pathname);
      if (mode === 'peer-down') { res.writeHead(503).end(); return; }
      const auth = await verifyPeerAuth(new Request(url, { headers: req.headers as Record<string, string> }));
      if (!auth.ok || auth.trusted || url.pathname !== '/api/storage/sync') {
        res.writeHead(400).end();
        return;
      }
      const page = { data: [record], nextSeq: 1, headSeq: 1, storeId: 'synthetic-peer' };
      const signer = mode === 'wrong-peer' ? privateKeyToAccount(generatePrivateKey()) : peerSigner;
      const proof = await signer.signMessage({ message: discoveryPageMessage(url.href, page) });
      res.end(JSON.stringify({ page: mode === 'tampered' ? { ...page, nextSeq: 2 } : page, proof }));
    });
    const unavailable = await listen((_req, res) => { seen.push('unavailable entry'); res.writeHead(503).end(); });
    const discovery = await listen(async (req, res) => {
      seen.push('discovery lookup');
      if (req.method !== 'GET' || req.url !== DISCOVERY_PATH || req.headers.authorization ||
          req.headers['x-demos-node-did'] || mode === 'unavailable') {
        res.writeHead(503).end();
        return;
      }
      const expires = Date.now() + (mode === 'stale' ? -1000 : 30_000);
      const signature = await peerSigner.signMessage({ message: discoveryAnnouncementMessage({ origin, did, expires }) });
      res.end(JSON.stringify([{ origin, did, expires, signature }]));
    });
    delete process.env.EXPO_PUBLIC_DEMOS_STARTER_PEERS;
    process.env.DEMOS_OPEN_PEER_SYNC = '1';
    delete process.env.DEMOS_TRUSTED_PEERS;
    delete process.env.DEMOS_PEER_ALLOWLIST;
    process.env.EXPO_PUBLIC_DEMOS_LAB_DISCOVERY_SERVICES = `${unavailable},${discovery}`;
    global.fetch = jest.fn((input, init) => {
      const target = new URL(String(input));
      if (![unavailable, discovery, origin].includes(target.origin)) throw new Error('Non-lab network disabled');
      return realFetch(input, init);
    });
    jest.spyOn(global, 'setInterval').mockImplementation((handler) => {
      ticks.push(handler as () => Promise<void>);
      return 1 as any;
    });
    const node = require('../../../packages/mobile/src/node/node') as typeof import('../../../packages/mobile/src/node/node');
    const { _setUnlockedForTests } = require('../../../packages/mobile/src/node/account') as typeof import('../../../packages/mobile/src/node/account');
    await node.synchronize();
    expect(seen).toEqual([]);
    expect(ticks).toHaveLength(1);
    expect(await localStore.getItem('demos.node.v2.peerUrl')).toBeNull();
    expect(await localStore.getItem('demos.node.v2.candidates')).toBeNull();
    await node._storage.put(client.genesis as any);
    _setUnlockedForTests({ accountId: client.accountId, device: client.device, displayName: 'Cold launch' });
    for (const failure of ['unavailable', 'stale', 'peer-down', 'wrong-peer', 'tampered'] as const) {
      mode = failure;
      seen.length = 0;
      await ticks[0]();
      expect(await node.getStatus()).toMatchObject({ connectivity: 'unreachable-or-rejected', peer: null, lastSync: null });
      expect(await node._storage.get(record.cid)).toBeUndefined();
      expect(seen).toContain('unavailable entry');
      expect(seen).toContain('discovery lookup');
      expect(seen.includes('/api/storage/sync')).toBe(!['unavailable', 'stale'].includes(failure));
    }
    mode = 'valid';
    await ticks[0]();
    expect(await node.getStatus()).toMatchObject({ connectivity: 'connected', peer: null, discoveryPeer: origin });
    expect(await node._storage.get(record.cid)).toMatchObject(JSON.parse(JSON.stringify(record)));
    expect(await localStore.getItem('demos.node.v2.peerUrl')).toBeNull();
    expect(await localStore.getItem('demos.node.v2.candidates')).toBeNull();
    mode = 'unavailable';
    await ticks[0]();
    expect(await node.getStatus()).toMatchObject({ connectivity: 'unreachable-or-rejected', peer: null });
    expect((await node.getStatus()).discoveryPeer).toBeUndefined();
  } finally {
    jest.restoreAllMocks();
    global.fetch = realFetch;
    for (const name of Object.keys(process.env)) if (!(name in env)) delete process.env[name];
    Object.assign(process.env, env);
    await Promise.all(services.map(server => new Promise<void>(resolve => server.close(() => resolve()))));
  }
});
