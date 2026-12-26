/**
 * ADR 039: the phone is a relay hop. JS half of the native RelayServer
 * (port 43183): peer-auth verification identical to the desktop onion
 * route (the signed target is reconstructed as `http://<Host>/path` —
 * exactly what postOnion/peerAuthHeaders sign), a per-DID 120/h limit,
 * a replay guard before peeling, one layer peeled with the device key,
 * and a random-delay forwarding pool modelled on the desktop pool.ts.
 * Delivered records ingest with {source, inbound:true} so the shared
 * inbound gpoll budget applies. Nothing about routes or payloads is
 * logged.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { EventEmitter, requireOptionalNativeModule } from 'expo-modules-core';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import {
  peelOnion, relayPubKey, MAX_WIRE_BYTES, type OnionMsg,
} from '../vendor/core/relay/onion';
import { verifyPeerSignature } from '../vendor/core/records/peer-auth';
import { signResponse, RESPONSE_DID_HEADER, RESPONSE_PROOF_HEADER } from '../vendor/core/records/dht';
import type { SignedObject } from '../vendor/hybrid/storage/types';
import { createRateLimiter } from '../vendor/core/relay/rate-limit';
import { relayKeyFor, postOnion, nonRetryableOnionStatus } from './relay';
import { mobileDataBlocked, MobileDataOffError } from './deadlines';

type NativeModule = {
  startRelay(): Promise<boolean>;
  stopRelay(): Promise<void>;
  relayRunning(): Promise<boolean>;
  respondRelay(id: string, status: number, bodyJson: string, headersJson?: string): Promise<void>;
};
const native = requireOptionalNativeModule<NativeModule>('DemosBackgroundSync');

export interface RelayRequestEvent {
  id: string; method: string; path: string; host: string | null;
  did: string | null; ts: string | null; sig: string | null;
  body: string; remoteAddress: string;
  /** x-demos-peer-contacts header (peer exchange with contacts). */
  contacts?: string | null;
  /** x-demos-response-challenge: the requester asks this phone to sign its answer. */
  challenge?: string | null;
}
/** `text` (when set) is the exact body sent; `headers` carry a response proof. */
export interface RelayReply { status: number; body: unknown; text?: string; headers?: Record<string, string> }

/** Per-peer-DID sliding-window limit: 120 messages/hour (same as the
 *  desktop route). */
const limiter = createRateLimiter(120, 3600_000);
const rateLimited = (did: string) => limiter.limited(did);
export const _rateReset = () => { limiter.reset(); syncLimiter.reset(); };
/** Sync requests: a pull pass reads several pages and pushes a batch. */
const syncLimiter = createRateLimiter(600, 600_000);
/** Test-only: probe the limiter and its map size (JEST_WORKER_ID). */
export function _rateForTests(did: string, now?: number): boolean {
  if (!process.env.JEST_WORKER_ID) return false;
  return limiter.limited(did, now);
}
export const _rateMapSize = () => limiter.size();

/* ---------------- forwarding pool (persisted, AsyncStorage) --------- */

const POOL_CAP = 2000;
/** Replay-guard entries kept; past it the oldest is forgotten early. */
export const SEEN_CAP = 20_000;
const REPLAY_TTL = 48 * 3600_000;
const QUEUE_TTL = 7 * 24 * 3600_000; // hard expiry — nothing relays forever
const FORWARD_MAX_ATTEMPTS = 3;
const FORWARD_WINDOW = 10 * 60_000;
const POOL_STORAGE_KEY = 'demos.node.v2.relay-pool';
let delayMin = 5_000;
let delayMax = 120_000;
/** Test-only delay overrides (JEST_WORKER_ID required). */
export function setPoolDelayForTests(min: number, max: number): void {
  if (!process.env.JEST_WORKER_ID) return;
  delayMin = min; delayMax = max;
}

interface PoolItem {
  id: string; dueAt: number; attempts: number;
  next?: { origin: string; did: string }; inner?: OnionMsg;
  record?: SignedObject<any>; from?: string;
  /** When the item was queued (ms). Entries older than QUEUE_TTL are
   *  dropped on flush — a layer that never forwards in a week never
   *  will. */
  queuedAt?: number;
}
interface PoolFile {
  items: PoolItem[]; seen: Record<string, number>;
  counters: { sent: number; forwarded: number; delivered: number; dropped: number };
}
const state: { loaded: boolean; items: PoolItem[]; seen: Map<string, number>;
  counters: PoolFile['counters'] } =
  (globalThis as any).__demosMobileRelayPool ??= {
    loaded: false, items: [], seen: new Map(),
    counters: { sent: 0, forwarded: 0, delivered: 0, dropped: 0 },
  };
const seen = state.seen;
const poolItems = state.items;
const counters = state.counters;

/** One-shot restore from AsyncStorage — queued onions and the replay
 *  set survive an app restart exactly like the desktop relay-pool.json. */
async function loadOnce(): Promise<void> {
  if (state.loaded) return;
  state.loaded = true;
  try {
    const raw = await AsyncStorage.getItem(POOL_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as PoolFile;
    if (Array.isArray(parsed.items)) poolItems.push(...parsed.items);
    for (const [k, t] of Object.entries(parsed.seen ?? {})) seen.set(k, t);
    Object.assign(counters, parsed.counters ?? {});
  } catch { /* missing/corrupt pool → empty */ }
}

function persist(): void {
  const body: PoolFile = {
    items: poolItems, seen: Object.fromEntries(seen), counters: { ...counters },
  };
  AsyncStorage.setItem(POOL_STORAGE_KEY, JSON.stringify(body)).catch(() => {});
}

export const relayCounters = () => ({ ...counters });
export const poolSize = () => poolItems.length;
export const _poolItemsForTests = (): readonly PoolItem[] => poolItems;
export function _pushPoolItemForTests(item: Omit<PoolItem, 'id' | 'attempts'>): void {
  if (!process.env.JEST_WORKER_ID) return;
  poolItems.push({ id: `test-${poolItems.length}`, attempts: 0, ...item });
  persist();
}
export function _poolReset(): void {
  seen.clear(); poolItems.length = 0; state.loaded = true;
  Object.keys(counters).forEach((k) => { (counters as any)[k] = 0; });
  AsyncStorage.removeItem(POOL_STORAGE_KEY).catch(() => {});
}
/** Test-only: forget the loaded flag so the next op re-reads storage. */
export function _poolUnloadForTests(): void {
  if (!process.env.JEST_WORKER_ID) return;
  seen.clear(); poolItems.length = 0; state.loaded = false;
}

/** Replay guard: false when this ciphertext was seen in the last 48h. */
export function markSeen(msg: OnionMsg, now = Date.now()): boolean {
  for (const [k, t] of seen) if (now - t > REPLAY_TTL) seen.delete(k);
  if (typeof msg?.ct !== 'string') return false;
  const h = bytesToHex(sha256(utf8ToBytes(msg.ct)));
  if (seen.has(h)) return false;
  seen.set(h, now);
  if (seen.size > SEEN_CAP) seen.delete(seen.keys().next().value!);
  persist();
  return true;
}

function enqueue(
  peeled: { next: { origin: string; did: string }; inner: OnionMsg } |
          { record: SignedObject<any> },
  now = Date.now(), from?: string,
): boolean {
  if (poolItems.length >= POOL_CAP) return false;
  const span = Math.max(0, delayMax - delayMin);
  const dueAt = now + delayMin + Math.floor(Math.random() * (span + 1));
  const id = `${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  poolItems.push({ id, dueAt, attempts: 0, from, queuedAt: now, ...peeled });
  persist();
  return true;
}

/**
 * Flush due items. Forward: POST inner to next.origin with peer-auth
 * (the next hop must prove itself via /api/relay/key first — same
 * anti-blind-POST rule as the desktop pool). Deliver: ingest only anon
 * types, charging the inbound gpoll budget.
 */
export async function flushRelayPool(
  authHeaders: (targetUrl: string) => Promise<Record<string, string>>,
  ingest: (o: SignedObject<any>, opts?: { source?: string; inbound?: boolean }) => Promise<string>,
  now = Date.now(),
  onDelivered?: (o: SignedObject<any>) => Promise<void> | void,
): Promise<void> {
  await loadOnce();
  // Mobile-data gate: a blocked round attempts nothing — no attempt
  // counters, no dropped-for-unreachable items.
  if (mobileDataBlocked()) return;
  // Hard expiry first: anything queued for more than QUEUE_TTL leaves
  // without a network touch, due or not.
  for (const item of [...poolItems]) {
    const queuedAt = item.queuedAt ??
      Number.parseInt(item.id.split('-')[0], 36);
    if (Number.isFinite(queuedAt) && now - queuedAt > QUEUE_TTL) {
      poolItems.splice(poolItems.indexOf(item), 1);
      counters.dropped++;
    }
  }
  const due = poolItems.filter((i) => i.dueAt <= now);
  for (const item of due) {
    // Re-check per item: the network can switch to cellular mid-round.
    if (mobileDataBlocked()) return;
    if (item.next && item.inner) {
      let protocol;
      try { protocol = new URL(item.next.origin).protocol; } catch {}
      const validOrigin = protocol === 'http:' || protocol === 'https:';
      let key: Awaited<ReturnType<typeof relayKeyFor>> = null;
      try {
        if (validOrigin) key = await relayKeyFor(item.next.origin);
      } catch (e) {
        if (e instanceof MobileDataOffError) return;
      }
      if (!validOrigin || (key && key.did.toLowerCase() !== item.next.did.toLowerCase())) {
        poolItems.splice(poolItems.indexOf(item), 1);
        counters.dropped++;
        continue;
      }
      let res = { ok: false } as { ok: boolean; status?: number };
      if (key) {
        const headers = await authHeaders(`${item.next.origin}/api/relay/onion`).catch(() => ({}));
        try { res = await postOnion(item.next.origin, item.inner, headers); }
        catch (e) { if (e instanceof MobileDataOffError) return; throw e; }
      }
      if (res.ok) {
        poolItems.splice(poolItems.indexOf(item), 1);
        counters.forwarded++;
      } else if (nonRetryableOnionStatus(res.status)) {
        // The next hop rejected the layer itself (bad/expired/oversize)
        // — the same answer comes back every retry, so drop it now.
        poolItems.splice(poolItems.indexOf(item), 1);
        counters.dropped++;
      } else {
        item.attempts++;
        const firstDue = item.dueAt - delayMin;
        if (item.attempts >= FORWARD_MAX_ATTEMPTS || now - firstDue > FORWARD_WINDOW) {
          poolItems.splice(poolItems.indexOf(item), 1);
          counters.dropped++;
        } else {
          item.dueAt = now + Math.min(FORWARD_WINDOW / FORWARD_MAX_ATTEMPTS,
            delayMin + Math.floor(Math.random() * 10_000));
        }
      }
    } else if (item.record) {
      const t = item.record?.data?.type;
      if (t === 'anon-ballot' || t === 'anon-reveal' || t === 'gpoll-answer') {
        const r = await ingest(item.record, { source: item.from, inbound: true })
          .catch(() => 'error');
        if (r === 'stored' || r === 'duplicate' || r === 'merged' || r === 'pending') {
          counters.delivered++;
          // First-time-seen deliveries keep moving: a phone is never
          // pulled, so a record that only lands here is stranded.
          if (r === 'stored' || r === 'merged') {
            await Promise.resolve(onDelivered?.(item.record)).catch(() => undefined);
          }
        } else counters.dropped++;
      } else counters.dropped++;
      const i = poolItems.indexOf(item);
      if (i >= 0) poolItems.splice(i, 1);
    } else {
      const i = poolItems.indexOf(item);
      if (i >= 0) poolItems.splice(i, 1);
      counters.dropped++;
    }
  }
  persist();
}

/* ---------------- request handling ---------------------------------- */

export interface RelayHandlerDeps {
  /** Device identity while unlocked; null when locked (503). */
  identity(): { privateKey: string; did: string } | null;
  authHeaders: (targetUrl: string) => Promise<Record<string, string>>;
  ingest: (o: SignedObject<any>, opts?: { source?: string; inbound?: boolean }) => Promise<string>;
  /** Called for each newly stored delivery: the phone re-shares it
   *  (push or a fresh onion) since nothing can pull from a phone. */
  delivered?: (o: SignedObject<any>) => Promise<void> | void;
  /** ADR 085: the account-free network key; requests that reached this
   *  phone through its onion address are answered with it. */
  networkIdentity?: () => Promise<{ privateKey: string; did: string }>;
  /** Group invites: a join request for a link this phone made. */
  invites?: (body: unknown) => Promise<unknown>;
  /** ADR 084: this phone serves sync like a desktop (over Tor and the LAN). */
  sync?: {
    page(afterSeq: number, limit: number): Promise<unknown>;
    receive(objects: unknown[], source: string): Promise<unknown>;
    peers(withContacts: boolean): Promise<unknown>;
  };
}

const viaTor = (ev: RelayRequestEvent) => /^[a-z2-7]{56}\.onion$/i.test(ev.host ?? '');

/** Over Tor the network key answers; on the LAN the device identity. */
async function identityFor(ev: RelayRequestEvent, deps: RelayHandlerDeps) {
  if (viaTor(ev) && deps.networkIdentity) return deps.networkIdentity().catch(() => null);
  return deps.identity();
}

/** Sync endpoints the phone answers (ADR 084). Peer-authenticated like the
 *  desktop's: the sender signed `http://<Host><path>` without the query. */
/** POST /api/invite/request: peer-authenticated (over Tor, the asker's
 *  network key); rate-limited per asker like sync. */
async function handleInviteRequest(
  ev: RelayRequestEvent, deps: RelayHandlerDeps, now: number,
): Promise<RelayReply | null> {
  if (ev.method !== 'POST' || ev.path !== '/api/invite/request' || !deps.invites) return null;
  if (!ev.host) return { status: 400, body: { error: 'Missing host' } };
  const recovered = await verifyPeerSignature(ev.did ?? '', Number(ev.ts ?? ''), ev.sig ?? '',
    `http://${ev.host}/api/invite/request`, now);
  if (!recovered || !ev.did || ev.did.toLowerCase() !== recovered) {
    return { status: 401, body: { error: 'Peer authentication failed' } };
  }
  if (syncLimiter.limited(ev.did.toLowerCase())) return { status: 429, body: { error: 'Rate limited' } };
  if ((ev.body ?? '').length > 4096) return { status: 413, body: { error: 'Too large' } };
  let parsed: unknown;
  try { parsed = JSON.parse(ev.body ?? ''); } catch { return { status: 400, body: { error: 'Malformed body' } }; }
  return { status: 200, body: await deps.invites(parsed) };
}

async function handleSyncRequest(
  ev: RelayRequestEvent, deps: RelayHandlerDeps, now: number,
): Promise<RelayReply | null> {
  const url = (() => { try { return new URL(ev.path, 'http://phone.invalid'); } catch { return null; } })();
  if (!url || !deps.sync) return null;
  const route = `${ev.method} ${url.pathname}`;
  if (route !== 'GET /api/storage/sync' && route !== 'POST /api/storage/sync' && route !== 'GET /api/storage/peers') return null;
  if (!ev.host) return { status: 400, body: { error: 'Missing host' } };
  const recovered = await verifyPeerSignature(ev.did ?? '', Number(ev.ts ?? ''), ev.sig ?? '',
    `http://${ev.host}${url.pathname}`, now);
  if (!recovered || !ev.did || ev.did.toLowerCase() !== recovered) {
    return { status: 401, body: { error: 'Peer authentication failed' } };
  }
  if (syncLimiter.limited(ev.did.toLowerCase())) return { status: 429, body: { error: 'Rate limited' } };
  if (route === 'GET /api/storage/peers') {
    return { status: 200, body: await deps.sync.peers(ev.contacts === '1') };
  }
  if (route === 'GET /api/storage/sync') {
    const after = Number(url.searchParams.get('afterSeq') ?? '0');
    const limit = Math.min(Math.max(1, Number(url.searchParams.get('limit') ?? '200') || 200), 200);
    if (!Number.isFinite(after) || after < 0) return { status: 400, body: { error: 'Invalid sync cursor' } };
    const page = await deps.sync.page(after, limit);
    // A puller may ask this device to prove who answered: sign the exact
    // URL it dialled, its fresh challenge and this body (dht.ts format).
    const id = await identityFor(ev, deps);
    if (ev.challenge && /^[0-9a-f]{32}$/.test(ev.challenge) && id) {
      const text = JSON.stringify(page);
      const key = id.privateKey.startsWith('0x') ? id.privateKey : `0x${id.privateKey}`;
      const { did, proof } = await signResponse(key, `http://${ev.host}${ev.path}`, ev.challenge, text);
      return { status: 200, body: page, text, headers: { [RESPONSE_DID_HEADER]: did, [RESPONSE_PROOF_HEADER]: proof } };
    }
    return { status: 200, body: page };
  }
  let parsed: { objects?: unknown };
  try { parsed = JSON.parse(ev.body ?? ''); } catch { return { status: 400, body: { error: 'Malformed body' } }; }
  if (!Array.isArray(parsed.objects) || parsed.objects.length > 200) {
    return { status: 400, body: { error: 'Expected objects' } };
  }
  return { status: 200, body: await deps.sync.receive(parsed.objects, ev.did.toLowerCase()) };
}

/** Handle one forwarded HTTP request → the status/JSON body the native
 *  server writes back. Exported for tests; the native path wraps it in
 *  respondRelay. */
export async function handleRelayRequest(
  ev: RelayRequestEvent, deps: RelayHandlerDeps, now = Date.now(),
): Promise<RelayReply> {
  await loadOnce();
  const invite = await handleInviteRequest(ev, deps, now);
  if (invite) return invite;
  const sync = await handleSyncRequest(ev, deps, now);
  if (sync) return sync;
  if (ev.method === 'GET' && ev.path === '/api/relay/key') {
    const id = await identityFor(ev, deps);
    if (!id) return { status: 503, body: { error: 'No relay key' } };
    return { status: 200, body: { did: id.did, publicKey: relayPubKey(id.privateKey) } };
  }
  if (ev.method !== 'POST' || ev.path !== '/api/relay/onion' || !ev.host) {
    return { status: 404, body: { error: 'not-found' } };
  }  // Peer-auth: the sender signed `http://<Host>/api/relay/onion` —
  // reconstruct exactly that target, the same way postOnion +
  // peerAuthHeaders form it on both platforms.
  const ts = Number(ev.ts ?? '');
  const recovered = await verifyPeerSignature(
    ev.did ?? '', ts, ev.sig ?? '', `http://${ev.host}${ev.path}`, now);
  if (!recovered || !ev.did || ev.did.toLowerCase() !== recovered) {
    return { status: 401, body: { error: 'Peer authentication failed' } };
  }
  if ((ev.body ?? '').length > MAX_WIRE_BYTES) {
    return { status: 413, body: { error: 'Message too large' } };
  }
  if (rateLimited(ev.did)) return { status: 429, body: { error: 'Rate limited' } };
  let msg: OnionMsg;
  try { msg = JSON.parse(ev.body); }
  catch { return { status: 400, body: { error: 'Malformed body' } }; }
  const id = await identityFor(ev, deps);
  if (!id) return { status: 503, body: { error: 'No relay key' } };
  if (!markSeen(msg, now)) return { status: 409, body: { error: 'Replay' } };
  let peeled;
  try { peeled = peelOnion(msg, id.privateKey, now); }
  catch (e) {
    const reason = (e as Error)?.message === 'expired-layer' ? 'expired' : 'bad-layer';
    return { status: 400, body: { error: reason } };
  }
  const item = 'deliver' in peeled
    ? { record: peeled.deliver }
    : { next: peeled.next, inner: peeled.inner };
  if (!enqueue(item, now, ev.did)) {
    return { status: 503, body: { error: 'Pool full' } };
  }
  return { status: 200, body: { queued: true, relay: relayCounters() } };
}

/* ---------------- lifecycle ------------------------------------------ */

let emitterSub: { remove(): void } | null = null;
let flushTimer: ReturnType<typeof setInterval> | null = null;
let deps: RelayHandlerDeps | null = null;
let flushing = false;

/** Flush with the deps captured at startRelay — the 10 s timer and the
 *  15 s service tick both call this; overlapping flushes are skipped. */
export async function flushRelayPoolNow(): Promise<void> {
  if (!deps || flushing) return;
  flushing = true;
  try { await flushRelayPool(deps.authHeaders, deps.ingest, Date.now(), deps.delivered); }
  catch { /* next tick */ }
  finally { flushing = false; }
}

export function relayRunning(): boolean { return emitterSub !== null; }

/** Start listening (native server + event subscription + pool flush).
 *  Idempotent. The pool flush runs every 10 s while the relay lives. */
export async function startRelay(d: RelayHandlerDeps): Promise<boolean> {
  if (!native) return false;
  deps = d;
  if (!emitterSub) {
    const emitter = (new EventEmitter(native as never)) as unknown as {
      addListener(e: string, f: (ev: RelayRequestEvent) => void): { remove(): void };
    };
    emitterSub = emitter.addListener('onRelayRequest', (ev: RelayRequestEvent) => {
      void handleRelayRequest(ev, deps!).then((r) =>
        native.respondRelay(ev.id, r.status, r.text ?? JSON.stringify(r.body), JSON.stringify(r.headers ?? {})))
        .catch(() => { /* connection already gone */ });
    });
  }
  let ok = false;
  try { ok = await native.startRelay(); } catch { ok = false; }
  if (!ok) return false;
  if (!flushTimer) {
    flushTimer = setInterval(() => { void flushRelayPoolNow(); }, 10_000);
  }
  return true;
}

export async function stopRelay(): Promise<void> {
  emitterSub?.remove(); emitterSub = null;
  if (flushTimer) { clearInterval(flushTimer); flushTimer = null; }
  deps = null;
  try { await native?.stopRelay(); } catch { /* already gone */ }
}
