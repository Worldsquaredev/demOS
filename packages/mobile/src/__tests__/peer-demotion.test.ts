import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAccount } from '../vendor/core/identity';
import { _setUnlockedForTests } from '../node/account';
import { _storage } from '../node/node';
import { adoptLinkPeerHosts, getStatus, setPeerUrl, synchronize } from '../node/node';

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

const PEER_KEY = 'demos.node.v2.peerUrl';
const PEER_SOURCE_KEY = 'demos.node.v2.peerSource';
const failHosts = new Set<string>();
const originalFetch = global.fetch;

beforeAll(async () => {
  jest.spyOn(global, 'setInterval').mockReturnValue(0 as any);
  const account = await createAccount({ label: 'Demotion fixture', platform: 'android' });
  await _storage.put(account.genesis as any);
  _setUnlockedForTests({ accountId: account.accountId, device: account.device, displayName: 'Demotion fixture' });
  global.fetch = jest.fn(async (input) => {
    const url = String(input);
    if ([...failHosts].some((h) => url.startsWith(h))) {
      return { ok: false, status: 503, json: async () => ({}) } as any;
    }
    return {
      ok: true, status: 200,
      json: async () => ({ data: [], nextSeq: 0, headSeq: 0, storeId: 'fixture-store' }),
      text: async () => '{}',
    } as any;
  });
});

afterAll(async () => {
  await setPeerUrl(null);
  global.fetch = originalFetch;
  jest.restoreAllMocks();
});

it('an auto peer is demoted after 3 pull failures and a live candidate is adopted', async () => {
  failHosts.add('http://dead-peer.test');
  await setPeerUrl('http://dead-peer.test', 'auto');
  // A configured peer makes adoptLinkPeerHosts only merge the candidate.
  await adoptLinkPeerHosts(['http://live-peer.test:3162']);
  for (let i = 0; i < 3; i++) await synchronize();
  expect((await getStatus()).peer).toBe('http://live-peer.test:3162');
  // The demoted origin stays a normal candidate with its backoff.
  await setPeerUrl(null);
});

it('a user peer is never demoted', async () => {
  failHosts.add('http://user-peer.test');
  await setPeerUrl('http://user-peer.test'); // 'user' is the default
  for (let i = 0; i < 4; i++) await synchronize();
  expect((await getStatus()).peer).toBe('http://user-peer.test');
  await setPeerUrl(null);
});

it('a legacy peer with no stored source counts as auto', async () => {
  failHosts.add('http://legacy-peer.test');
  await setPeerUrl('http://legacy-peer.test');
  await AsyncStorage.removeItem(PEER_SOURCE_KEY); // pre-feature install
  expect(await AsyncStorage.getItem(PEER_KEY)).toBe('http://legacy-peer.test');
  await adoptLinkPeerHosts(['http://live-legacy.test:3162']);
  for (let i = 0; i < 3; i++) await synchronize();
  const peer = (await getStatus()).peer;
  expect(peer).not.toBe('http://legacy-peer.test'); // demoted like auto
  expect(peer).toMatch(/^http:\/\/live-/);          // a live candidate adopted
  await setPeerUrl(null);
});

it('a successful pull resets the failure counter', async () => {
  failHosts.add('http://flaky-peer.test');
  await setPeerUrl('http://flaky-peer.test', 'auto');
  await synchronize();
  await synchronize(); // failures: 2
  failHosts.delete('http://flaky-peer.test');
  await synchronize(); // success resets the counter
  failHosts.add('http://flaky-peer.test');
  await synchronize();
  await synchronize(); // back to 2 — still not demoted
  expect((await getStatus()).peer).toBe('http://flaky-peer.test');
  await setPeerUrl(null);
});

it('status reports the peer source, failure count and the last peer change', async () => {
  failHosts.add('http://status-peer.test');
  await setPeerUrl('http://status-peer.test', 'auto');
  await synchronize(); // one failed pull
  let s = await getStatus();
  expect(s.peerSource).toBe('auto');
  expect(s.peerFailures).toBe(1);

  // Two more failures demote it — leftover candidates from earlier
  // tests may be adopted, so assert the demotion rather than a null peer.
  await synchronize();
  await synchronize();
  s = await getStatus();
  expect(s.peer).not.toBe('http://status-peer.test');
  expect(s.peerFailures).toBe(0); // the replacement (if any) starts clean
  expect(s.lastPeerChange?.from).toBe('http://status-peer.test');
  expect(s.lastPeerChange?.at).toEqual(expect.any(Number));
  expect(s.lastPeerChange?.to ?? null).toBe(s.peer);
  await setPeerUrl(null);
});

it('a user-set peer reports its source and is never demoted', async () => {
  failHosts.add('http://user-status.test');
  await setPeerUrl('http://user-status.test'); // 'user' is the default
  await synchronize();
  const s = await getStatus();
  expect(s.peerSource).toBe('user');
  expect(s.peerFailures).toBe(1);
  // A user peer is never demoted, so it never appears in lastPeerChange.
  expect(s.lastPeerChange?.from).not.toBe('http://user-status.test');
  expect(s.lastPeerChange?.to).not.toBe('http://user-status.test');
  await setPeerUrl(null);
});

it('adoption records where the peer came from', async () => {
  await setPeerUrl(null);
  const adopted = await adoptLinkPeerHosts(['http://adopted-peer.test:3162']);
  expect(adopted).toBe('http://adopted-peer.test:3162');
  const s = await getStatus();
  expect(s.peerSource).toBe('auto');
  expect(s.lastPeerChange).toEqual({
    at: expect.any(Number), from: null, to: 'http://adopted-peer.test:3162',
  });
  await setPeerUrl(null);
});

it('a failing candidate does not mark a healthy main peer unreachable', async () => {
  await setPeerUrl('http://healthy-peer.test', 'auto');
  failHosts.add('http://dead-candidate.test');
  await adoptLinkPeerHosts(['http://dead-candidate.test:3162']); // merged as a candidate only
  await synchronize();
  const s = await getStatus();
  expect(s.peer).toBe('http://healthy-peer.test');
  expect(s.connectivity).toBe('connected');
  expect(s.error).toBeNull();
  await setPeerUrl(null);
});
