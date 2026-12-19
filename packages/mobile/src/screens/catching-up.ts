/**
 * Live "Catching up on N answers" watcher (R12): the deferred gpoll
 * queue changes while a screen sits mounted — drains run on every pull
 * and on the foreground transition — but screens only saw the count on
 * mount/tab-switch, so the line lagged or never showed. The node fires
 * onStatusChange on every queue save, so a subscriber can track the
 * drain live: re-read on each notify (debounced, trailing), report the
 * count, and signal progress whenever the count drops so the screen
 * can refresh its results too.
 *
 * Pure module — no React, no node imports; the pieces are injected so
 * the logic is unit-testable with fakes. use-catching-up.ts wires the
 * real getStatus/onStatusChange.
 */
export function watchCatchingUp(opts: {
  read: () => Promise<number>;
  subscribe: (fn: () => void) => () => void;
  onCount: (n: number) => void;
  onProgress: () => void;
  debounceMs?: number;
}): () => void {
  const { read, subscribe, onCount, onProgress } = opts;
  const debounceMs = opts.debounceMs ?? 250;
  let last: number | undefined;
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const apply = (n: number) => {
    if (last !== undefined && n < last) onProgress();
    last = n;
    onCount(n);
  };

  const reread = async () => {
    const g = generation;
    try {
      const n = await read();
      if (g !== generation) return;
      apply(n);
    } catch { /* a failed status read leaves the previous count */ }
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
