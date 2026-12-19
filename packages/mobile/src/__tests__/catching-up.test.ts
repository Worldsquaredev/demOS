/**
 * R12 catching-up watcher: the "Catching up on N answers" line must
 * track the deferred-gpoll drain live, not just on mount/tab switch.
 * Unit tests drive watchCatchingUp with fakes; the last test runs it
 * against the real node (getStatus + onStatusChange) over real drains.
 */
import { watchCatchingUp } from '../screens/catching-up';
import { AppState } from 'react-native';
import {
  getStatus, onStatusChange, _resetGpollDeferredForTests,
  _drainGpollDeferredForTests, _gpollDeferredForTests,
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

// eslint-disable-next-line @typescript-eslint/no-var-requires
const AS = (require('@react-native-async-storage/async-storage') as any).default;

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

describe('watchCatchingUp', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const rig = (initial = 5) => {
    let value = initial;
    let reads = 0;
    let listener: (() => void) | null = null;
    const counts: number[] = [];
    const progresses: number[] = [];
    const unwatch = watchCatchingUp({
      read: async () => { reads++; return value; },
      subscribe: (fn) => { listener = fn; return () => { listener = null; }; },
      onCount: (n) => counts.push(n),
      onProgress: () => progresses.push(1),
    });
    return {
      unwatch, counts, progresses,
      set: (v: number) => { value = v; },
      notify: () => listener?.(),
      readCount: () => reads,
      listening: () => listener !== null,
    };
  };

  it('reads immediately and reports the count', async () => {
    const r = rig(5);
    await flush();
    expect(r.counts).toEqual([5]);
    expect(r.progresses).toEqual([]);
    expect(r.listening()).toBe(true);
    r.unwatch();
  });

  it('re-reads on notify (debounced) and reports the new count', async () => {
    const r = rig(5);
    await flush();
    r.set(3);
    r.notify();
    expect(r.readCount()).toBe(1);            // debounced, not yet read
    await jest.advanceTimersByTimeAsync(250);
    expect(r.counts).toEqual([5, 3]);
    expect(r.progresses).toEqual([1]);         // 5 -> 3 is progress
    r.unwatch();
  });

  it('onProgress fires on a decrease and the drop to 0 — not on rise or same', async () => {
    const r = rig(5);
    await flush();
    r.set(3); r.notify();
    await jest.advanceTimersByTimeAsync(250);
    r.set(8); r.notify();                      // increase: no progress
    await jest.advanceTimersByTimeAsync(250);
    r.notify();                                // unchanged: no progress
    await jest.advanceTimersByTimeAsync(250);
    r.set(0); r.notify();                      // drop to 0: progress
    await jest.advanceTimersByTimeAsync(250);
    expect(r.counts).toEqual([5, 3, 8, 8, 0]);
    expect(r.progresses).toEqual([1, 1]);
    r.unwatch();
  });

  it('a burst of notifies is debounced into one read', async () => {
    const r = rig(5);
    await flush();
    r.set(2);
    for (let i = 0; i < 5; i++) {
      r.notify();
      await jest.advanceTimersByTimeAsync(100);  // re-arms each time
    }
    expect(r.readCount()).toBe(1);
    await jest.advanceTimersByTimeAsync(250);
    expect(r.readCount()).toBe(2);
    expect(r.counts).toEqual([5, 2]);
    r.unwatch();
  });

  it('after unsubscribe there are no reads or callbacks, and a late in-flight read is a no-op', async () => {
    let pending: ((n: number) => void) | null = null;
    const counts: number[] = [];
    let listener: (() => void) | null = null;
    const unwatch = watchCatchingUp({
      read: () => new Promise<number>((res) => { pending = res; }),
      subscribe: (fn) => { listener = fn; return () => { listener = null; }; },
      onCount: (n) => counts.push(n),
      onProgress: () => { counts.push(-1); },
    });
    pending!(5);                                 // initial read lands
    await flush();
    expect(counts).toEqual([5]);
    listener!();                                 // schedule a second read
    await jest.advanceTimersByTimeAsync(250);
    expect(pending).toBeTruthy();
    unwatch();                                   // drop it mid-flight
    expect(listener).toBeNull();
    pending!(1);                                 // resolves after unsubscribe
    await flush();
    expect(counts).toEqual([5]);                 // no late onCount/onProgress
  });
});

/* ------------------- real node: live drain tracking -------------------
 * Deferred entries whose ingest refuses are parked (attempts>0) and no
 * longer count as catching-up — so fake unsigned answers still drive a
 * real decreasing sequence through drainGpollDeferred's notify(). */
describe('watchCatchingUp with the real node', () => {
  const DEFER_KEY = 'demos.node.v2.gpollDeferred';

  beforeEach(async () => {
    jest.useFakeTimers();
    (AppState as any).currentState = 'active';
    await AS.removeItem(DEFER_KEY);
    _resetGpollDeferredForTests();
    global.fetch = jest.fn(async () =>
      ({ ok: true, status: 200, json: async () => ({}) })) as never;
  });
  afterEach(() => jest.useRealTimers());

  it('onCount sees a decreasing sequence ending at 0 across drains', async () => {
    const now = Date.now();
    const entry = (i: number) => ({
      obj: {
        cid: `catchup-fake-${now}-${i}`,
        data: { type: 'gpoll-answer', id: `gpoll-answer|gpoll-99|t${i}|b${i}`,
          pollId: 'gpoll-99', choice: 0, seq: 1, ring: [], tag: `t${i}`,
          ringSig: 'x', ballotKey: `b${i}` },
        publicKey: 'x', timestamp: now, vectorClock: {}, signature: 'x',
      },
      source: 'http://192.0.2.90:3150', firstAt: now,
    });
    await AS.setItem(DEFER_KEY, JSON.stringify(
      [0, 1, 2, 3, 4, 5, 6, 7].map(entry)));
    _resetGpollDeferredForTests();
    expect(await _gpollDeferredForTests()).toHaveLength(8);

    const counts: number[] = [];
    const progresses: number[] = [];
    const unwatch = watchCatchingUp({
      read: async () => (await getStatus()).gpollCatchingUp,
      subscribe: onStatusChange,
      onCount: (n) => counts.push(n),
      onProgress: () => progresses.push(1),
      debounceMs: 50,
    });
    await flush();
    expect(counts[0]).toBe(8);

    // Each drain pass caps at 5 and notifies; two passes park all 8.
    for (let i = 0; i < 4; i++) {
      await _drainGpollDeferredForTests();
      await jest.advanceTimersByTimeAsync(60);
      if ((await _gpollDeferredForTests())
        .every((e) => (e.attempts ?? 0) > 0)) break;
    }
    unwatch();

    expect(counts[counts.length - 1]).toBe(0);
    for (let i = 1; i < counts.length; i++) {
      expect(counts[i]).toBeLessThanOrEqual(counts[i - 1]);
    }
    expect(counts.length).toBeGreaterThanOrEqual(2);   // at least one drop
    expect(progresses.length).toBeGreaterThanOrEqual(1);
    expect((await getStatus()).gpollCatchingUp).toBe(0);
  }, 30_000);
});
