/**
 * Engine opt-out for legacy fixture suites — see enforced.ts.
 * Engine coverage: lib/core/records/engine.test.ts + m2b1.test.ts.
 */
export function optOutOfEngine() {
  beforeAll(() => { (globalThis as any).__demosEngineOptOut = true; });
  afterAll(() => { (globalThis as any).__demosEngineOptOut = false; });
}
