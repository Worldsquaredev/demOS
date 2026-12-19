import { readFileSync } from 'fs';
import { join } from 'path';
import { fitReportForEmail } from '../node/report-email';

const PREFIX = 'mailto:demos.beta.team@gmail.com?subject=demOS%20beta%20problem%20report&body=';

it('opens a mailto with the report JSON as the body', () => {
  const bundle = { chars: '& # % + = ? " \' \n café 🗳️', logTail: 'line1' };
  const { json, mailto, trimmedLines } = fitReportForEmail(bundle);
  expect(mailto.startsWith(PREFIX)).toBe(true);
  expect(json).toBe(JSON.stringify(bundle, null, 2));
  expect(decodeURIComponent(mailto.slice(PREFIX.length))).toBe(json);
  expect(trimmedLines).toBe(0);
});

it('drops oldest log lines first and notes how many were left out', () => {
  const logTail = Array.from({ length: 50 }, (_, i) => `log line ${i + 1}`).join('\n');
  const bundle = { platform: 'android', logTail };
  const snapshot = JSON.stringify(bundle);
  const { mailto, json, trimmedLines } = fitReportForEmail(bundle, PREFIX.length + 600);
  expect(mailto.length).toBeLessThanOrEqual(PREFIX.length + 600);
  expect(trimmedLines).toBeGreaterThan(0);
  expect(json).toContain(`(${trimmedLines} older lines left out to fit the email)`);
  expect(json).toContain('log line 50');
  expect(json).not.toContain('log line 1\n');
  expect(JSON.stringify(bundle)).toBe(snapshot);
});

it('leaves the report untouched when it already fits', () => {
  const bundle = { platform: 'android', logTail: 'only line' };
  const { json, mailto, trimmedLines } = fitReportForEmail(bundle);
  expect(json).toContain('only line');
  expect(json).not.toContain('older lines left out');
  expect(trimmedLines).toBe(0);
  expect(mailto.length).toBeLessThanOrEqual(100_000);
});

it('returns the oversized mailto with the note line when nothing is left to trim', () => {
  const { mailto, trimmedLines } = fitReportForEmail({ big: 'x'.repeat(500) }, 50);
  expect(trimmedLines).toBe(0);
  expect(mailto.startsWith(PREFIX)).toBe(true);
});

it('the bug-report screen hands off to email instead of the share sheet', () => {
  const src = readFileSync(join(__dirname, '../screens/bug-report.tsx'), 'utf8');
  expect(src).not.toMatch(/\bShare\b/);
  expect(src).toContain('fitReportForEmail');
  expect(src).toContain('Open email draft');
});
