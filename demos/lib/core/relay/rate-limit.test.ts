/** @jest-environment node */
import { createRateLimiter } from './rate-limit';

test('limits per key inside the window and frees it after', () => {
  const l = createRateLimiter(2, 60_000);
  expect(l.limited('a', 1_000)).toBe(false);
  expect(l.limited('a', 2_000)).toBe(false);
  expect(l.limited('a', 3_000)).toBe(true);
  expect(l.limited('b', 3_000)).toBe(false); // per-key, not global
  expect(l.limited('a', 62_001)).toBe(false); // window slid
});

test('caps the map at 4096 keys, evicting the oldest-touched', () => {
  const l = createRateLimiter(120, 3600_000);
  for (let i = 0; i < 120; i++) l.limited('did:old');
  expect(l.limited('did:old')).toBe(true);
  for (let i = 0; i < 4095; i++) l.limited(`did:${i}`);
  expect(l.size()).toBe(4096);
  l.limited('did:new'); // 4097th key evicts did:old (touched first)
  expect(l.size()).toBe(4096);
  expect(l.limited('did:old')).toBe(false); // history lost — it re-joins
  expect(l.limited('did:new')).toBe(false);
});

test('re-touching a key moves it behind younger keys', () => {
  const l = createRateLimiter(120, 3600_000, 3);
  l.limited('a'); l.limited('b'); l.limited('c');
  l.limited('a'); // a is now youngest
  l.limited('d'); // evicts b, not a
  expect(l.size()).toBe(3);
  l.limited('e'); // evicts c, not a
  expect(l.size()).toBe(3);
});
