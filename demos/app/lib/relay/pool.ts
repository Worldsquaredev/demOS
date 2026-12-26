/**
 * M4b-4 relay node side: the persisted forwarding pool. Each peeled
 * layer lands here (ciphertext only — the pool never holds plaintext
 * payloads) behind a random delay; the flush loop forwards {next,inner}
 * or engine-ingests {deliver} records at the exit.
 *
 * relay-pool.json holds: queued items, the replay-guard set (sha256 of
 * seen ciphertexts, kept 48h), and counters.
 */
import { createHash } from 'crypto';
import type { SignedObject } from '../../../lib/hybrid/storage/types';
import type { OnionMsg } from '../../../lib/core/relay/onion';
import { postOnion, relayKeyFor, nonRetryableOnionStatus } from './client';

const POOL_CAP = 2000;
/** Replay-guard entries kept; past it the oldest is forgotten early. */
export const SEEN_CAP = 20_000;
const REPLAY_TTL = 48 * 3600_000;
const QUEUE_TTL = 7 * 24 * 3600_000; // hard expiry — nothing relays forever
const FORWARD_MAX_ATTEMPTS = 3;
const FORWARD_WINDOW = 10 * 60_000;
const delayMin = () => Number(process.env.DEMOS_RELAY_MIN_DELAY_MS || 5000);
const delayMax = () => Number(process.env.DEMOS_RELAY_MAX_DELAY_MS || 120000);

export interface PoolItem {
  id: string;
  dueAt: number;
  attempts: number;
  next?: { origin: string; did: string };
  inner?: OnionMsg;
  record?: SignedObject<any>;
  /** DID of the peer that POSTed the onion layer — the delivered record's
   *  ingest source for the gpoll verify budget (ADR 046). */
  from?: string;
  /** When the item was queued (ms). Entries older than QUEUE_TTL are
   *  dropped on flush — a layer that never forwards in a week never
   *  will. Items written before the field existed fall back to the
   *  timestamp embedded in the id. */
  queuedAt?: number;
}

interface PoolFile {
  items: PoolItem[];
  seen: Record<string, number>;
  counters: { sent: number; forwarded: number; delivered: number; dropped: number };
}

const state: { loaded: boolean; items: PoolItem[]; seen: Map<string, number>;
  counters: { sent: number; forwarded: number; delivered: number; dropped: number } } =
  (globalThis as any).__demosRelayPool ??= {
    loaded: false, items: [], seen: new Map(),
    counters: { sent: 0, forwarded: 0, delivered: 0, dropped: 0 },
  };

function disk() {
  if (typeof process === 'undefined' || !process.versions?.node) return null;
  const fs = require('fs') as typeof import('fs');
  const path = require('path') as typeof import('path');
  const directory = process.env.DEMOS_DATA_DIR || '.data';
  return { fs, directory, file: path.join(directory, 'relay-pool.json') };
}

function load() {
  if (state.loaded) return;
  state.loaded = true;
  const d = disk();
  if (!d) return;
  try {
    const parsed = JSON.parse(d.fs.readFileSync(d.file, 'utf8')) as PoolFile;
    if (Array.isArray(parsed.items)) state.items = parsed.items;
    for (const [k, t] of Object.entries(parsed.seen ?? {})) state.seen.set(k, t);
    Object.assign(state.counters, parsed.counters ?? {});
  } catch { /* missing/corrupt pool → empty */ }
}

function persist() {
  const d = disk();
  if (!d) return;
  d.fs.mkdirSync(d.directory, { recursive: true });
  const body: PoolFile = {
    items: state.items,
    seen: Object.fromEntries(state.seen),
    counters: { ...state.counters },
  };
  const tmp = `${d.file}.${process.pid}.tmp`;
  d.fs.writeFileSync(tmp, JSON.stringify(body), { mode: 0o600 });
  d.fs.renameSync(tmp, d.file);
}

export function relayCounters() {
  load();
  return { ...state.counters };
}

/** Replay guard: false when this ciphertext was already seen in the
 *  last 48h (or is malformed); marks it seen otherwise. */
export function markSeen(msg: OnionMsg, now = Date.now()): boolean {
  load();
  for (const [k, t] of state.seen) if (now - t > REPLAY_TTL) state.seen.delete(k);
  if (typeof msg?.ct !== 'string') return false;
  const h = createHash('sha256').update(msg.ct).digest('hex');
  if (state.seen.has(h)) return false;
  state.seen.set(h, now);
  if (state.seen.size > SEEN_CAP) state.seen.delete(state.seen.keys().next().value!);
  return true;
}

/** Queue a peeled layer behind a uniform random delay. False when the
 *  pool is full (back-pressure — the origin retries). */
export function enqueue(
  peeled: { next: { origin: string; did: string }; inner: OnionMsg } |
          { record: SignedObject<any> },
  now = Date.now(),
  from?: string,
): boolean {
  load();
  if (state.items.length >= POOL_CAP) return false;
  const span = Math.max(0, delayMax() - delayMin());
  const dueAt = now + delayMin() + Math.floor(Math.random() * (span + 1));
  const id = `${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  state.items.push({ id, dueAt, attempts: 0, from, queuedAt: now, ...peeled });
  persist();
  return true;
}

export function poolSize(): number { load(); return state.items.length; }

/**
 * Flush due items. Forward: POST inner to next.origin with peer-auth;
 * failure retries up to FORWARD_MAX_ATTEMPTS over FORWARD_WINDOW then
 * drops. Deliver: ingest only anon types through the engine path.
 * Counters only — no route/origin/plaintext logging.
 */
export async function flushRelayPool(
  authHeaders: (targetUrl: string) => Promise<Record<string, string>>,
  ingest: (o: SignedObject<any>, from?: string) => Promise<string>,
  now = Date.now(),
): Promise<void> {
  load();
  // Hard expiry first: anything queued for more than QUEUE_TTL leaves
  // without a network touch, due or not.
  for (const item of [...state.items]) {
    const queuedAt = item.queuedAt ??
      Number.parseInt(item.id.split('-')[0], 36);
    if (Number.isFinite(queuedAt) && now - queuedAt > QUEUE_TTL) {
      state.items = state.items.filter((i) => i.id !== item.id);
      state.counters.dropped++;
    }
  }
  const due = state.items.filter((i) => i.dueAt <= now);
  if (!due.length) { persist(); return; }
  for (const item of due) {
    if (item.next && item.inner) {
      // The next hop must prove itself: http(s) origin only, and its
      // /api/relay/key must verify to the did the layer claims. This
      // stops a crafted onion from using us as a blind POST cannon at
      // arbitrary (incl. LAN) URLs carrying our peer-auth headers.
      let protocol;
      try { protocol = new URL(item.next.origin).protocol; } catch {}
      const validOrigin = protocol === 'http:' || protocol === 'https:';
      const key = validOrigin ? await relayKeyFor(item.next.origin) : null;
      if (!validOrigin || (key && key.did.toLowerCase() !== item.next.did.toLowerCase())) {
        state.items = state.items.filter((i) => i.id !== item.id);
        state.counters.dropped++;
        continue;
      }
      let res = { ok: false } as { ok: boolean; status?: number };
      if (key) {
        const headers = await authHeaders(`${item.next.origin}/api/relay/onion`).catch(() => ({}));
        res = await postOnion(item.next.origin, item.inner, headers);
      }
      if (res.ok) {
        state.items = state.items.filter((i) => i.id !== item.id);
        state.counters.forwarded++;
      } else if (nonRetryableOnionStatus(res.status)) {
        // The next hop rejected the layer itself (bad/expired/oversize)
        // — the same answer comes back every retry, so drop it now.
        state.items = state.items.filter((i) => i.id !== item.id);
        state.counters.dropped++;
      } else {
        item.attempts++;
        const firstDue = item.dueAt - delayMin();
        if (item.attempts >= FORWARD_MAX_ATTEMPTS || now - firstDue > FORWARD_WINDOW) {
          state.items = state.items.filter((i) => i.id !== item.id);
          state.counters.dropped++;
        } else {
          item.dueAt = now + Math.min(FORWARD_WINDOW / FORWARD_MAX_ATTEMPTS,
            delayMin() + Math.floor(Math.random() * 10_000));
        }
      }
    } else if (item.record) {
      const t = item.record?.data?.type;
      if (t === 'anon-ballot' || t === 'anon-reveal' || t === 'gpoll-answer') {
        const r = await ingest(item.record, item.from).catch(() => 'error');
        if (r === 'stored' || r === 'duplicate' || r === 'merged' || r === 'pending') {
          state.counters.delivered++;
        } else {
          state.counters.dropped++;
        }
      } else {
        state.counters.dropped++;
      }
      state.items = state.items.filter((i) => i.id !== item.id);
    } else {
      state.items = state.items.filter((i) => i.id !== item.id);
      state.counters.dropped++;
    }
  }
  persist();
}

/** Voter side counter — a successfully POSTed first hop. */
export function countSent(): void { load(); state.counters.sent++; persist(); }
