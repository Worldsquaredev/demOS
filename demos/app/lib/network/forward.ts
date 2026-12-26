/**
 * Store-and-forward to entry nodes (server only, loaded lazily by the pull
 * loop). A desktop behind a home router can be pulled by devices on its own
 * network, but nobody outside can reach it, so it hands its new records to
 * the entry nodes itself: everything it holds that open sync may serve
 * (public records and sealed envelopes, never private plaintext), in
 * receive order, from a per-entry-node cursor that survives restarts.
 * Records that arrived from that same entry node are not sent back.
 */
import fs from 'fs';
import path from 'path';
import hybridStorage, { type SignedObject } from '../hybrid-storage';
import { servablePage } from '../public-read';

interface Cursor { storeId: string; seq: number }
interface ForwardState {
  cursors: Record<string, Cursor> | null;
  /** cids recently pulled from each entry node (bounded), not echoed back */
  pulledFrom: Map<string, Set<string>>;
  last: Record<string, { at: string; ok: boolean; sent: number; error?: string }>;
}
// Looked up on each use: route bundles load this module separately, and
// all of them must share one S().
const S = (): ForwardState => (globalThis as any).__demosForward ??= { cursors: null, pulledFrom: new Map(), last: {} };

const MAX_BATCH_BYTES = 48 * 1024;
const PAGES_PER_PASS = 4;
const ECHO_MEMORY = 50_000;

const file = () => path.join(process.env.DEMOS_DATA_DIR || '.data', 'forward-cursors.json');

function cursors(): Record<string, Cursor> {
  const state = S();
  if (state.cursors) return state.cursors;
  const loaded: Record<string, Cursor> = {};
  try {
    const parsed = JSON.parse(fs.readFileSync(file(), 'utf8'));
    for (const [origin, c] of Object.entries(parsed ?? {})) {
      const v = c as Partial<Cursor>;
      if (typeof v?.storeId === 'string' && typeof v.seq === 'number' && v.seq >= 0) loaded[origin] = { storeId: v.storeId, seq: v.seq };
    }
  } catch { /* no saved cursors yet */ }
  return state.cursors = loaded;
}

function persist() {
  const target = file();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(S().cursors ?? {}), { mode: 0o600 });
  fs.renameSync(tmp, target);
}

/** Called by the pull loop for each record it stored from an entry node. */
export function notePulledFrom(origin: string, cid: string) {
  let seen = S().pulledFrom.get(origin);
  if (!seen) S().pulledFrom.set(origin, seen = new Set());
  seen.add(cid);
  if (seen.size > ECHO_MEMORY) seen.delete(seen.values().next().value as string);
}

export function forwardStatus() {
  return { ...S().last };
}

/** Split into POST bodies under the transfer limit, keeping order. */
export function batches(objects: SignedObject<unknown>[], maxBytes = MAX_BATCH_BYTES): SignedObject<unknown>[][] {
  const out: SignedObject<unknown>[][] = [];
  let cur: SignedObject<unknown>[] = [];
  let size = 0;
  for (const o of objects) {
    const n = Buffer.byteLength(JSON.stringify(o)) + 1;
    if (cur.length && size + n > maxBytes) { out.push(cur); cur = []; size = 0; }
    cur.push(o);
    size += n;
  }
  if (cur.length) out.push(cur);
  return out;
}

/**
 * Forward everything new to `origin`. Advances the cursor only past what
 * the entry node answered for; a failure leaves it for the next pass.
 */
export async function forwardTo(origin: string, post: typeof fetch = fetch): Promise<number> {
  const all = cursors();
  const storeId = await hybridStorage._impl.storeId();
  let c = all[origin]?.storeId === storeId ? all[origin] : { storeId, seq: 0 };
  let sent = 0;
  try {
    for (let i = 0; i < PAGES_PER_PASS; i++) {
      const page = await servablePage({ afterSeq: c.seq, limit: 200, trusted: false });
      const echo = S().pulledFrom.get(origin);
      const objects = page.data
        .filter((o) => !echo?.has(o.cid))
        .map((o) => { const { recvSeq: _seq, ...rest } = o as SignedObject<unknown> & { recvSeq?: number }; return rest as SignedObject<unknown>; });
      for (const body of batches(objects)) {
        const url = `${origin}/api/storage/sync`;
        const res = await post(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(await hybridStorage.peerAuthHeaders(url)) },
          body: JSON.stringify({ objects: body }),
          signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok) throw new Error(`entry node returned HTTP ${res.status}`);
        sent += body.length;
      }
      c = { storeId, seq: Math.max(c.seq, page.nextSeq) };
      all[origin] = c;
      persist();
      if (page.nextSeq >= page.headSeq || !page.data.length) break;
    }
    S().last[origin] = { at: new Date().toISOString(), ok: true, sent };
  } catch (error) {
    S().last[origin] = { at: new Date().toISOString(), ok: false, sent, error: error instanceof Error ? error.message : String(error) };
  }
  return sent;
}
