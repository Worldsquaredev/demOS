/**
 * Loopback-only starter-free discovery lab, phone side. A fresh Android
 * node (this Jest process, real fetch) with every starter offline joins
 * through the desktop DHT: it walks FIND_NODE from one hint, learns nodes
 * it never heard of, and reports Connected only after a found node signed
 * a sync page for the DID it was found under. It never offers its own
 * record, so no desktop routes anyone to it. Desktop nodes come from
 * demos/app/desktop/dht-lab-harness.cjs (isolated data dirs, 127.0.0.1,
 * never 43179–43183); demos/app needs its npm dependencies installed.
 */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'path';
import { DISCOVERY_PATH } from '../vendor/core/records/lab-discovery';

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
jest.mock('../node/voting-duty', () => ({ startVotingDuty: () => null }));

jest.setTimeout(240_000);
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { createLab, RESERVED } = require(path.resolve(__dirname, '../../../../demos/app/desktop/dht-lab-harness.cjs'));
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

it('finds a never-introduced peer through rendezvous with zero starters, and rejects a registered impostor', async () => {
  const lab = await createLab({ noStarters: true });
  try {
    const r = await lab.start('R', { rendezvousNode: true });
    const options = { rendezvousOrigin: r.origin };
    const f = await lab.start('F', { ...options, forge: true });
    const b = await lab.start('B');
    const seed = await lab.start('seed', { ...options, noSync: true });
    seed.child.send({ learn: b.record });
    const list = () => fetch(r.origin + '/api/rendezvous').then(res => res.json());
    const page = await lab.until(list, (records: typeof b.record[]) =>
      records.some(record => record.did === f.did) && records.some(record => record.did === seed.did),
    20_000, 'both signed registrations are listed');
    expect(page.map((record: typeof b.record) => record.did)).not.toContain(b.did);
    process.env.EXPO_PUBLIC_DEMOS_STARTER_PEERS = '';
    delete process.env.EXPO_PUBLIC_DEMOS_LAB_DISCOVERY_SERVICES;
    process.env.EXPO_PUBLIC_DEMOS_LAB_RENDEZVOUS_NODES = r.origin;
    process.env.DEMOS_SHARE_MOD = '1';
    jest.spyOn(global, 'setInterval').mockReturnValue(0 as any);
    const { createAccount } = require('../vendor/core/identity');
    const { _setUnlockedForTests } = require('../node/account');
    const node = require('../node/node') as typeof import('../node/node');
    const account = await createAccount({ label: 'Rendezvous lab phone', platform: 'android' });
    await node._storage.put(account.genesis);
    _setUnlockedForTests({ accountId: account.accountId, device: account.device, displayName: 'Rendezvous lab phone' });
    expect(await node.getRendezvousSettings()).toEqual({ enabled: true, available: true });
    await node.setRendezvousEnabled(false);
    const lookups = () => lab.events.filter((e: any) => e.node === 'R' && e.method === 'GET' && e.path === '/api/rendezvous').length;
    const before = lookups();
    await node.synchronize();
    expect(lookups()).toBe(before);
    expect(node.listCandidates()).toEqual([]);
    expect(await node._storage.get(b.cid)).toBeUndefined();
    await node.setRendezvousEnabled(true);
    await lab.until(async () => {
      await node.synchronize();
      return { stored: Boolean(await node._storage.get(b.cid)), status: await node.getStatus() };
    }, (s: { stored: boolean }) => s.stored, 20_000, 'phone verified B and synced its record');
    const fromPhone = lab.events.filter((e: any) => e.from === account.device.did);
    const proof = (name: string, route: string) => fromPhone.findIndex((e: any) =>
      e.node === name && e.path === route && e.status === 200 && e.proven);
    expect(fromPhone.some((e: any) => e.node === 'F' && e.path === '/api/storage/dht' && e.status === 200)).toBe(true);
    expect(fromPhone.some((e: any) => e.node === 'F' && e.path === '/api/storage/sync')).toBe(false);
    expect(proof('seed', '/api/storage/dht')).toBeGreaterThanOrEqual(0);
    expect(proof('B', '/api/storage/dht')).toBeGreaterThan(proof('seed', '/api/storage/dht'));
    expect(proof('B', '/api/storage/sync')).toBeGreaterThan(proof('B', '/api/storage/dht'));
    expect((await node.getStatus()).connectivity).toBe('connected');
    expect(node.listCandidates()).toContainEqual(expect.objectContaining({ did: b.did, source: 'dht' }));
    expect(node.listCandidates()).not.toContainEqual(expect.objectContaining({ did: f.did }));
  } finally { await lab.close(); }
});

beforeEach(() => {
  jest.resetModules();
  jest.replaceProperty(process, 'env', { ...process.env });
});
afterEach(() => jest.restoreAllMocks());

it('a fresh phone with every starter offline joins through the DHT and connects only after a signed answer', async () => {
  const lab = await createLab();
  const { events, log } = lab;
  try {
    expect(lab.starters.some(RESERVED)).toBe(false);
    process.env.EXPO_PUBLIC_DEMOS_STARTER_PEERS =
      `https://127.0.0.1:${lab.starters[0]},https://127.0.0.1:${lab.starters[1]}`;
    process.env.EXPO_PUBLIC_DEMOS_LAB_DHT = '1';
    jest.spyOn(global, 'setInterval').mockReturnValue(0 as any);
    const { createAccount } = require('../vendor/core/identity');
    const { _setUnlockedForTests } = require('../node/account');
    const node = require('../node/node');
    const account = await createAccount({ label: 'Lab phone', platform: 'android' });
    await node._storage.put(account.genesis);
    _setUnlockedForTests({ accountId: account.accountId, device: account.device, displayName: 'Lab phone' });
    const phoneDid: string = account.device.did;
    const tick = async () => { await node.synchronize(); return node.getStatus(); };
    const until = (pred: (s: any) => boolean, ms: number, what: string) =>
      lab.until(async () => { const s = await tick(); await delay(500); return s; }, pred, ms, what);
    const shown = (s: any) => s.connectivity === 'connected' ? 'Connected' : s.connectivity;
    const fromPhone = (pred: (ev: any) => boolean) => events.filter((ev: any) => ev.from === phoneDid && pred(ev));
    const holds = async (accountId: string) =>
      (await node._storage.query({})).some((o: any) => JSON.stringify(o.data).includes(accountId));

    const { c, d, e } = await lab.network();

    // Phase 1 — fresh phone, every starter offline, no other hint.
    let s = await until(x => (x.dht?.queried ?? 0) >= 2, 30_000, 'phone walked its starter hints');
    log(`phone with every starter offline: ${shown(s)} (DHT queried ${s.dht.queried}, authenticated ${s.dht.authenticated})`);
    expect(s.connectivity).not.toBe('connected');
    expect(s.dht.authenticated).toBe(0);

    // Phase 2 — a hint to an impostor that cannot sign for its DID.
    const f = await lab.start('F', { forge: true });
    node._addCandidateForTests({ origin: f.origin, did: f.did, source: 'dht', lastSeen: Date.now() });
    await until(() => fromPhone(ev => ev.node === 'F' && ev.path === '/api/storage/dht').length > 0, 30_000,
      'phone dialled the impostor');
    s = await tick();
    log(`phone after the impostor answered: ${shown(s)} (authenticated ${s.dht.authenticated})`);
    expect(s.connectivity).not.toBe('connected');
    expect(await holds(f.accountId)).toBe(false);
    await lab.stop(f);

    // Phase 3 — one hint to B, which knows only C. The phone walks to D
    // and E, which it never heard of, and connects after a signed page.
    const b = await lab.start('B');
    b.child.send({ learn: c.record });
    node._addCandidateForTests({ origin: b.origin, did: b.did, source: 'dht', lastSeen: Date.now() });
    const firstSeen = events.length;
    s = await until(x => x.connectivity === 'connected' && (x.dht?.authenticated ?? 0) >= 4, 60_000,
      'phone connected after walking from B');
    const all = [b, c, d, e];
    const proved = all.filter(n => events.slice(firstSeen).some((ev: any) => ev.node === n.name &&
      ev.from === phoneDid && ev.path === '/api/storage/sync' && ev.status === 200 && ev.proven));
    expect(proved.length).toBeGreaterThan(0);
    log(`phone: ${shown(s)} after signed pages from ${proved.map(n => n.name).join(', ')}; DHT authenticated ${s.dht.authenticated}`);
    const learned = node.listCandidates().filter((p: any) => p.source === 'dht').map((p: any) => p.did);
    expect(learned).toEqual(expect.arrayContaining([c.did, d.did, e.did]));

    // Phase 4 — B goes away; the phone keeps syncing with nodes it found.
    await lab.stop(b);
    const stopAt = events.length;
    s = await until(x => x.connectivity === 'connected' &&
      events.slice(stopAt).some((ev: any) => ev.from === phoneDid && ev.path === '/api/storage/sync' && ev.proven),
    60_000, 'phone connected to a DHT-found node after B left');
    expect(await holds(e.accountId)).toBe(true);
    log(`phone after B left: ${shown(s)}; holds E's records: yes`);

    // The phone never offered a record and appears in no routing table or candidate list.
    expect(fromPhone(ev => ev.path === '/api/storage/dht').length).toBeGreaterThan(0);
    expect(fromPhone(ev => ev.offered).length).toBe(0);
    for (const n of [c, d, e]) {
      const st = await lab.status(n);
      expect(st.nodes).not.toContain(phoneDid);
      expect(st.candidates).not.toContain(phoneDid);
    }
    log('phone offered no DHT record; no desktop routes to it');
  } finally {
    await lab.close();
  }
});

it('uses only the verified lab registry peer to find and sync an unannounced peer', async () => {
  const lab = await createLab();
  let registry: ReturnType<typeof createServer> | undefined;
  try {
    const b = await lab.start('B');
    const a = await lab.start('A', { registryResponder: true });
    a.child.send({ learn: b.record });
    await lab.until(() => lab.status(a), (s: { nodes: string[] }) => s.nodes.includes(b.did),
      10_000, 'A learned B in its routing table');
    expect((await lab.status(b)).nodes).toEqual([]);

    const service = registry = createServer((req, res) => {
      if (req.method !== 'GET' || req.url !== DISCOVERY_PATH) {
        res.writeHead(404).end();
        return;
      }
      res.end(JSON.stringify([a.announcement]));
    });
    await new Promise<void>(resolve => service.listen(0, '127.0.0.1', resolve));
    const { port } = service.address() as AddressInfo;
    expect(RESERVED(port)).toBe(false);
    process.env.EXPO_PUBLIC_DEMOS_LAB_DISCOVERY_SERVICES = `http://127.0.0.1:${port}`;
    process.env.EXPO_PUBLIC_DEMOS_LAB_DHT = '1';
    process.env.DEMOS_SHARE_MOD = '1';
    process.env.EXPO_PUBLIC_DEMOS_STARTER_PEERS =
      `https://127.0.0.1:${lab.starters[0]},https://127.0.0.1:${lab.starters[1]}`;
    jest.spyOn(global, 'setInterval').mockReturnValue(0 as any);

    const { createAccount } = require('../vendor/core/identity');
    const { _setUnlockedForTests } = require('../node/account');
    const node = require('../node/node') as typeof import('../node/node');
    const account = await createAccount({ label: 'Registry lab phone', platform: 'android' });
    await node._storage.put(account.genesis);
    _setUnlockedForTests({ accountId: account.accountId, device: account.device, displayName: 'Registry lab phone' });
    expect(node.listCandidates()).toEqual([]);
    expect(await node._storage.get(b.cid)).toBeUndefined();

    const fromPhone = () => lab.events.filter((event: any) => event.from === account.device.did);
    const completed = (peer: typeof b, path: string, proven: boolean) =>
      fromPhone().findIndex((event: any) =>
        event.node === peer.name && event.path === path && event.status === 200 && (!proven || event.proven));
    await lab.until(async () => {
      await node.synchronize();
      return {
        synced: completed(b, '/api/storage/sync', true) >= 0 && Boolean(await node._storage.get(b.cid)),
        status: await node.getStatus(),
        events: fromPhone(),
      };
    }, (result: { synced: boolean }) => result.synced, 10_000,
    'phone authenticated and synced B through registry-discovered A');

    const aPulled = completed(a, '/api/storage/sync', false);
    const aLookedUp = completed(a, '/api/storage/dht', true);
    const bLookedUp = completed(b, '/api/storage/dht', true);
    expect(aPulled).toBeGreaterThanOrEqual(0);
    expect(aLookedUp).toBeGreaterThan(aPulled);
    expect(bLookedUp).toBeGreaterThan(aLookedUp);
    expect(completed(b, '/api/storage/sync', true)).toBeGreaterThan(bLookedUp);
    expect(await node._storage.get(a.cid)).toBeDefined();
    expect(node.listCandidates()).toContainEqual(expect.objectContaining({ did: b.did, source: 'dht' }));
    expect(node.listCandidates()).not.toContainEqual(expect.objectContaining({ did: a.did }));
    expect((await lab.status(a)).held).not.toContain('lab-B');
  } finally {
    if (registry) await new Promise<void>(resolve => registry!.close(() => resolve()));
    await lab.close();
  }
});
