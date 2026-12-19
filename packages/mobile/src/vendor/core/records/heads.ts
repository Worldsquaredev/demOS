/**
 * Deterministic head resolution for versioned records.
 * Among the VALID versions of an id, the head is the one no other
 * version names as previousCid or a mergeOf parent. Concurrent heads
 * (several remain) resolve to the greatest (timestamp, cid) pair and
 * report `concurrent: true` so callers can create a merge version.
 */
import type { SignedObject } from '../../hybrid/storage/types';

export function resolveHead<T extends { [k: string]: unknown }>(
  versions: SignedObject<T>[],
): { head?: SignedObject<T>; concurrent: boolean } {
  const named = new Set<string>();
  for (const v of versions) {
    if (v.previousCid) named.add(v.previousCid);
    const mergeOf = (v.data as { mergeOf?: string[] } | undefined)?.mergeOf;
    for (const p of mergeOf ?? []) named.add(p);
  }
  const tips = versions.filter((v) => !named.has(v.cid));
  if (tips.length === 0) return { concurrent: false };
  tips.sort((a, b) => {
    const ta = a.timestamp ?? 0;
    const tb = b.timestamp ?? 0;
    return ta !== tb ? ta - tb : a.cid < b.cid ? -1 : a.cid > b.cid ? 1 : 0;
  });
  return { head: tips[tips.length - 1], concurrent: tips.length > 1 };
}
