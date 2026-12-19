/**
 * Pure helpers for the drag-to-rank ballot on global polls: the row
 * geometry lives here so the landing-index maths is unit-testable.
 */

/** Returns a new list with the item at `from` moved to `to`. */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  if (from < 0 || from >= next.length || to < 0 || to >= next.length || from === to) {
    return next;
  }
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/**
 * The index a dragged row should land on. `heights` holds each row's
 * measured height including its margin; `from` is the row's index and
 * `dy` the vertical distance dragged. Crossing a neighbour's midpoint
 * moves past it; the result is clamped to [0, heights.length - 1].
 */
export function targetIndex(heights: number[], from: number, dy: number): number {
  const n = heights.length;
  if (n === 0) return 0;
  const tops: number[] = [];
  let top = 0;
  for (const h of heights) {
    tops.push(top);
    top += h;
  }
  const center = tops[from] + heights[from] / 2 + dy;
  let target = from;
  for (let i = from + 1; i < n; i += 1) {
    if (center > tops[i] + heights[i] / 2) target = i; else break;
  }
  for (let i = from - 1; i >= 0; i -= 1) {
    if (center < tops[i] + heights[i] / 2) target = i; else break;
  }
  return Math.max(0, Math.min(n - 1, target));
}
