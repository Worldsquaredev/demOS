/**
 * Revision-gated refresh (owner request): the node notifies after every
 * pull — even ones that delivered nothing — so screens reloaded on each
 * notify spun their refresh state about every 5 s. The record store
 * exposes a revision that only moves when data actually lands; this
 * watcher polls it on each notify (debounced, trailing) and calls
 * onChange only when the revision differs from the last seen value.
 *
 * Pure module — no React, no node imports; pieces are injected so the
 * logic is unit-testable with fakes. home.tsx wires the real
 * getStatus/onStatusChange.
 */
export function watchRevision(opts: {
  read: () => Promise<number>;
  subscribe: (fn: () => void) => () => void;
  onChange: () => void;
  debounceMs?: number;
}): () => void {
  const { read, subscribe, onChange } = opts;
  const debounceMs = opts.debounceMs ?? 1_000;
  let last: number | undefined;
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const reread = async () => {
    const g = generation;
    try {
      const n = await read();
      if (g !== generation) return;          // torn down while in flight
      if (last === undefined) { last = n; return; }  // baseline, not a change
      if (n !== last) { last = n; onChange(); }
    } catch { /* a failed status read leaves the previous baseline */ }
  };

  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; void reread(); }, debounceMs);
  };

  void reread();
  const unsubscribe = subscribe(schedule);

  return () => {
    generation++;
    if (timer) { clearTimeout(timer); timer = null; }
    unsubscribe();
  };
}
