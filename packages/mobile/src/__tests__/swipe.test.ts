/**
 * The right-swipe skip threshold — pure so the gesture rules are testable:
 * a skip needs clearly-horizontal travel past a minimum distance with
 * rightward velocity; taps and vertical scrolls must never trigger it.
 */
import { isSkipSwipe, maybeHorizontalSwipe, SKIP_SWIPE_MIN_DX } from '../screens/swipe';

it('recognises a clear right swipe', () => {
  expect(isSkipSwipe({ dx: 120, dy: 20, vx: 0.5 })).toBe(true);
  expect(isSkipSwipe({ dx: SKIP_SWIPE_MIN_DX, dy: 0, vx: 0.2 })).toBe(true);
});

it('rejects vertical scrolling even with horizontal drift', () => {
  expect(isSkipSwipe({ dx: 70, dy: 80, vx: 0.6 })).toBe(false);
  expect(isSkipSwipe({ dx: 100, dy: 55, vx: 0.6 })).toBe(false); // 100 < 2*55
});

it('rejects short drags, slow drags, and left swipes', () => {
  expect(isSkipSwipe({ dx: 40, dy: 0, vx: 1 })).toBe(false);      // too short
  expect(isSkipSwipe({ dx: 100, dy: 0, vx: 0.05 })).toBe(false);  // too slow
  expect(isSkipSwipe({ dx: -100, dy: 0, vx: -0.5 })).toBe(false); // left
});

it('the capture guard claims only clearly-horizontal pans', () => {
  expect(maybeHorizontalSwipe({ dx: 20, dy: 5 })).toBe(true);
  expect(maybeHorizontalSwipe({ dx: 5, dy: 30 })).toBe(false);
  expect(maybeHorizontalSwipe({ dx: 2, dy: 0 })).toBe(false); // a tap
});
