/** @jest-environment node */
/**
 * ADR 046 — the per-source verify budget: a `gpoll-answer` has no
 * account to rate-limit, so expensive-verification failures (the LSAG
 * ring check) are bounded per ingest source instead.
 */
import { createVerifyBudget } from './verify-budget';

describe('createVerifyBudget', () => {
  it('allows a source until maxFailures verdicts, then refuses', () => {
    const b = createVerifyBudget({ maxFailures: 3, windowMs: 60_000 });
    const t = 1_000_000;
    for (let i = 0; i < 3; i++) {
      expect(b.allowed('peer:a', t)).toBe(true);
      b.noteFailure('peer:a', t);
    }
    expect(b.allowed('peer:a', t)).toBe(false);
    expect(b.allowed('peer:a', t + 1)).toBe(false);
  });

  it('tracks sources independently', () => {
    const b = createVerifyBudget({ maxFailures: 2, windowMs: 60_000 });
    b.noteFailure('peer:a', 0);
    b.noteFailure('peer:a', 0);
    expect(b.allowed('peer:a', 0)).toBe(false);
    expect(b.allowed('peer:b', 0)).toBe(true);
  });

  it('recovers once the failures age out of the window', () => {
    const b = createVerifyBudget({ maxFailures: 2, windowMs: 1000 });
    b.noteFailure('peer:a', 100);
    b.noteFailure('peer:a', 200);
    expect(b.allowed('peer:a', 200)).toBe(false);
    // Both failures are now older than windowMs → pruned → allowed.
    expect(b.allowed('peer:a', 1201)).toBe(true);
    // A fresh failure does not instantly re-block.
    b.noteFailure('peer:a', 1201);
    expect(b.allowed('peer:a', 1201)).toBe(true);
  });

  it('prunes partially: only the inside-window failures count', () => {
    const b = createVerifyBudget({ maxFailures: 2, windowMs: 1000 });
    b.noteFailure('peer:a', 0);
    b.noteFailure('peer:a', 950);
    expect(b.allowed('peer:a', 950)).toBe(false);
    // At 1001 the first failure is out of the window — one remains.
    expect(b.allowed('peer:a', 1001)).toBe(true);
    b.noteFailure('peer:a', 1001);
    expect(b.allowed('peer:a', 1001)).toBe(false); // 950 + 1001 inside
  });

  it('caps tracked sources at maxSources, evicting the least recently touched', () => {
    const b = createVerifyBudget({ maxFailures: 1, windowMs: 60_000, maxSources: 3 });
    b.noteFailure('a', 1);
    b.noteFailure('b', 2);
    b.noteFailure('c', 3);
    expect(b.allowed('b', 4)).toBe(false); // touch b — now a is oldest
    b.noteFailure('d', 5); // a fourth source → evicts a
    expect(b.allowed('a', 6)).toBe(true); // evicted → allowed again
    expect(b.allowed('d', 6)).toBe(false);
    expect(b.allowed('b', 6)).toBe(false);
    expect(b.allowed('c', 6)).toBe(false);
  });

  it('the defaults refuse the 21st use after 20 failures in the hour', () => {
    const b = createVerifyBudget();
    for (let i = 0; i < 20; i++) b.noteFailure('a', 0);
    expect(b.allowed('a', 1)).toBe(false);
  });
});
