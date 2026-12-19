import {
  feedSkipHides, getFeedSkips, getHiddenFeedKeys, nextLocalMidnight, skipFeedItem,
} from './local-prefs';
import { activityItemKey } from '../activity-items';

/**
 * Feed skips (`demos.feed-skips`) — the same contract as mobile: a skip
 * hides the item until the next local midnight, the third hides it for
 * good, and the retired `demos.poll-dismissals` list migrates once.
 */
beforeEach(() => localStorage.clear());

it('hides a skipped item until the next local midnight, then it reappears', () => {
  const now = Date.now();
  skipFeedItem('poll:p1');
  const skip = getFeedSkips()['poll:p1'];
  expect(skip.count).toBe(1);
  expect(skip.until).toBe(nextLocalMidnight(now));
  expect(feedSkipHides(skip, now)).toBe(true);
  expect(feedSkipHides(skip, skip.until - 1)).toBe(true);
  expect(feedSkipHides(skip, skip.until)).toBe(false);
});

it('the third skip hides the item permanently', () => {
  skipFeedItem('poll:p2'); skipFeedItem('poll:p2'); skipFeedItem('poll:p2');
  const skip = getFeedSkips()['poll:p2'];
  expect(skip.count).toBe(3);
  expect(feedSkipHides(skip, skip.until + 365 * 86_400_000)).toBe(true);
  expect(getHiddenFeedKeys(skip.until + 365 * 86_400_000)).toContain('poll:p2');
});

it('reappears the next day — the key leaves the hidden set', () => {
  skipFeedItem('poll:stay');
  const now = Date.now();
  expect(getHiddenFeedKeys(now)).toEqual(new Set(['poll:stay']));
  expect(getHiddenFeedKeys(nextLocalMidnight(now) + 1)).toEqual(new Set());
});

it('migrates demos.poll-dismissals to count:1 skips and removes the old key', () => {
  localStorage.setItem('demos.poll-dismissals', JSON.stringify(['poll:a', 'gpoll:g1']));
  const skips = getFeedSkips();
  expect(Object.keys(skips).sort()).toEqual(['gpoll:g1', 'poll:a']);
  for (const s of Object.values(skips)) {
    expect(s.count).toBe(1);
    expect(s.until).toBe(nextLocalMidnight());
  }
  expect(localStorage.getItem('demos.poll-dismissals')).toBeNull();
});

it('an activity row about a poll shares the poll feed key', () => {
  expect(activityItemKey({ kind: 'vote-closing', href: '/polls/v9' }))
    .toBe('poll:v9');
  expect(activityItemKey({ kind: 'comment', href: '/polls/v9' }))
    .toBe('poll:v9');
  expect(activityItemKey({ kind: 'seconded', href: '/proposals/p1', createdAt: '2026-01-02T00:00:00Z' }))
    .toBe('act:seconded:p1:2026-01-02T00:00:00Z');
});
