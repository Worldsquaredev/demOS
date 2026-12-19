/**
 * Persisted re-share queue (ADR 075): a record delivered to this phone
 * as the relay's final hop is re-wrapped in a fresh onion and retried
 * with the voting outbox's discipline — lastTriedAt throttle, a
 * non-retryable drop, and a 7-day expiry — until sync proves another
 * node holds it (a pull offering the same cid) or it ages out.
 * Survives app restarts via AsyncStorage, one entry per record cid.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SignedObject } from '../vendor/hybrid/storage/types';
import { nonRetryableOnionStatus } from './relay-verdict';
import { elapsedSince } from '../vendor/core/time';

const FWD_PREFIX = 'demos.node.v2.fwdq:';
const FWD_TTL = 7 * 24 * 3600_000;

export interface ForwardEntry {
  record: SignedObject<any>;
  queuedAt: number;
  lastTriedAt?: number;
  lastCheckedAt?: number;
  attempts: number;
}

export interface ForwardDeps {
  /** Local verdict: a non-retryable rejection can never land — drop. */
  validate: (record: SignedObject<any>) => Promise<{ ok: boolean; retry?: boolean } | null>;
  /** Wrap + POST to the first hop; status separates retryable from final. */
  send: (record: SignedObject<any>) => Promise<{ ok: boolean; status?: number }>;
  /** ms between wire attempts (mirror of the voting outbox throttle). */
  retryMs: () => number;
}

const state: { loaded: boolean; queue: Map<string, ForwardEntry> } =
  (globalThis as any).__demosForwardQueue ??= { loaded: false, queue: new Map() };
const queue = state.queue;

export const forwardQueueSize = () => queue.size;
export const _forwardEntriesForTests = (): readonly ForwardEntry[] => [...queue.values()];

/** Test-only: drop in-memory state so the next op re-reads storage —
 *  simulates a process restart without touching persisted entries. */
export function _forwardUnloadForTests(): void {
  if (!process.env.JEST_WORKER_ID) return;
  queue.clear(); state.loaded = false;
}

export async function _forwardResetForTests(): Promise<void> {
  if (!process.env.JEST_WORKER_ID) return;
  queue.clear(); state.loaded = false;
  try {
    const ks = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(FWD_PREFIX));
    if (ks.length) await AsyncStorage.multiRemove(ks);
  } catch { /* storage unavailable */ }
}

async function loadOnce(): Promise<void> {
  if (state.loaded) return;
  state.loaded = true;
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(FWD_PREFIX));
    for (const [, v] of await AsyncStorage.multiGet(keys)) {
      try {
        const e = JSON.parse(v ?? '') as ForwardEntry;
        if (e?.record?.cid) queue.set(e.record.cid, e);
      } catch { /* corrupt entry → skipped */ }
    }
  } catch { /* storage unavailable → empty queue */ }
}

function persistEntry(e: ForwardEntry): void {
  AsyncStorage.setItem(`${FWD_PREFIX}${e.record.cid}`, JSON.stringify(e)).catch(() => {});
}

function dropEntry(cid: string): void {
  if (queue.delete(cid)) AsyncStorage.removeItem(`${FWD_PREFIX}${cid}`).catch(() => {});
}

/** A pull offered this cid — the peer provably holds it, the relay did
 *  its job. Called from the pull loop's ingest bookkeeping. */
export function confirmForwarded(cid: string): void {
  dropEntry(cid);
}

export async function enqueueForward(record: SignedObject<any>): Promise<void> {
  await loadOnce();
  if (queue.has(record.cid)) return;
  const e: ForwardEntry = { record, queuedAt: Date.now(), attempts: 0 };
  queue.set(record.cid, e);
  persistEntry(e);
}

export async function drainForwardQueue(deps: ForwardDeps, now = Date.now()): Promise<void> {
  await loadOnce();
  for (const e of [...queue.values()]) {
    if (now - e.queuedAt > FWD_TTL) { dropEntry(e.record.cid); continue; }
    const retry = deps.retryMs();
    const due = e.lastTriedAt === undefined || elapsedSince(now, e.lastTriedAt) > retry;
    const checkDue = e.lastCheckedAt === undefined || elapsedSince(now, e.lastCheckedAt) > retry;
    if (!due && !checkDue) continue;
    // Dead on arrival: a non-retryable verdict can never flip — drop it
    // instead of re-relaying forever. Throttled to once per window.
    if (checkDue) {
      e.lastCheckedAt = now;
      persistEntry(e);
      const verdict = await deps.validate(e.record).catch(() => null);
      if (verdict && verdict.ok !== true && verdict.retry !== true) {
        dropEntry(e.record.cid);
        continue;
      }
    }
    if (!due) continue;
    const res = await deps.send(e.record).catch(() => ({ ok: false } as { ok: boolean; status?: number }));
    e.lastTriedAt = now;
    e.attempts++;
    persistEntry(e);
    if (nonRetryableOnionStatus(res.status)) dropEntry(e.record.cid);
  }
}
