'use strict';
// CommonJS twin of demos/lib/core/release/schedule.ts — the desktop node
// can't import the TS. Keep the behaviour identical;
// lib/core/release/schedule.test.ts cross-checks the answers.

const AUTO_CHECK_HOUR = 9;
const CHECK_RETRY_MS = 30 * 60 * 1000;      // unreachable / transport error
const DOWNLOAD_RETRY_MS = 60 * 60 * 1000;   // failed or mismatched download
// A stamp further in the future than this means the clock ran ahead and
// was corrected: treat it as stale, never as recent.
const CLOCK_SLACK_MS = 5 * 60 * 1000;

/** Most recent local 09:00 at or before `now` (local calendar arithmetic, so DST days work). */
function latestCheckSlot(now) {
  const slot = new Date(now.getFullYear(), now.getMonth(), now.getDate(), AUTO_CHECK_HOUR, 0, 0, 0);
  if (slot.getTime() <= now.getTime()) return slot;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, AUTO_CHECK_HOUR, 0, 0, 0);
}

/** True when no successful automatic check happened since latestCheckSlot(now). null/invalid last => true (first run). */
function autoCheckDue(now, lastAutoCheckAt) {
  const last = typeof lastAutoCheckAt === 'number'
    ? lastAutoCheckAt
    : lastAutoCheckAt ? Date.parse(lastAutoCheckAt) : NaN;
  if (!Number.isFinite(last)) return true;
  if (last > now.getTime() + CLOCK_SLACK_MS) return true;
  return last < latestCheckSlot(now).getTime();
}

const stampMs = (v) => (typeof v === 'number' ? v : v ? Date.parse(v) : NaN);

/** True when `gapMs` has passed since `since` — or `since` is unset,
 *  invalid, or in the future beyond CLOCK_SLACK_MS (a rolled-back clock). */
function retryElapsed(now, since, gapMs) {
  const t = stampMs(since);
  if (!Number.isFinite(t) || t > now.getTime() + CLOCK_SLACK_MS) return true;
  return t + gapMs <= now.getTime();
}

/** True when a scheduled transport retry is due: unset, reached, or further
 *  out than any retry this module ever schedules (a rolled-back clock). */
function nextAttemptDue(now, nextAttemptAt) {
  const t = stampMs(nextAttemptAt);
  if (!Number.isFinite(t) || t <= now.getTime()) return true;
  return t > now.getTime() + CHECK_RETRY_MS + CLOCK_SLACK_MS;
}

module.exports = {
  AUTO_CHECK_HOUR, CHECK_RETRY_MS, DOWNLOAD_RETRY_MS, CLOCK_SLACK_MS,
  latestCheckSlot, autoCheckDue, retryElapsed, nextAttemptDue,
};
