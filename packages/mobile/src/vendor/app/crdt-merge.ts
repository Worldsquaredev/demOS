/**
 * CRDT-aware merge helpers for sync ingest.
 *
 * Uses the same last-write-wins semantics as
 * demOS/lib/hybrid/models/crdt/LWWMap/LWWRegister — but applied to whole
 * SignedObjects (which carry a vectorClock) rather than in-memory registers:
 *
 * - Vector-clock domination decides ancestry: a dominated object is stale,
 *   a dominating one supersedes.
 * - Concurrent writes (neither clock dominates) are MERGED instead of
 *   naive last-write-wins-by-timestamp: union of top-level fields, with
 *   conflicts resolved by a deterministic rank (timestamp, then cid) so
 *   every node reaches the same merged result regardless of ingest order.
 * - The merge is recorded as a new object whose vectorClock is the
 *   element-wise max of both parents — it dominates both, so peers that
 *   later receive either parent correctly treat it as stale.
 *
 * Pilot boundary: without per-field causal metadata, merge granularity is
 * top-level keys. Good enough for low-stakes polls; not election-grade.
 */

import type { SignedObject } from '../hybrid/storage/types';

export type ClockRelation = 'dominates' | 'dominated' | 'concurrent' | 'equal';

/** Compare two vector clocks. Missing clocks compare as empty. */
export function compareClocks(
  a?: Record<string, number>,
  b?: Record<string, number>
): ClockRelation {
  const ac = a ?? {};
  const bc = b ?? {};
  let newer = false;
  let older = false;
  for (const k of new Set([...Object.keys(ac), ...Object.keys(bc)])) {
    const av = ac[k] ?? 0;
    const bv = bc[k] ?? 0;
    if (av > bv) newer = true;
    if (av < bv) older = true;
  }
  if (newer && older) return 'concurrent';
  if (newer) return 'dominates';
  if (older) return 'dominated';
  return 'equal';
}

/** Element-wise max — the merged clock dominates both parents. */
export function mergeClocks(
  a?: Record<string, number>,
  b?: Record<string, number>
): Record<string, number> {
  const merged: Record<string, number> = { ...(a ?? {}) };
  for (const [k, v] of Object.entries(b ?? {})) {
    merged[k] = Math.max(merged[k] ?? 0, v);
  }
  return merged;
}

/**
 * Deterministic total order over objects of the same logical id:
 * higher timestamp wins, ties break on cid. Commutative and stable, so
 * all nodes pick the same winner given the same inputs.
 */
export function objectRank(obj: SignedObject<unknown>): [number, string] {
  return [obj.timestamp ?? 0, obj.cid ?? ''];
}

export function pickWinner<T extends SignedObject<unknown>>(a: T, b: T): T {
  const [at, ac] = objectRank(a);
  const [bt, bc] = objectRank(b);
  return bt > at || (bt === at && bc > ac) ? b : a;
}

function fieldsOf(obj: SignedObject<unknown>): Record<string, unknown> {
  return (obj.data ?? {}) as Record<string, unknown>;
}

/**
 * Merge two concurrent versions of the same logical object into a single
 * data payload suitable for a new merge record. Union of top-level keys;
 * conflicting keys resolved by pickWinner. Preserves type/id, records
 * parentage in `mergedFrom`, and keeps the winning author as `authorId`.
 */
export function mergeData(
  a: SignedObject<unknown>,
  b: SignedObject<unknown>
): Record<string, unknown> {
  const winner = pickWinner(a, b);
  const loser = winner === a ? b : a;
  const merged: Record<string, unknown> = { ...fieldsOf(loser), ...fieldsOf(winner) };
  merged.mergedFrom = [a.cid, b.cid].sort();
  return merged;
}

/**
 * Reduce stored versions to one head per logical id: drop any object
 * dominated by another in the group, then break remaining concurrency by
 * rank. Merge records dominate their parents, so they naturally win.
 */
export function pickHeads<T extends SignedObject<unknown>>(
  objects: T[]
): T[] {
  const groups = new Map<string, T[]>();
  const passthrough: T[] = [];
  for (const o of objects) {
    const id = (o.data as { id?: string } | undefined)?.id;
    if (!id) { passthrough.push(o); continue; }
    const key = `${(o.data as { type?: string }).type ?? ''}:${id}`;
    const group = groups.get(key);
    if (group) group.push(o);
    else groups.set(key, [o]);
  }
  const heads: T[] = [...passthrough];
  for (const group of groups.values()) {
    const surviving = group.filter(
      o => !group.some(other => compareClocks(o.vectorClock, other.vectorClock) === 'dominated')
    );
    heads.push(surviving.reduce((best, o) => pickWinner(best, o)));
  }
  return heads;
}
