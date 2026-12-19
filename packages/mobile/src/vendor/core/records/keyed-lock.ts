/**
 * Per-key async mutex. Runs for the same key execute in call order;
 * different keys never wait on each other. The map entry is removed
 * when the last waiter releases so a busy key does not leak memory.
 * Used by ADR 046 to make a gpoll-answer's check-then-store atomic per
 * (pollId, tag): N concurrent valid answers for one seat cost one ring
 * verify and leave exactly one stored record.
 */
export interface KeyedLock {
  run<T>(key: string, fn: () => Promise<T>): Promise<T>;
  /** Tracked keys — test/diagnostic hook. */
  readonly size: number;
}

export function createKeyedLock(): KeyedLock {
  const tails = new Map<string, Promise<unknown>>();
  return {
    get size() {
      return tails.size;
    },
    async run<T>(key: string, fn: () => Promise<T>): Promise<T> {
      const prev = tails.get(key) ?? Promise.resolve();
      let release: () => void = () => {};
      const next = prev.then(() => new Promise<void>((r) => { release = r; }));
      tails.set(key, next);
      await prev;
      try {
        return await fn();
      } finally {
        release();
        // A later run already chained onto `next`; only the tail of the
        // queue may remove the entry.
        if (tails.get(key) === next) tails.delete(key);
      }
    },
  };
}
