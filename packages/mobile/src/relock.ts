/** Re-lock gate behind AppState: the FIRST transition into any
 *  non-'active' state starts the clock — a screen lock can report
 *  'inactive' and never reach 'background'. Returning to 'active' past
 *  the window locks; the timestamp clears on every activation.
 *
 *  When the native module is present, its `lastBackgroundedAt` (stamped
 *  by the OS lifecycle callback at the moment the activity actually
 *  backgrounds) decides instead: JS AppState events can be buffered
 *  while the runtime is suspended and only flush on resume — a 'background'
 *  event arriving then would stamp the resume time and miss the window.
 *  Each native timestamp is handled at most once (`handledTs`), so a
 *  lock does not re-fire on a later 'active' with the same timestamp;
 *  a new backgrounding stamps a new value. */
type RelockNative = { lastBackgroundedAt(): Promise<number | null> };

export function createRelockGate(
  onLock: () => void,
  windowMs = 5 * 60_000,
  native: RelockNative | null = null,
) {
  let awayAt: number | null = null;
  let handledTs: number | null = null;
  return (state: string, now = Date.now()) => {
    if (state !== 'active' && awayAt === null) awayAt = now;
    if (state === 'active') {
      if (native) {
        void native.lastBackgroundedAt().then((ts) => {
          if (ts === null || ts === handledTs) return;
          handledTs = ts;
          if (Date.now() - ts > windowMs) onLock();
        }).catch(() => { /* module mid-teardown — JS clock below decides */ });
      }
      if (awayAt !== null && now - awayAt > windowMs) onLock();
      awayAt = null;
    }
  };
}
