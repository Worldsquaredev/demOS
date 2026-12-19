/** Append-only feed merge (owner rule): within one visit a background
 *  revision reload may only append new items at the end — it never
 *  removes, reorders or collapses what is already on screen, so a tile
 *  answered this visit stays until the next mount. Skips apply
 *  immediately (`dismissed` carries the currently-hidden keys).
 *  Cap rule (chosen): appends run only while the visible count is
 *  below the cap, so the list never exceeds it within a visit. */
export function mergeFeed<T extends { key: string }>(
  visible: readonly T[], next: readonly T[],
  opts: { dismissed?: ReadonlySet<string>; cap: number },
): T[] {
  const kept = visible.filter((v) => !opts.dismissed?.has(v.key));
  const have = new Set(kept.map((v) => v.key));
  const room = Math.max(0, opts.cap - kept.length);
  const added = next
    .filter((n) => !have.has(n.key) && !opts.dismissed?.has(n.key))
    .slice(0, room);
  return [...kept, ...added];
}
