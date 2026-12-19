import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAccount } from '../vendor/core/identity';
import { _setUnlockedForTests } from '../node/account';
import { _storage, getStatus, setPeerUrl, synchronize } from '../node/node';
import {
  fetchWithDeadline, MobileDataOffError, _setUseMobileDataCache, mobileDataBlocked,
} from '../node/deadlines';
import { getUseMobileData, setUseMobileData, USE_MOBILE_DATA_KEY } from '../node/api/mutes';
import { postOnion } from '../node/relay';
import {
  flushRelayPool, _poolReset, _poolItemsForTests, _pushPoolItemForTests, relayCounters,
} from '../node/relay-server';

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

let mockOnCellular = false;
jest.mock('expo-modules-core', () => ({
  requireOptionalNativeModule: () => mockOnCellular
    ? { isOnCellular: () => true, openAppSettings: async () => {},
        relayRunning: async () => false, lanRunning: async () => false,
        sendLanBroadcast: async () => {}, sendLanUnicast: async () => {} }
    : { isOnCellular: () => false, openAppSettings: async () => {},
        relayRunning: async () => false, lanRunning: async () => false,
        sendLanBroadcast: async () => {}, sendLanUnicast: async () => {} },
  EventEmitter: class { addListener() { return { remove() {} }; } },
}));

const originalFetch = global.fetch;
const fetchCalls: string[] = [];

beforeAll(async () => {
  jest.spyOn(global, 'setInterval').mockReturnValue(0 as any);
  const account = await createAccount({ label: 'Mobile data fixture', platform: 'android' });
  await _storage.put(account.genesis as any);
  _setUnlockedForTests({ accountId: account.accountId, device: account.device, displayName: 'Mobile data fixture' });
  global.fetch = jest.fn(async (input) => {
    fetchCalls.push(String(input));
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

afterEach(async () => {
  mockOnCellular = false;
  _setUseMobileDataCache(true);
  await AsyncStorage.removeItem(USE_MOBILE_DATA_KEY);
  _poolReset();
});

it('the preference defaults to true and round-trips', async () => {
  expect(await getUseMobileData()).toBe(true);
  await setUseMobileData(false);
  expect(await getUseMobileData()).toBe(false);
  expect(await AsyncStorage.getItem(USE_MOBILE_DATA_KEY)).toBe('false');
  await setUseMobileData(true);
  expect(await getUseMobileData()).toBe(true);
});

it('the gate blocks only when the preference is off AND on cellular', async () => {
  _setUseMobileDataCache(true); mockOnCellular = false;
  expect(mobileDataBlocked()).toBe(false);
  _setUseMobileDataCache(true); mockOnCellular = true;
  expect(mobileDataBlocked()).toBe(false);
  _setUseMobileDataCache(false); mockOnCellular = false;
  expect(mobileDataBlocked()).toBe(false);
  _setUseMobileDataCache(false); mockOnCellular = true;
  expect(mobileDataBlocked()).toBe(true);
});

it('fetchWithDeadline rejects with MobileDataOffError and sends nothing', async () => {
  _setUseMobileDataCache(false); mockOnCellular = true;
  fetchCalls.length = 0;
  await expect(fetchWithDeadline('http://never.test/api', {}, 500))
    .rejects.toBeInstanceOf(MobileDataOffError);
  expect(fetchCalls).toEqual([]);
});

it('a blocked pull round touches no sync state and reports mobile-data-off', async () => {
  await setPeerUrl('http://blocked-peer.test');
  // Let the pass setPeerUrl started finish before the network changes.
  await synchronize();
  _setUseMobileDataCache(false); mockOnCellular = true;
  fetchCalls.length = 0;
  await synchronize();
  const status = await getStatus();
  expect(status.connectivity).toBe('mobile-data-off');
  expect(status.peer).toBe('http://blocked-peer.test');
  // No request left the device at all.
  expect(fetchCalls.filter((u) => u.startsWith('http://blocked-peer.test'))).toEqual([]);
  // The next allowed round restores normal connectivity.
  _setUseMobileDataCache(true);
  await synchronize();
  expect((await getStatus()).connectivity).toBe('connected');
  await setPeerUrl(null);
});

it('postOnion surfaces MobileDataOffError so duty callers see it', async () => {
  _setUseMobileDataCache(false); mockOnCellular = true;
  await expect(postOnion('http://never.test', { ct: 'x' } as any, {}))
    .rejects.toBeInstanceOf(MobileDataOffError);
});

it('a blocked relay-pool flush advances no retry state and drops nothing', async () => {
  _pushPoolItemForTests({
    dueAt: 0,
    next: { origin: 'http://dead.test', did: 'did:ethr:0xabc' },
    inner: { ct: 'blob' } as any,
    from: 'peer.test',
  });
  _setUseMobileDataCache(false); mockOnCellular = true;
  await flushRelayPool(async () => ({}), async () => 'stored');
  expect(_poolItemsForTests()[0].attempts).toBe(0);
  expect(_poolItemsForTests()).toHaveLength(1);
  expect(relayCounters().dropped).toBe(0);
  // Unblocked the item flushes normally (key fetch fails → dropped).
  _setUseMobileDataCache(true);
  await flushRelayPool(async () => ({}), async () => 'stored');
  expect(_poolItemsForTests()).toHaveLength(0);
  expect(relayCounters().dropped).toBe(1);
});
