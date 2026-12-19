/** Deadlines: a fetch hung past its deadline is abortable by the
 *  native-tick sweep even when JS timers never fire. */
import { fetchWithDeadline, abortExpiredFetches, _pendingFetchCount } from '../node/deadlines';

const originalFetch = global.fetch;
const originalNow = Date.now;

beforeEach(() => {
  global.fetch = jest.fn((_input, init?: RequestInit) =>
    new Promise((_resolve, reject) => {
      (init?.signal as AbortSignal | undefined)
        ?.addEventListener('abort', () => reject(new Error('aborted')));
    }) as never,
  );
});
afterEach(() => { global.fetch = originalFetch; Date.now = originalNow; });

it('aborts only expired fetches and drops the entry once settled', async () => {
  const p1 = fetchWithDeadline('http://x/1', {}, 10_000);
  const p2 = fetchWithDeadline('http://x/2', {}, 10_000);
  expect(_pendingFetchCount()).toBe(2);

  // Neither expired yet — nothing is swept, both stay pending.
  expect(abortExpiredFetches(Date.now() + 5_000)).toBe(0);
  expect(_pendingFetchCount()).toBe(2);
  let settled = false;
  void Promise.allSettled([p1, p2]).then(() => { settled = true; });
  await Promise.resolve();
  expect(settled).toBe(false);

  // Now past p1's deadline but not p2's? Both share the deadline; use
  // a now between their registration times would be fragile — instead
  // expire both and check count + removal.
  const n = abortExpiredFetches(Date.now() + 10_001);
  expect(n).toBe(2);
  await expect(p1).rejects.toThrow('aborted');
  await expect(p2).rejects.toThrow('aborted');
  // Settled entries are gone (finally also clears their timer).
  for (let i = 0; i < 20 && _pendingFetchCount() > 0; i++) await Promise.resolve();
  expect(_pendingFetchCount()).toBe(0);
  expect(abortExpiredFetches(Date.now() + 100_000)).toBe(0);
});

it('sweep with a fake future clock releases a fetch hung forever', async () => {
  const base = Date.now();
  const p = fetchWithDeadline('http://x/hang', {}, 15_000);
  Date.now = () => base + 15_001;
  expect(abortExpiredFetches()).toBe(1);
  await expect(p).rejects.toThrow('aborted');
});

/** On-device transport: RN's XMLHttpRequest settles synchronously from
 *  native events, so every test here runs with fake timers frozen —
 *  nothing may depend on setTimeout. */
describe('XMLHttpRequest transport', () => {
  class FakeXHR {
    static instances: FakeXHR[] = [];
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    ontimeout: (() => void) | null = null;
    onabort: (() => void) | null = null;
    status = 0;
    responseText = '';
    timeout = 0;
    responseType = '';
    method = '';
    url = '';
    sentBody: unknown = null;
    abortCalls = 0;
    readonly requestHeaders: Record<string, string> = {};
    open(method: string, url: string): void { this.method = method; this.url = url; }
    setRequestHeader(name: string, value: string): void { this.requestHeaders[name] = value; }
    send(body?: unknown): void { this.sentBody = body ?? null; FakeXHR.instances.push(this); }
    abort(): void { this.abortCalls++; }
  }

  const last = (): FakeXHR => FakeXHR.instances[FakeXHR.instances.length - 1];

  beforeEach(() => {
    jest.useFakeTimers(); // frozen — proves no JS timer is involved
    FakeXHR.instances = [];
    (global as Record<string, unknown>).XMLHttpRequest = FakeXHR;
  });
  afterEach(() => {
    delete (global as Record<string, unknown>).XMLHttpRequest;
    jest.useRealTimers();
  });

  it('resolves on onload and json() parses the body', async () => {
    const p = fetchWithDeadline('http://x/ok', {}, 10_000);
    const xhr = last();
    xhr.status = 200;
    xhr.responseText = '{"hello":"world"}';
    xhr.onload!();
    const res = await p;
    expect(res.ok).toBe(true);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ hello: 'world' });
    await expect(res.text()).resolves.toBe('{"hello":"world"}');
    expect(_pendingFetchCount()).toBe(0);
  });

  it('rejects on ontimeout', async () => {
    const p = fetchWithDeadline('http://x/slow', {}, 10_000);
    last().ontimeout!();
    await expect(p).rejects.toThrow('timed out');
    expect(_pendingFetchCount()).toBe(0);
  });

  it('sweep past the deadline rejects and calls xhr.abort, no onabort needed', async () => {
    const p = fetchWithDeadline('http://x/hang', {}, 10_000);
    const xhr = last();
    const n = abortExpiredFetches(Date.now() + 10_001);
    expect(n).toBe(1);
    expect(xhr.abortCalls).toBe(1);
    await expect(p).rejects.toThrow('aborted');
    expect(_pendingFetchCount()).toBe(0);
    // An unexpired entry survives the sweep.
    const q = fetchWithDeadline('http://x/still', {}, 60_000);
    expect(abortExpiredFetches(Date.now() + 10_001)).toBe(0);
    expect(_pendingFetchCount()).toBe(1);
    last().status = 200;
    last().responseText = '{}';
    last().onload!();
    await expect(q).resolves.toBeDefined();
  });

  it('forwards method, headers and body; a 404 gives ok === false', async () => {
    const p = fetchWithDeadline('http://x/miss', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Auth': 'tok' },
      body: '{"a":1}',
    }, 5_000);
    const xhr = last();
    expect(xhr.method).toBe('POST');
    expect(xhr.url).toBe('http://x/miss');
    expect(xhr.requestHeaders).toEqual({ 'Content-Type': 'application/json', 'X-Auth': 'tok' });
    expect(xhr.sentBody).toBe('{"a":1}');
    expect(xhr.timeout).toBe(5_000);
    xhr.status = 404;
    xhr.responseText = '{"error":"nope"}';
    xhr.onload!();
    const res = await p;
    expect(res.ok).toBe(false);
    expect(res.status).toBe(404);
  });
});
