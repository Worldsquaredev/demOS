/**
 * Revision-gated refresh: the node notifies after every pull — including
 * empty ones — so screens must reload only when the record-store
 * revision actually moved. Unit tests drive watchRevision with fakes;
 * the last describe verifies the real node's dataRevision counter.
 */
import { watchRevision } from '../screens/watch-revision';
import { createAccount } from '../vendor/core/identity';
import { _setUnlockedForTests, getUnlocked } from '../node/account';
import {
  _storage, getStatus, onStatusChange, setPeerUrl, signLocal, store, synchronize,
} from '../node/node';

jest.mock('@react-native-async-storage/async-storage', () => {
  const m = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      getItem: async (k: string) => m.get(k) ?? null,
      setItem: async (k: string, v: string) => { m.set(k, v); },
      removeItem: async (k: string) => { m.delete(k); },
      getAllKeys: async () => [...m.keys()],
      multiRemove: async (ks: string[]) => { for (const k of ks) m.delete(k); },
      __map: m,
    },
  };
});
jest.mock('expo-secure-store', () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
}));
jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: async () => false,
  isEnrolledAsync: async () => false,
}));

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

describe('watchRevision', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const rig = (initial = 5) => {
    let value = initial;
    let reads = 0;
    let listener: (() => void) | null = null;
    const changes: number[] = [];
    const unwatch = watchRevision({
      read: async () => { reads++; return value; },
      subscribe: (fn) => { listener = fn; return () => { listener = null; }; },
      onChange: () => changes.push(1),
      debounceMs: 250,
    });
    return {
      unwatch, changes,
      set: (v: number) => { value = v; },
      notify: () => listener?.(),
      readCount: () => reads,
      listening: () => listener !== null,
    };
  };

  it('the initial read sets the baseline without firing onChange', async () => {
    const r = rig(5);
    await flush();
    expect(r.readCount()).toBe(1);
    expect(r.changes).toEqual([]);
    expect(r.listening()).toBe(true);
    r.unwatch();
  });

  it('a notify with an unchanged revision reads but does not fire', async () => {
    const r = rig(5);
    await flush();
    r.notify();
    await jest.advanceTimersByTimeAsync(250);
    expect(r.readCount()).toBe(2);
    expect(r.changes).toEqual([]);
    r.unwatch();
  });

  it('a changed revision fires onChange exactly once', async () => {
    const r = rig(5);
    await flush();
    r.set(7);
    r.notify();
    await jest.advanceTimersByTimeAsync(250);
    expect(r.changes).toEqual([1]);
    r.set(7);                                   // settled — same as last
    r.notify();
    await jest.advanceTimersByTimeAsync(250);
    expect(r.changes).toEqual([1]);
    r.set(9);
    r.notify();
    await jest.advanceTimersByTimeAsync(250);
    expect(r.changes).toEqual([1, 1]);
    r.unwatch();
  });

  it('a burst of notifies is debounced into one read', async () => {
    const r = rig(5);
    await flush();
    r.set(6);
    for (let i = 0; i < 5; i++) {
      r.notify();
      await jest.advanceTimersByTimeAsync(100);  // re-arms each time
    }
    expect(r.readCount()).toBe(1);
    await jest.advanceTimersByTimeAsync(250);
    expect(r.readCount()).toBe(2);
    expect(r.changes).toEqual([1]);
    r.unwatch();
  });

  it('after teardown: no reads, no callbacks, a late in-flight read is a no-op', async () => {
    let pending: ((n: number) => void) | null = null;
    const changes: number[] = [];
    let listener: (() => void) | null = null;
    const unwatch = watchRevision({
      read: () => new Promise<number>((res) => { pending = res; }),
      subscribe: (fn) => { listener = fn; return () => { listener = null; }; },
      onChange: () => changes.push(1),
      debounceMs: 250,
    });
    pending!(5);                                  // initial read lands
    await flush();
    listener!();                                  // schedule a second read
    await jest.advanceTimersByTimeAsync(250);
    expect(pending).toBeTruthy();
    const dead = listener as unknown as () => void;  // captured pre-teardown
    unwatch();                                    // drop it mid-flight
    expect(listener).toBeNull();
    pending!(9);                                  // resolves after teardown
    dead();                                       // a stale ref can't schedule
    await jest.advanceTimersByTimeAsync(500);
    expect(changes).toEqual([]);
  });
});

/* ----------------- real node: the dataRevision counter -----------------
 * store() bumps on a local write; a pull serving a signed record this
 * device lacks bumps once (stored ingest); a pull serving only
 * already-held records must not move it — that is what keeps Home from
 * churning on the 5 s pull cadence. */
describe('dataRevision on the real node', () => {
  const originalFetch = global.fetch;
  beforeAll(async () => {
    jest.spyOn(global, 'setInterval').mockReturnValue(0 as never);
    const account = await createAccount({ label: 'Revision fixture', platform: 'android' });
    await _storage.put(account.genesis as never);
    _setUnlockedForTests({
      accountId: account.accountId, device: account.device, displayName: 'Revision fixture',
    });
  });
  afterAll(async () => {
    await setPeerUrl(null);
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('bumps on a local write and a stored ingest, not on held records', async () => {
    const rev = async () => (await getStatus()).dataRevision;
    const r0 = await rev();
    // authorId = own device DID: passes the pull's minimal-share hold
    // rule (own records always held) and ingest's did:ethr author check.
    const ownDid = getUnlocked()!.device.did;
    const written = await store({ type: 'note', id: `rev-note-${Date.now()}`, authorId: ownDid } as never);
    const r1 = await rev();
    expect(r1).toBeGreaterThan(r0);               // local write bumped

    // Signed but never stored — the pull below is its first ingest.
    const fresh = await signLocal({ type: 'note', id: `rev-fresh-${Date.now()}`, authorId: ownDid } as never);

    let gets = 0;
    const held = { data: [fresh, written], storeId: 'rev-store' };
    global.fetch = jest.fn(async (input, init) => {
      const url = String(input);
      if (init?.method === 'POST') {
        const objects = JSON.parse(String(init.body)).objects;
        return { ok: true, status: 200, json: async () => ({
          stored: objects.map((o: { cid: string }) => o.cid), merged: [], rejected: [],
        }) } as never;
      }
      if (url.includes('/api/storage/sync')) {
        gets++;
        // Pull 1 serves the fresh record (plus the already-held write);
        // every later pull serves only already-held records.
        const seq = gets * 10;
        return { ok: true, status: 200, json: async () => ({ ...held, nextSeq: seq, headSeq: seq }) } as never;
      }
      return { ok: true, status: 200, json: async () => [] } as never;
    }) as never;

    await setPeerUrl('https://revision.test');
    await synchronize();
    await synchronize();                          // settle any setPeerUrl pull
    await flush();
    const r2 = await rev();
    expect(r2).toBeGreaterThan(r1);               // fresh ingested → stored

    // Now the peer serves only records this device already holds.
    await synchronize();
    await flush();
    expect(await rev()).toBe(r2);                 // held records → no bump
  }, 30_000);
});
