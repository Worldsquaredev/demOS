/** @jest-environment node */
import { it, expect } from '@jest/globals';
import { elapsedSince, CLOCK_SLACK_MS } from './time';
import { attemptDue } from './records/peers';

const NOW = 1_800_000_000_000;
it('elapsedSince: ordinary past stamps, small drift, and a corrected clock', () => {
  expect(elapsedSince(NOW, NOW - 1000)).toBe(1000);
  expect(elapsedSince(NOW, NOW + 60_000)).toBe(-60_000);           // small drift: still recent
  expect(elapsedSince(NOW, NOW + CLOCK_SLACK_MS + 1)).toBe(Infinity); // ran ahead, corrected
});
it('a peer backed off under a clock that ran ahead is retried after the correction', () => {
  const p = { origin: 'http://x', did: 'did:ethr:0x1', failures: 6, lastAttempt: NOW + 25 * 86_400_000 } as any;
  expect(attemptDue(p, NOW)).toBe(true);
  expect(attemptDue({ ...p, lastAttempt: NOW - 1000 }, NOW)).toBe(false);
});
