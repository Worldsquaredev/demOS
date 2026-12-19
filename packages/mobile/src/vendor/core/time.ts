/**
 * Wall-clock helpers for retry and backoff decisions.
 *
 * A device clock can run ahead and later be corrected (seen on the owner's
 * PC: 25 days ahead, then reset by Windows). Retry stamps written while it
 * ran ahead then sit in the future, and `now - stamp` stays negative for
 * weeks: the retry never comes due. For retry/backoff checks a future
 * stamp beyond a small slack is treated as long ago, so work resumes.
 * Never use this for expiry or TTL decisions — there a future stamp must
 * keep the item, not drop it.
 */
export const CLOCK_SLACK_MS = 5 * 60_000;

/** Milliseconds since `stamp`; Infinity when `stamp` is further in the
 *  future than CLOCK_SLACK_MS (a corrected clock). */
export function elapsedSince(now: number, stamp: number): number {
  return stamp > now + CLOCK_SLACK_MS ? Infinity : now - stamp;
}
