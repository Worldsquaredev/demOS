/** Per-key sliding-window rate limiter with bounded memory: once the
 *  map holds `cap` keys a new key evicts the oldest-touched entry, which
 *  simply loses its history. No platform APIs. */
export function createRateLimiter(limit: number, windowMs: number, cap = 4096) {
  const buckets = new Map<string, number[]>();
  const touch = (key: string, list: number[]) => {
    buckets.delete(key);
    buckets.set(key, list);
    if (buckets.size > cap) buckets.delete(buckets.keys().next().value!);
  };
  return {
    limited(key: string, now = Date.now()): boolean {
      const list = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
      if (list.length >= limit) { touch(key, list); return true; }
      list.push(now);
      touch(key, list);
      return false;
    },
    size(): number { return buckets.size; },
    reset(): void { buckets.clear(); },
  };
}
