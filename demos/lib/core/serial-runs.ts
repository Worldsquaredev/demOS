/**
 * One run at a time; while a run is going, at most one more waits per key.
 * The voting duty used `inflight = inflight.then(run)` with a `finally`
 * that cleared `inflight` when the FIRST run ended, so a call arriving
 * then started a second run beside the queued one. On the lab phone a
 * duty run took 2 to 3 minutes and was requested every 15 to 60 s: runs
 * overlapped and the app never went idle.
 */
export type SerialRunner = ((key: string, fn: () => Promise<void>) => Promise<void>) & {
  /** Settles (never rejects) once every running and queued run is done. */
  idle(): Promise<void>;
};

export function serialRunner(): SerialRunner {
  let tail: Promise<void> = Promise.resolve();
  const queued = new Map<string, Promise<void>>();
  const run = ((key: string, fn: () => Promise<void>) => {
    const waiting = queued.get(key);
    if (waiting) return waiting;
    const next = tail.catch(() => {}).then(() => {
      queued.delete(key);
      return fn();
    });
    queued.set(key, next);
    tail = next;
    return next;
  }) as SerialRunner;
  run.idle = async () => {
    // A run queued while waiting extends the tail: wait until it is stable.
    for (let seen: Promise<void> | null = null; seen !== tail;) {
      seen = tail;
      await seen.catch(() => {});
    }
  };
  return run;
}
