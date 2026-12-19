/** ADR 075: persisted final-hop re-share queue — survives restarts,
 *  retries after transient failures, drops on non-retryable verdicts
 *  and on 7-day expiry, leaves on sync confirmation. */
import {
  enqueueForward, drainForwardQueue, confirmForwarded,
  forwardQueueSize, _forwardResetForTests, _forwardUnloadForTests, _forwardEntriesForTests,
} from '../node/forward-queue';
import type { SignedObject } from '../vendor/hybrid/storage/types';

jest.mock('@react-native-async-storage/async-storage', () => {
  const m = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      getItem: async (k: string) => m.get(k) ?? null,
      setItem: async (k: string, v: string) => { m.set(k, v); },
      removeItem: async (k: string) => { m.delete(k); },
      getAllKeys: async () => [...m.keys()],
      multiGet: async (ks: string[]) => ks.map((k) => [k, m.get(k) ?? null]),
      multiRemove: async (ks: string[]) => { for (const k of ks) m.delete(k); },
    },
  };
});

const rec = (cid: string): SignedObject<any> =>
  ({ cid, data: { type: 'tally-share', id: `x|${cid}` } }) as any;

const deps = (over: Partial<Parameters<typeof drainForwardQueue>[0]> = {}) => ({
  validate: async () => null,
  send: async () => ({ ok: true }),
  retryMs: () => 60_000,
  ...over,
});

describe('forward queue', () => {
  beforeEach(async () => { await _forwardResetForTests(); });

  it('retries after a transient (5xx) failure', async () => {
    const r = rec('c1');
    await enqueueForward(r);
    const sends: number[] = [];
    await drainForwardQueue(deps({
      send: async () => { sends.push(1); return { ok: false, status: 502 }; },
    }), 1_000);
    expect(forwardQueueSize()).toBe(1);
    // Inside the retry window — no second attempt.
    await drainForwardQueue(deps({
      send: async () => { sends.push(1); return { ok: false }; },
    }), 30_000);
    expect(sends).toHaveLength(1);
    // Past the window — retried, still queued.
    await drainForwardQueue(deps({
      send: async () => { sends.push(1); return { ok: false, status: 503 }; },
    }), 100_000);
    expect(sends).toHaveLength(2);
    expect(forwardQueueSize()).toBe(1);
  });

  it('drops on a non-retryable (4xx) relay answer', async () => {
    await enqueueForward(rec('c2'));
    await drainForwardQueue(deps({ send: async () => ({ ok: false, status: 403 }) }), 1_000);
    expect(forwardQueueSize()).toBe(0);
  });

  it('drops when the local verdict is permanently rejected', async () => {
    await enqueueForward(rec('c3'));
    await drainForwardQueue(deps({
      validate: async () => ({ ok: false, retry: false }),
      send: async () => ({ ok: true }),
    }), 1_000);
    expect(forwardQueueSize()).toBe(0);
  });

  it('keeps retryable local verdicts queued', async () => {
    await enqueueForward(rec('c4'));
    let sent = 0;
    await drainForwardQueue(deps({
      validate: async () => ({ ok: false, retry: true }),
      send: async () => { sent++; return { ok: false, status: 500 }; },
    }), 1_000);
    expect(sent).toBe(1);
    expect(forwardQueueSize()).toBe(1);
  });

  it('leaves the queue once a peer provably holds the record', async () => {
    await enqueueForward(rec('c5'));
    expect(forwardQueueSize()).toBe(1);
    confirmForwarded('c5');
    expect(forwardQueueSize()).toBe(0);
  });

  it('expires entries older than 7 days', async () => {
    const r = rec('c6');
    await enqueueForward(r);
    const queuedAt = _forwardEntriesForTests()[0]!.queuedAt;
    await drainForwardQueue(deps({
      send: async () => { throw new Error('must not be sent'); },
    }), queuedAt + 8 * 24 * 3600_000);
    expect(forwardQueueSize()).toBe(0);
  });

  it('survives a restart (module state reset, storage kept)', async () => {
    await enqueueForward(rec('c7'));
    _forwardUnloadForTests(); // simulate process restart
    expect(forwardQueueSize()).toBe(0);
    // The next drain reloads from AsyncStorage.
    let sent = 0;
    await drainForwardQueue(deps({ send: async () => { sent++; return { ok: true }; } }), 1_000);
    expect(forwardQueueSize()).toBe(1);
    expect(sent).toBe(1);
  });

  it('dedupes by record cid', async () => {
    await enqueueForward(rec('c8'));
    await enqueueForward(rec('c8'));
    expect(forwardQueueSize()).toBe(1);
  });
});
