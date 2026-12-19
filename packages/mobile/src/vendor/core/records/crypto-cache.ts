/**
 * Bounded LRU memoization for pure crypto checks.
 *
 * Use only for functions whose result is a pure function of immutable
 * bytes already present in the key: signatures, public keys, messages,
 * cids. Nothing view-dependent — membership, panels, rule overrides,
 * windows — may be folded into a key. Both positive and negative
 * results are cached: on fixed inputs the verdict is fixed.
 */
const CAPACITY = 20_000;

export interface CryptoCache<V> {
  get(key: string): V | undefined;
  set(key: string, value: V): void;
  readonly size: number;
  clear(): void;
}

export function cryptoCache<V>(capacity = CAPACITY): CryptoCache<V> {
  const m = new Map<string, V>();
  return {
    get(k) {
      const v = m.get(k);
      if (v !== undefined) {
        m.delete(k);
        m.set(k, v);
      }
      return v;
    },
    set(k, v) {
      if (m.has(k)) m.delete(k);
      m.set(k, v);
      if (m.size > capacity) m.delete(m.keys().next().value as string);
    },
    get size() { return m.size; },
    clear() { m.clear(); },
  };
}
