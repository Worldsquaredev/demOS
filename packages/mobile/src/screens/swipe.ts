/**
 * Right-swipe → skip. A pure threshold so vertical scrolling and taps
 * never trigger it: the gesture must travel mostly horizontally for a
 * clear minimum distance and keep rightward velocity.
 */
export interface SwipeVector { dx: number; dy: number; vx: number }

export const SKIP_SWIPE_MIN_DX = 64;
export const SKIP_SWIPE_MIN_VX = 0.2;

/** Release-time decision: this gesture counts as a skip swipe. */
export function isSkipSwipe({ dx, dy, vx }: SwipeVector): boolean {
  return (
    dx >= SKIP_SWIPE_MIN_DX &&
    Math.abs(dx) >= 2 * Math.abs(dy) &&
    vx >= SKIP_SWIPE_MIN_VX
  );
}

/** Move-time capture guard: only claim the touch once it is clearly a
 *  horizontal pan — never for taps or vertical scrolls. */
export function maybeHorizontalSwipe({ dx, dy }: { dx: number; dy: number }): boolean {
  return Math.abs(dx) > 12 && Math.abs(dx) >= 1.5 * Math.abs(dy);
}
