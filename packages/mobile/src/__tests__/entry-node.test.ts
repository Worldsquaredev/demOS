/**
 * Entry nodes on the phone: a phone linked to its home PC still delivers
 * its own records while on mobile data, through the build's entry node;
 * at home, with the PC reachable, it keeps sending to the PC only.
 */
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
  requireOptionalNativeModule: () => ({
    isOnCellular: () => mockOnCellular, openAppSettings: async () => {},
    relayRunning: async () => false, lanRunning: async () => false,
    sendLanBroadcast: async () => {}, sendLanUnicast: async () => {},
  }),
  EventEmitter: class { addListener() { return { remove() {} }; } },
}));

const ENTRY = 'https://entry.test';
const HOME_PC = 'http://192.168.0.26:43180';
process.env.EXPO_PUBLIC_DEMOS_STARTER_PEERS = ENTRY;

const calls: Array<{ url: string; method: string; objects: number }> = [];
const originalFetch = global.fetch;
let node: typeof import('../node/node');

beforeAll(async () => {
  jest.spyOn(global, 'setInterval').mockReturnValue(0 as any);
  global.fetch = jest.fn(async (input: any, init: any = {}) => {
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    calls.push({ url: String(input), method: init.method ?? 'GET', objects: body?.objects?.length ?? 0 });
    return { ok: true, status: 200, headers: { get: () => null },
      json: async () => ({ data: [], nextSeq: 0, headSeq: 0, storeId: 'entry-store' }), text: async () => '[]' } as any;
  });
  node = require('../node/node');
  const { createAccount } = require('../vendor/core/identity');
  const { _setUnlockedForTests } = require('../node/account');
  const account = await createAccount({ label: 'Entry node fixture', platform: 'android' });
  await node._storage.put(account.genesis as any);
  _setUnlockedForTests({ accountId: account.accountId, device: account.device, displayName: 'Entry node fixture' });
});

afterAll(async () => {
  await node.setPeerUrl(null);
  global.fetch = originalFetch;
  delete process.env.EXPO_PUBLIC_DEMOS_STARTER_PEERS;
  jest.restoreAllMocks();
});

const posts = (prefix: string) => calls.filter((c) => c.method === 'POST' && c.url.startsWith(`${prefix}/api/storage/sync`));

it('at home: own records go to the home PC, not to the entry node', async () => {
  mockOnCellular = false;
  calls.length = 0;
  // Startup restores the saved peer asynchronously; set it once that is done.
  await node.synchronize();
  await node.setPeerUrl(HOME_PC, 'user');
  calls.length = 0;
  await node.synchronize();
  expect(posts(HOME_PC).length).toBeGreaterThan(0);
  expect(posts(ENTRY)).toEqual([]);
});

it('on mobile data: the home PC is paused and own records go through the entry node', async () => {
  // The previous delivery to the PC emptied the queue; a new own record queues again.
  const { createAccount } = require('../vendor/core/identity');
  const other = await createAccount({ label: 'queued', platform: 'android' });
  await node._enqueuePushForTests(other.genesis as any);
  mockOnCellular = true;
  calls.length = 0;
  await node.synchronize();
  expect(calls.some((c) => c.url.startsWith(HOME_PC))).toBe(false);
  expect(posts(ENTRY).reduce((n, c) => n + c.objects, 0)).toBeGreaterThan(0);
});
