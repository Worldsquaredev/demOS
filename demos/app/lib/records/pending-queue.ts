/**
 * Persistent pending queue for records whose verdict was retry:true
 * (missing dependency, unknown sigchain). Parked in <dataDir>/pending.jsonl,
 * capped at 5000, drained after every successful store or ingest.
 *
 * ADR 046: gpoll-answers park in a lane of their own
 * (<dataDir>/pending-gpoll.jsonl, capped at GPOLL_PARKED_MAX) carrying
 * the ingest { source, inbound } for drain-time budgeting. A dedicated
 * lane means a same-seat flood can neither evict general parked records
 * nor multiply LSAG ring verifies: hybrid-storage drains it per
 * (pollId, tag) seat under its keyed lock, best-first.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { SignedObject } from '../../../lib/hybrid/storage/types';
import { validateRecord } from '../../../lib/core/records/engine';
import { serverView } from './server-view';

const MAX = 5000;
/** Parked gpoll-answers cap — a flood beyond it is refused 'peer-budget'
 *  by ingest (transient; pulls re-serve, pushers retry). */
export const GPOLL_PARKED_MAX = 500;

const file = () => path.join(process.env.DEMOS_DATA_DIR || '.data', 'pending.jsonl');
const gpollFile = () => path.join(process.env.DEMOS_DATA_DIR || '.data', 'pending-gpoll.jsonl');

export interface ParkedGpoll {
  obj: SignedObject<any>;
  /** The ingest source — lets the drain charge bad-ring-sig verdicts
   *  and skip over-budget sources without paying a verify. */
  source?: string;
  /** True when the record arrived by push/relay (inbound:* budget). */
  inbound?: boolean;
}

const parked: SignedObject<any>[] = [];
const parkedGpoll: ParkedGpoll[] = [];
let loaded = false;

const isGpollAnswer = (o: SignedObject<any>) =>
  (o?.data as { type?: string } | undefined)?.type === 'gpoll-answer';

const hasSender = (s: unknown): s is string => typeof s === 'string' && s.length > 0;

function load() {
  if (loaded) return;
  loaded = true;
  try {
    const text = fs.readFileSync(file(), 'utf8');
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        const obj = JSON.parse(line) as SignedObject<any>;
        // gpoll-answers parked before the lanes split carry no sender, so a
        // failed check could not be budgeted: drop them. Pull re-serves
        // them and pushers retry, re-parking them with their sender.
        if (!isGpollAnswer(obj)) parked.push(obj);
      } catch { /* skip corrupt lines */ }
    }
  } catch { /* no file yet */ }
  try {
    const text = fs.readFileSync(gpollFile(), 'utf8');
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        const e = JSON.parse(line) as ParkedGpoll;
        // Only wrapped entries with a sender survive; anything else is
        // dropped for the same reason as legacy lines above.
        if (e && typeof e === 'object' && 'obj' in e && isGpollAnswer(e.obj) &&
            hasSender(e.source)) {
          parkedGpoll.push({ obj: e.obj, source: e.source, inbound: e.inbound === true });
        }
      } catch { /* skip corrupt lines */ }
    }
  } catch { /* no file yet */ }
}

function persist() {
  try {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), parked.map((o) => JSON.stringify(o)).join('\n'));
    fs.writeFileSync(gpollFile(), parkedGpoll.map((e) => JSON.stringify(e)).join('\n'));
  } catch { /* best effort */ }
}

/**
 * Park a retry-verdict record. gpoll-answers go to their own lane and
 * keep the ingest { source, inbound }; a full lane returns false so the
 * caller can refuse 'peer-budget' instead of evicting anything.
 */
export function pendingAdd(
  obj: SignedObject<any>,
  opts?: { source?: string; inbound?: boolean },
): boolean {
  load();
  if (isGpollAnswer(obj)) {
    // Every parked answer must name its sender so a failed drain-time
    // ring check is charged to someone; refuse to park otherwise.
    if (!hasSender(opts?.source)) return false;
    if (parkedGpoll.some((e) => e.obj.cid === obj.cid)) return true;
    if (parkedGpoll.length >= GPOLL_PARKED_MAX) return false;
    parkedGpoll.push({ obj, source: opts?.source, inbound: opts?.inbound });
    persist();
    return true;
  }
  // Retryable records are re-served by pull (they stay below the cursor),
  // so a retry-verdict record can arrive many times; keep only one copy.
  if (parked.some((o) => o.cid === obj.cid)) return true;
  if (parked.length >= MAX) parked.shift();
  parked.push(obj);
  persist();
  return true;
}

/**
 * Re-validate everything parked in the GENERAL lane; returns accepted
 * objects (caller puts them — or passes `onAccept`, which is invoked
 * right after each acceptance INSIDE the drain loop). Call after every
 * successful store/ingest. gpoll-answers never pass through here —
 * their lane drains per seat.
 *
 * `onAccept` exists for callers that put accepted records: putting
 * inside the loop (and invalidating the view) lets the NEXT parked
 * record's validation see it — batching all puts to the end lets two
 * raced same-id roots both validate against a view holding neither,
 * and the canonical lowest-cid rule then never sees the clash.
 */
export async function pendingDrain(
  onAccept?: (obj: SignedObject<any>) => Promise<void>,
): Promise<SignedObject<any>[]> {
  load();
  if (parked.length === 0) return [];
  const accepted: SignedObject<any>[] = [];
  const still: SignedObject<any>[] = [];
  let batchUsed = 0;
  for (const o of parked) {
    // Yield in bounded slices — a large parked queue validated in one
    // unbroken run starves the event loop during post-unlock replays.
    if (++batchUsed >= 24) { batchUsed = 0; await new Promise((r) => setImmediate(r)); }
    let v;
    try {
      v = await validateRecord(o, serverView);
    } catch {
      // A throwing validator must not wedge the rest of the queue.
      still.push(o);
      continue;
    }
    if (v.ok) {
      accepted.push(o);
      if (onAccept) await onAccept(o).catch(() => {});
    }
    else if (v.retry) {
      still.push(o);
      if ((o.data as { type?: string })?.type?.startsWith('anon')) {
        console.warn(`[pending] ${o.data.type} still parked: ${v.reason}`);
      }
    }
    // hard rejections are dropped for good
  }
  parked.length = 0;
  parked.push(...still);
  persist();
  return accepted;
}

/** Seat key for a parked gpoll entry — a record without both strings
 *  gets a cid-unique seat so it still drains alone. */
const gpollSeatKey = (e: ParkedGpoll): string => {
  const d = e.obj?.data as { pollId?: unknown; tag?: unknown } | undefined;
  return typeof d?.pollId === 'string' && typeof d?.tag === 'string'
    ? `${d.pollId}|${d.tag}` : `?|${e.obj?.cid}`;
};

/** The distinct `${pollId}|${tag}` seats currently parked. */
export function pendingGpollSeats(): string[] {
  load();
  return [...new Set(parkedGpoll.map(gpollSeatKey))];
}

/**
 * Live entries for one seat — read INSIDE the seat lock so a seat being
 * drained sees what is parked now, not a stale snapshot. Entries stay
 * in the lane (and on disk) while they drain: a crash mid-drain
 * re-drains them, and pendingSize stays truthful while parked.
 */
export function pendingGpollSeat(seat: string): ParkedGpoll[] {
  load();
  return parkedGpoll.filter((e) => gpollSeatKey(e) === seat);
}

/** Remove resolved entries after a drain; still-retryable entries are
 *  simply not listed and stay parked. */
export function pendingGpollDrop(cids: Iterable<string>): void {
  load();
  const drop = new Set(cids);
  const before = parkedGpoll.length;
  for (let i = parkedGpoll.length - 1; i >= 0; i--) {
    if (drop.has(parkedGpoll[i].obj.cid)) parkedGpoll.splice(i, 1);
  }
  if (parkedGpoll.length !== before) persist();
}

export function pendingSize(): number {
  load();
  return parked.length + parkedGpoll.length;
}

/** Test-only reset (JEST_WORKER_ID required): both lanes + both files.
 *  The worker shares DEMOS_DATA_DIR across suites in --runInBand, so a
 *  record parked by an earlier file would otherwise leak into this one. */
export function _resetPendingForTests(): void {
  if (!process.env.JEST_WORKER_ID) return;
  parked.length = 0;
  parkedGpoll.length = 0;
  persist();
}
