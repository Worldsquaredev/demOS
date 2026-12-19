/** @jest-environment node — pure TS, Node + Hermes. ADR 046: a bounded
 *  failure budget for EXPENSIVE verifications. A `gpoll-answer` has no
 *  account, so account rate limits do not apply and every bad one costs
 *  a full LSAG ring verify (~1.5 s at N=31 on a phone). The budget
 *  counts bad-ring-sig verdicts per SOURCE (peer DID, origin, relay
 *  hop); once a source is over budget its answers are refused BEFORE
 *  validation with `peer-budget` — not stored, not parked, retriable.
 */
export interface VerifyBudget {
  /** False once `source` has `maxFailures` verdicts inside the window. */
  allowed(source: string, now?: number): boolean;
  /** Record one expensive-verification failure for `source`. */
  noteFailure(source: string, now?: number): void;
}

interface Bucket {
  failures: number[];
  /** Last activity — the cap evicts the least-recently-touched source. */
  touched: number;
}

export function createVerifyBudget({
  maxFailures = 20,
  windowMs = 3_600_000,
  maxSources = 1000,
}: { maxFailures?: number; windowMs?: number; maxSources?: number } = {}): VerifyBudget {
  const buckets = new Map<string, Bucket>();
  const live = (source: string, now: number): Bucket => {
    let b = buckets.get(source);
    if (!b) {
      b = { failures: [], touched: now };
      buckets.set(source, b);
      // Source cap: drop the least-recently-touched OTHER source first.
      if (buckets.size > maxSources) {
        const victim = [...buckets.entries()]
          .filter(([k]) => k !== source)
          .reduce((a, c) => (c[1].touched < a[1].touched ? c : a));
        buckets.delete(victim[0]);
      }
    }
    b.touched = now;
    return b;
  };
  const prune = (b: Bucket, now: number): number[] =>
    b.failures.filter((t) => now - t < windowMs);
  return {
    allowed(source: string, now = Date.now()): boolean {
      const b = buckets.get(source);
      if (!b) return true;
      b.failures = prune(b, now);
      if (!b.failures.length) { buckets.delete(source); return true; }
      b.touched = now;
      return b.failures.length < maxFailures;
    },
    noteFailure(source: string, now = Date.now()): void {
      const b = live(source, now);
      b.failures.push(now);
    },
  };
}
