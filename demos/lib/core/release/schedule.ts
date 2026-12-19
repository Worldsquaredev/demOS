/**
 * The automatic online-update schedule shared by both apps (M7d+):
 * one check per local 09:00 slot — a missed slot runs as soon as the
 * app next gets a chance — plus separate retry cadences so an
 * unreachable check does not eat the day's slot and a failed download
 * does not retry on every tick.
 *
 * demos/app/desktop/update-schedule.cjs is the CommonJS twin (the
 * desktop node can't import the TS); schedule.test.ts asserts they agree.
 */
export const AUTO_CHECK_HOUR = 9;
export const CHECK_RETRY_MS = 30 * 60 * 1000;      // unreachable / transport error
export const DOWNLOAD_RETRY_MS = 60 * 60 * 1000;   // failed or mismatched download
/** A stamp further in the future than this means the clock ran ahead and
 *  was corrected (ADR 057 follow-up): treat it as stale, never as recent. */
export const CLOCK_SLACK_MS = 5 * 60 * 1000;

/** Most recent local 09:00 at or before `now` (local calendar arithmetic, so DST days work). */
export function latestCheckSlot(now: Date): Date {
  const slot = new Date(now.getFullYear(), now.getMonth(), now.getDate(), AUTO_CHECK_HOUR, 0, 0, 0);
  if (slot.getTime() <= now.getTime()) return slot;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, AUTO_CHECK_HOUR, 0, 0, 0);
}

/** True when no successful automatic check happened since latestCheckSlot(now). null/invalid last => true (first run). */
export function autoCheckDue(now: Date, lastAutoCheckAt: string | number | null | undefined): boolean {
  const last = typeof lastAutoCheckAt === 'number'
    ? lastAutoCheckAt
    : lastAutoCheckAt ? Date.parse(lastAutoCheckAt) : NaN;
  if (!Number.isFinite(last)) return true;
  if (last > now.getTime() + CLOCK_SLACK_MS) return true;
  return last < latestCheckSlot(now).getTime();
}

const stampMs = (v: string | number | null | undefined): number =>
  typeof v === 'number' ? v : v ? Date.parse(v) : NaN;

/** True when `gapMs` has passed since `since` — or `since` is unset,
 *  invalid, or in the future beyond CLOCK_SLACK_MS (a rolled-back clock). */
export function retryElapsed(now: Date, since: string | number | null | undefined, gapMs: number): boolean {
  const t = stampMs(since);
  if (!Number.isFinite(t) || t > now.getTime() + CLOCK_SLACK_MS) return true;
  return t + gapMs <= now.getTime();
}

/** True when a scheduled transport retry is due: unset, reached, or further
 *  out than any retry this module ever schedules (a rolled-back clock). */
export function nextAttemptDue(now: Date, nextAttemptAt: string | number | null | undefined): boolean {
  const t = stampMs(nextAttemptAt);
  if (!Number.isFinite(t) || t <= now.getTime()) return true;
  return t > now.getTime() + CHECK_RETRY_MS + CLOCK_SLACK_MS;
}
