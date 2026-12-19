/** Hermes lacks AbortSignal.timeout — and worse, RN's `fetch`
 *  (whatwg-fetch) settles EVERY outcome via `setTimeout(..., 0)`:
 *  load, error, timeout AND abort. RN suspends JS timers while the
 *  device is locked/backgrounded, so under the lock boundary NO fetch
 *  settles at all — a hung fetch wedges the pull loop's `pulling`
 *  flag and even the deadline sweep's abort() can't force a settle.
 *  RN's XMLHttpRequest instead dispatches load/error/timeout/abort
 *  synchronously from native network events, which DO reach JS while
 *  locked (the 15 s `onNodeTick` proves it) — and `xhr.timeout` is
 *  enforced by the native layer, so no JS timer is needed.
 *  So: XHR when available (the device), fetch+AbortController as a
 *  fallback (Jest's node env has no XMLHttpRequest). */

export interface NodeResponse {
  ok: boolean;
  status: number;
  text(): Promise<string>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  json(): Promise<any>;
  headers: { get(name: string): string | null };
}

interface PendingFetch {
  deadline: number;
  /** Aborts the transport AND settles the returned promise — never
   *  rely on an event firing, since nothing here uses JS timers. */
  abort(): void;
}

const pending = new Map<unknown, PendingFetch>();

/** Thrown when a request is suppressed by the "Use mobile data"
 *  preference while the device is on a cellular connection. */
export class MobileDataOffError extends Error {
  constructor() {
    super('Mobile data is off for demOS');
    this.name = 'MobileDataOffError';
  }
}

/** In-memory copy of the demos.network.useMobileData preference so the
 *  gate stays synchronous; seeded at boot and updated by the setter. */
let useMobileData = true;
export function _setUseMobileDataCache(allowed: boolean): void {
  useMobileData = allowed;
}

let networkModules: typeof import('expo-modules-core') | null | undefined;
function networkModule() {
  if (networkModules === undefined) {
    try { networkModules = require('expo-modules-core'); }
    catch { networkModules = null; }
  }
  return networkModules?.requireOptionalNativeModule?.<{
    isOnCellular?(): boolean;
    peerSyncNetwork?(): unknown;
  }>('DemosBackgroundSync');
}

/** Synchronous native check — an old build or Jest has no module and
 *  counts as "not on cellular". Exported so the online-update confirm
 *  dialog can warn before a ~140 MB cellular download. */
export function isOnCellular(): boolean {
  try {
    return networkModule()?.isOnCellular?.() === true;
  } catch { return false; }
}

export type PeerSyncNetwork = 'lan' | 'cellular' | 'offline' | 'unknown';

export function peerSyncNetwork(): PeerSyncNetwork {
  try {
    const native = networkModule();
    const state = native?.peerSyncNetwork?.();
    if (state === 'lan' || state === 'cellular' || state === 'offline') return state;
    return native?.isOnCellular?.() === true ? 'cellular' : 'unknown';
  } catch { return 'unknown'; }
}

/** True when requests must be suppressed: preference off AND cellular. */
export function mobileDataBlocked(): boolean {
  return !useMobileData && isOnCellular();
}

export function fetchWithDeadline(
  url: string, init: RequestInit, timeoutMs: number,
): Promise<NodeResponse> {
  if (mobileDataBlocked()) return Promise.reject(new MobileDataOffError());
  // ADR 084: onion addresses are reached through Tor.
  if (/\.onion(?::\d+)?(?:\/|$)/i.test(url.replace(/^[a-z]+:\/\//i, ''))) {
    // A first connection to an onion service builds Tor circuits (seconds),
    // and the far phone may validate a whole batch before answering.
    // Deferred require: import() is unsupported under Hermes and Jest.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const tor = require('./tor') as typeof import('./tor');
    return tor.torRequest(url, init, Math.max(timeoutMs, 45_000));
  }
  const deadline = Date.now() + timeoutMs;
  if (typeof XMLHttpRequest === 'function') {
    return xhrWithDeadline(url, init, timeoutMs, deadline);
  }
  return fetchFallback(url, init, timeoutMs, deadline);
}

function xhrWithDeadline(
  url: string, init: RequestInit, timeoutMs: number, deadline: number,
): Promise<NodeResponse> {
  return new Promise<NodeResponse>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let settled = false;
    const finish = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      pending.delete(xhr);
      fn();
    };
    pending.set(xhr, {
      deadline,
      abort() {
        finish(() => {
          try { xhr.abort(); } catch { /* transport already gone */ }
          reject(new Error(`Request aborted after deadline: ${url}`));
        });
      },
    });
    xhr.onload = () => finish(() => {
      const body = xhr.responseText ?? '';
      resolve({
        ok: xhr.status >= 200 && xhr.status < 300,
        status: xhr.status,
        text: () => Promise.resolve(body),
        headers: { get: (name: string) => xhr.getResponseHeader(name) },
        // Deferred so a non-JSON body rejects like Response.json() rather
        // than throwing synchronously out of json().
        json: () => Promise.resolve().then(() => JSON.parse(body)),
      });
    });
    xhr.onerror = () => finish(() =>
      reject(new Error(`Network request failed: ${url}`)));
    xhr.ontimeout = () => finish(() =>
      reject(new Error(`Request timed out after ${timeoutMs}ms: ${url}`)));
    xhr.onabort = () => finish(() =>
      reject(new Error(`Request aborted: ${url}`)));
    try {
      xhr.open(init.method ?? 'GET', url);
      xhr.responseType = 'text';
      xhr.timeout = timeoutMs;
      if (init.headers) {
        for (const [name, value] of
          Object.entries(init.headers as Record<string, string>)) {
          xhr.setRequestHeader(name, value);
        }
      }
      xhr.send((init.body as string | null | undefined) ?? null);
    } catch (error) {
      finish(() => reject(error instanceof Error ? error : new Error(String(error))));
    }
  });
}

function fetchFallback(
  url: string, init: RequestInit, timeoutMs: number, deadline: number,
): Promise<NodeResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  pending.set(controller, { deadline, abort: () => controller.abort() });
  return fetch(url, { ...init, signal: controller.signal })
    .then(res => ({
      ok: res.ok,
      status: res.status,
      text: () => res.text(),
      json: () => res.json(),
      headers: { get: (name: string) => res.headers?.get?.(name) ?? null },
    }))
    .finally(() => {
      clearTimeout(timer);
      pending.delete(controller);
    });
}

/** Abort every registered fetch whose deadline passed. Returns the
 *  number aborted. Called from the native tick before new work. */
export function abortExpiredFetches(now = Date.now()): number {
  let aborted = 0;
  for (const [key, entry] of pending) {
    if (entry.deadline > now) continue;
    pending.delete(key);
    entry.abort();
    aborted++;
  }
  return aborted;
}

/** Test-only: how many fetches are registered. */
export function _pendingFetchCount(): number {
  return pending.size;
}
