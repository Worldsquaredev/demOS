import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAccount, createBackup, generateDeviceKey, setRecovery } from '../vendor/core/identity';
import {
  _setUnlockedForTests, finalizeLinkedJoin, getUnlocked, loadSigchain, restoreFromBackup, storeSigchainLink,
} from '../node/account';
import { _storage, adoptLinkPeerHosts, cleanupSupersededProfiles, getStatus, listCandidates, onStatusChange, setPeerUrl, store, synchronize } from '../node/node';
import { createCommunity } from '../node/api/communities';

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

let mode: 'accept' | 'reject' | 'unavailable' = 'accept';
let replyRejected: string[] | null = null;
let replyReasons: Record<string, string> | undefined;
const hangHosts = new Set<string>();
const posts: any[][] = [];
const originalFetch = global.fetch;
const queueKeys = async () => (await AsyncStorage.getAllKeys()).filter(key => key.startsWith('demos.node.v2.outbound:'));

beforeAll(async () => {
  jest.spyOn(global, 'setInterval').mockReturnValue(0 as any);
  const account = await createAccount({ label: 'Outbound fixture', platform: 'android' });
  await _storage.put(account.genesis as any);
  _setUnlockedForTests({ accountId: account.accountId, device: account.device, displayName: 'Outbound fixture' });
  global.fetch = jest.fn(async (input, init) => {
    const url = String(input);
    if ([...hangHosts].some((h) => url.startsWith(h))) {
      // Dead host: only the caller's abort unwedges the probe.
      return new Promise((_, reject) => {
        (init?.signal as AbortSignal | undefined)?.addEventListener('abort', () => reject(new Error('timed-out')));
      });
    }
    if (init?.method === 'POST') {
      const objects = JSON.parse(String(init.body)).objects;
      posts.push(objects);
      return { ok: mode !== 'unavailable', status: mode === 'unavailable' ? 503 : 200,
        json: async () => ({ stored: mode === 'accept' ? objects.map((object: any) => object.cid) : [], merged: [],
          rejected: replyRejected ?? (mode === 'reject' ? objects.map((object: any) => object.cid) : []),
          ...(replyReasons !== undefined ? { rejectedReasons: replyReasons } : {}) }) } as any;
    }
    return { ok: true, status: 200, json: async () => url.includes('/peers') ? [] : { data: [], nextSeq: 0, headSeq: 0, storeId: 'fixture-store' } } as any;
  });
});
afterAll(async () => {
  await setPeerUrl(null);
  await synchronize();
  global.fetch = originalFetch;
  jest.restoreAllMocks();
});

it('replays offline records with account prerequisites and notifies local views', async () => {
  const notified = jest.fn();
  const stop = onStatusChange(notified);
  await createCommunity('Offline outbound fixture', 'Synthetic offline records', { visibility: 'public' });
  expect(notified).toHaveBeenCalled();
  expect((await queueKeys()).length).toBeGreaterThan(0);
  await setPeerUrl('https://outbound.test');
  await synchronize();
  const sent = posts.flat();
  expect(sent[0].data.type).toBe('sigchain-link');
  expect(sent.some(object => object.data.type === 'membership')).toBe(true);
  expect(await queueKeys()).toEqual([]);
  stop();
});

it('queues a newly stored sigchain link for outbound push', async () => {
  mode = 'accept';
  const acct = getUnlocked()!.accountId;
  const ownLinks = async () =>
    ((await _storage.query({ type: 'sigchain-link' } as never)) as any[]).filter((l) => l.data?.accountId === acct);
  const before = new Set((await ownLinks()).map((l) => l.cid));
  const state = await loadSigchain(acct);
  const key = generateDeviceKey();
  const link = await setRecovery(state, getUnlocked()!.device, key.address);
  await storeSigchainLink(link);
  expect(before.has(link.cid)).toBe(false);
  expect(await queueKeys()).toContain(`demos.node.v2.outbound:${link.cid}`);
  await synchronize();
  expect(posts.flat().some((o: any) => o.cid === link.cid)).toBe(true);
});

it('re-enqueues own sigchain links stored without an outbound marker', async () => {
  mode = 'accept';
  const acct = getUnlocked()!.accountId;
  const state = await loadSigchain(acct);
  const key = generateDeviceKey();
  const link = await setRecovery(state, getUnlocked()!.device, key.address);
  await _storage.put(link as any);
  expect(await queueKeys()).not.toContain(`demos.node.v2.outbound:${link.cid}`);
  await synchronize();
  expect(posts.flat().some((o: any) => o.cid === link.cid)).toBe(true);
});

it('keeps HTTP failures and rejected records durable until explicitly acknowledged', async () => {
  mode = 'unavailable';
  await createCommunity('Retry outbound fixture', 'Synthetic retry records', { visibility: 'public' });
  await synchronize();
  const pending = await queueKeys();
  expect(pending.length).toBeGreaterThan(0);
  expect((await getStatus()).error).toContain('503');
  mode = 'reject';
  await synchronize();
  expect(await queueKeys()).toEqual(pending);
  expect((await getStatus()).error).toContain('await peer acceptance');
  mode = 'accept';
  await synchronize();
  expect(await queueKeys()).toEqual([]);
  expect((await getStatus()).error).toBeNull();
});

it('restores from a backup without re-issuing the profile the network holds', async () => {
  const src = await createAccount({ label: 'Restore source', platform: 'windows' });
  const recovery = generateDeviceKey();
  await _storage.put(src.genesis as never);
  const state = await loadSigchain(src.accountId);
  const recoveryLink = await setRecovery(state, src.device, recovery.address);
  const fileText = await createBackup(
    { accountId: src.accountId, recoveryPrivateKey: recovery.privateKey, links: [src.genesis, recoveryLink], displayName: 'Restored Tester' },
    'restore-test-pass-1',
  );
  await AsyncStorage.removeItem('demos.account.v2');
  const status = await restoreFromBackup({ fileText, passphrase: 'restore-test-pass-1', deviceLabel: 'Lab phone', pin: '123456' });
  expect(status.displayName).toBe('Restored Tester');
  expect(getUnlocked()?.displayName).toBe('Restored Tester');
  const profiles = ((await _storage.query({ type: 'profile' } as never)) as any[]).filter((o) => o.data?.id === src.accountId);
  expect(profiles).toEqual([]);
});

it('linked join keeps the bundled profile without re-issuing it', async () => {
  const desk = await createAccount({ label: 'Linked source', platform: 'windows' });
  const phone = generateDeviceKey();
  const bundled = {
    data: { type: 'profile', id: desk.accountId, authorId: desk.accountId, did: desk.accountId, name: 'Desk Partner', createdAt: 1, updatedAt: 1 },
    publicKey: '0xdeadbeef', timestamp: 1, vectorClock: {}, cid: 'bafkbundledprofilefixture', signature: '0xbeef',
  };
  await AsyncStorage.removeItem('demos.account.v2');
  await finalizeLinkedJoin({
    device: phone, deviceLabel: 'Lab phone', displayName: 'Linked Tester',
    accountId: desk.accountId, links: [desk.genesis as never], profile: bundled as never,
    protection: 'pin', pin: '123456',
  });
  expect(getUnlocked()?.displayName).toBe('Linked Tester');
  const profiles = ((await _storage.query({ type: 'profile' } as never)) as any[]).filter((o) => o.data?.id === desk.accountId);
  expect(profiles.map((o) => o.cid)).toEqual(['bafkbundledprofilefixture']);
});

it('drops records the peer rejects as stale, superseded or a lost race, keeps other rejections queued', async () => {
  mode = 'accept';
  const acc = await createAccount({ label: 'Reject fixture', platform: 'windows' });
  await _storage.put(acc.genesis as never);
  _setUnlockedForTests({ device: acc.device, accountId: acc.accountId, displayName: 'Fixture' });
  await setPeerUrl('https://outbound.test');
  await synchronize();
  const mkLink = async () => {
    const link = await setRecovery(await loadSigchain(acc.accountId), acc.device, generateDeviceKey().address);
    await storeSigchainLink(link);
    return link;
  };
  const a = await mkLink();
  const b = await mkLink();
  const c = await mkLink();
  const d = await mkLink();
  const e = await mkLink();
  replyRejected = [a.cid, b.cid, c.cid, d.cid, e.cid];
  // 'superseded' is terminal like 'stale' — a newer-seq answer already
  // holds the (poll, tag) seat at the peer, so the queued record leaves.
  // A lost race ('id-exists', or 'conflicting-*' for immutable types) is
  // terminal too: the peer holds the canonical winner.
  replyReasons = { [a.cid]: 'stale', [b.cid]: 'unauthorized', [c.cid]: 'superseded',
    [d.cid]: 'id-exists', [e.cid]: 'conflicting-version' };
  try {
    await synchronize();
    const keys = await queueKeys();
    expect(keys).not.toContain(`demos.node.v2.outbound:${a.cid}`);
    expect(keys).not.toContain(`demos.node.v2.outbound:${c.cid}`);
    expect(keys).not.toContain(`demos.node.v2.outbound:${d.cid}`);
    expect(keys).not.toContain(`demos.node.v2.outbound:${e.cid}`);
    expect(keys).toContain(`demos.node.v2.outbound:${b.cid}`);
  } finally {
    replyRejected = null;
    replyReasons = undefined;
    mode = 'accept';
  }
});

it('keeps rejected records queued when the peer omits rejectedReasons', async () => {
  mode = 'accept';
  const acc = await createAccount({ label: 'Compat fixture', platform: 'windows' });
  await _storage.put(acc.genesis as never);
  _setUnlockedForTests({ device: acc.device, accountId: acc.accountId, displayName: 'Fixture' });
  await setPeerUrl('https://outbound.test');
  await synchronize();
  const mkLink = async () => {
    const link = await setRecovery(await loadSigchain(acc.accountId), acc.device, generateDeviceKey().address);
    await storeSigchainLink(link);
    return link;
  };
  const a = await mkLink();
  const b = await mkLink();
  replyRejected = [a.cid, b.cid];
  replyReasons = undefined;
  try {
    await synchronize();
    const keys = await queueKeys();
    expect(keys).toContain(`demos.node.v2.outbound:${a.cid}`);
    expect(keys).toContain(`demos.node.v2.outbound:${b.cid}`);
  } finally {
    replyRejected = null;
    mode = 'accept';
  }
  await synchronize();
  expect(await queueKeys()).not.toContain(`demos.node.v2.outbound:${a.cid}`);
});

it('adopts the first answering link host as its peer', async () => {
  // finishAddPhone registers this through setLinkPeerAdopter; the hook is
  // exercised directly because link.ts uses lazy import() that Jest's
  // babel config leaves untransformed (same on Hermes).
  hangHosts.add('http://192.0.2.1:3162');
  try {
    await AsyncStorage.removeItem('demos.node.v2.peerUrl');
    await setPeerUrl(null);
    const adopted = await adoptLinkPeerHosts(['192.0.2.1:3162', '192.0.2.2:3162'], 'did:ethr:0xdeadbeef00000000000000000000000000000001');
    expect(adopted).toBe('http://192.0.2.2:3162');
    expect((await getStatus()).peer).toBe('http://192.0.2.2:3162');
    // Vendored mergePeerCandidates dedupes by DID — every link host is the
    // same desktop device, so the last-merged origin keeps the slot.
    const linkCands = listCandidates().filter((c) => c.source === 'link');
    expect(linkCands.map((c) => c.origin)).toEqual(['http://192.0.2.2:3162']);
    expect(linkCands.every((c) => c.did === 'did:ethr:0xdeadbeef00000000000000000000000000000001')).toBe(true);
    // Both hosts were still probed/merged: host 1's fetch went out (and
    // timed out) before host 2 answered.
    expect((global.fetch as jest.Mock).mock.calls.some(([u]) => String(u).startsWith('http://192.0.2.1:3162/'))).toBe(true);
  } finally {
    hangHosts.delete('http://192.0.2.1:3162');
  }
});

it('never overrides an already-configured peer when adopting link hosts', async () => {
  await setPeerUrl('https://kept.test');
  const adopted = await adoptLinkPeerHosts(['192.0.2.9:3162'], 'did:ethr:0xdeadbeef00000000000000000000000000000002');
  expect(adopted).toBeNull();
  expect((await getStatus()).peer).toBe('https://kept.test');
  expect(listCandidates().some((c) => c.origin === 'http://192.0.2.9:3162' && c.source === 'link')).toBe(true);
});

it('adopts the first answering backup peer origin after a restore', async () => {
  const src = await createAccount({ label: 'Backup peer source', platform: 'windows' });
  const recovery = generateDeviceKey();
  await _storage.put(src.genesis as never);
  const recoveryLink = await setRecovery(await loadSigchain(src.accountId), src.device, recovery.address);
  hangHosts.add('http://192.0.2.7:3162');
  try {
    const fileText = await createBackup(
      { accountId: src.accountId, recoveryPrivateKey: recovery.privateKey,
        links: [src.genesis, recoveryLink], displayName: 'Peer Restored',
        peers: ['http://192.0.2.7:3162', 'http://192.0.2.8:3162'] },
      'restore-test-pass-1',
    );
    await AsyncStorage.removeItem('demos.account.v2');
    await AsyncStorage.removeItem('demos.node.v2.peerUrl');
    await setPeerUrl(null);
    const status = await restoreFromBackup({ fileText, passphrase: 'restore-test-pass-1', deviceLabel: 'Lab phone', pin: '123456' });
    expect(status.displayName).toBe('Peer Restored');
    // Host 1 hangs, host 2 answers: restore's registered adopter (bootstrap
    // source, empty did) sets the peer without anything typed.
    expect((await getStatus()).peer).toBe('http://192.0.2.8:3162');
    expect((global.fetch as jest.Mock).mock.calls.some(([u]) => String(u).startsWith('http://192.0.2.7:3162/'))).toBe(true);
    const bootstrapped = listCandidates().filter((c) => c.source === 'bootstrap');
    expect(bootstrapped.map((c) => c.origin)).toEqual(expect.arrayContaining(['http://192.0.2.7:3162', 'http://192.0.2.8:3162']));
  } finally {
    hangHosts.delete('http://192.0.2.7:3162');
  }
});

it('clears a queued superseded profile reissue and never re-marks it', async () => {
  const acct = getUnlocked()!.accountId;
  // The version the network already holds, authored elsewhere — stored
  // directly so it carries no outbound marker.
  const held = {
    data: { type: 'profile', id: acct, authorId: acct, displayName: 'Held', createdAt: 1, updatedAt: 1 },
    publicKey: '0xdeadbeef', timestamp: 1, vectorClock: {}, cid: 'bafkheldprofilefixture2', signature: '0xbeef',
  };
  await _storage.put(held as never);
  // The pre-fix reissue: previousCid-less, same id — queued via store().
  const doomed = await store({ type: 'profile', id: acct, displayName: 'Reissued', authorId: acct, createdAt: 2, updatedAt: 2 } as never);
  expect(await AsyncStorage.getItem(`demos.node.v2.outbound:${doomed.cid}`)).toBe('1');
  await AsyncStorage.removeItem('demos.node.v2.migrated.profile-reissue');
  await cleanupSupersededProfiles();
  expect(await AsyncStorage.getItem(`demos.node.v2.outbound:${doomed.cid}`)).toBeNull();
  expect(await AsyncStorage.getItem('demos.node.v2.migrated.profile-reissue')).toBe('1');
  // A restart's baseline re-mark must not resurrect it — the record
  // stays stored, only the outbound queue skips it. The earlier root
  // the network holds is NOT superseded: baseline re-marks it.
  await setPeerUrl('https://outbound.test');
  expect(await AsyncStorage.getItem(`demos.node.v2.outbound:${doomed.cid}`)).toBeNull();
  expect(await AsyncStorage.getItem(`demos.node.v2.outbound:${held.cid}`)).toBe('1');
  expect(await _storage.get(doomed.cid)).toBeTruthy();
});

it('keeps the only profile root pushable after a chained edit', async () => {
  const id = `did:demos:${'ab'.repeat(32)}`;
  const root = await store({ type: 'profile', id, displayName: 'V1', authorId: id, createdAt: 4, updatedAt: 4 } as never);
  // The edit chains off the root — authored elsewhere, stored directly.
  const edit = {
    data: { type: 'profile', id, authorId: id, displayName: 'V2', createdAt: 4, updatedAt: 5 },
    publicKey: '0xdeadbeef', timestamp: 5, vectorClock: {}, previousCid: root.cid, cid: 'bafkchainededitfixture', signature: '0xbeef',
  };
  await _storage.put(edit as never);
  await AsyncStorage.removeItem('demos.node.v2.migrated.profile-reissue');
  await cleanupSupersededProfiles();
  // One root + one edit: nothing is superseded — a peer that lacks the
  // root still needs it to validate the edit.
  expect(await AsyncStorage.getItem(`demos.node.v2.outbound:${root.cid}`)).toBe('1');
  await setPeerUrl('https://outbound.test');
  expect(await AsyncStorage.getItem(`demos.node.v2.outbound:${root.cid}`)).toBe('1');
});

it('supersedes only the re-issued root when an edit chains off the network root', async () => {
  const id = `did:demos:${'ef'.repeat(32)}`;
  // The root the network holds (earliest) plus an edit chained off it —
  // both authored elsewhere, stored directly without markers.
  const net = {
    data: { type: 'profile', id, authorId: id, displayName: 'Net', createdAt: 6, updatedAt: 6 },
    publicKey: '0xdeadbeef', timestamp: 6, vectorClock: {}, cid: 'bafknetrootfixture', signature: '0xbeef',
  };
  const edit = {
    data: { type: 'profile', id, authorId: id, displayName: 'Net v2', createdAt: 6, updatedAt: 8 },
    publicKey: '0xdeadbeef', timestamp: 8, vectorClock: {}, previousCid: 'bafknetrootfixture', cid: 'bafkneteditfixture', signature: '0xbeef',
  };
  await _storage.put(net as never);
  await _storage.put(edit as never);
  // The pre-fix reissue: a second previousCid-less root, queued.
  const reissue = await store({ type: 'profile', id, displayName: 'Reissued', authorId: id, createdAt: 7, updatedAt: 7 } as never);
  expect(await AsyncStorage.getItem(`demos.node.v2.outbound:${reissue.cid}`)).toBe('1');
  await AsyncStorage.removeItem('demos.node.v2.migrated.profile-reissue');
  await cleanupSupersededProfiles();
  expect(await AsyncStorage.getItem(`demos.node.v2.outbound:${reissue.cid}`)).toBeNull();
  await setPeerUrl('https://outbound.test');
  // The network's root and its chained edit stay pushable.
  expect(await AsyncStorage.getItem(`demos.node.v2.outbound:${net.cid}`)).toBe('1');
  expect(await AsyncStorage.getItem(`demos.node.v2.outbound:${edit.cid}`)).toBe('1');
  expect(await AsyncStorage.getItem(`demos.node.v2.outbound:${reissue.cid}`)).toBeNull();
});

it('keeps a queued profile when it is the only version held', async () => {
  const soloId = `did:demos:${'cd'.repeat(32)}`;
  const solo = await store({ type: 'profile', id: soloId, displayName: 'Solo', authorId: soloId, createdAt: 3, updatedAt: 3 } as never);
  await AsyncStorage.removeItem('demos.node.v2.migrated.profile-reissue');
  await cleanupSupersededProfiles();
  expect(await AsyncStorage.getItem(`demos.node.v2.outbound:${solo.cid}`)).toBe('1');
});

it('a fetch that never resolves unwedges pullOnce at the timeout, and the next pull runs', async () => {
  // The lock screen / doze hypothesis from the Pixel lab: without a
  // timeout one dead socket wedged `pulling` forever — no pull ever ran
  // again for the life of the process.
  jest.useFakeTimers();
  hangHosts.add('http://192.0.2.77:3162');
  try {
    await setPeerUrl('http://192.0.2.77:3162'); // kicks void pullOnce() → hangs
    const sync = synchronize();
    // Pull page (15 s) and push (10 s) abort sequentially — advance until
    // the pull promise actually settles. Before the fix it never did.
    let settled = false;
    void sync.then(() => { settled = true; }, () => { settled = true; });
    for (let i = 0; i < 60 && !settled; i++) await jest.advanceTimersByTimeAsync(1_000);
    await sync;
    expect(settled).toBe(true);
    expect((await getStatus()).error).toBeTruthy();
    hangHosts.delete('http://192.0.2.77:3162');
    // `pulling` unwedged: the next pull reaches the (now live) peer.
    await synchronize();
    expect((await getStatus()).connectivity).toBe('connected');
  } finally {
    hangHosts.delete('http://192.0.2.77:3162');
    await jest.advanceTimersByTimeAsync(30_000).catch(() => {}); // drain any in-flight pull
    jest.useRealTimers();
    await setPeerUrl(null);
  }
});
