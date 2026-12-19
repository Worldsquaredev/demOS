import { readFileSync } from 'fs';
import { join } from 'path';
import { moveItem, targetIndex } from '../screens/reorder';

describe('moveItem', () => {
  it('moves an item down and up without mutating the input', () => {
    const list = ['a', 'b', 'c', 'd'];
    expect(moveItem(list, 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(list, 3, 1)).toEqual(['a', 'd', 'b', 'c']);
    expect(list).toEqual(['a', 'b', 'c', 'd']);
  });
  it('clamps and no-ops on same/out-of-range indexes', () => {
    const list = ['a', 'b', 'c'];
    expect(moveItem(list, 1, 1)).toEqual(list);
    expect(moveItem(list, -1, 1)).toEqual(list);
    expect(moveItem(list, 0, 5)).toEqual(list);
  });
});

describe('targetIndex', () => {
  const rows = [48, 48, 48, 48]; // 4 equal rows
  it('stays put on small moves', () => {
    expect(targetIndex(rows, 1, 10)).toBe(1);
    expect(targetIndex(rows, 1, -10)).toBe(1);
  });
  it('crossing a neighbour midpoint moves past it', () => {
    expect(targetIndex(rows, 1, 25)).toBe(1);   // crossed row 2's top, not its midpoint (120)
    expect(targetIndex(rows, 1, 49)).toBe(2);   // past row 2 midpoint (120)
    expect(targetIndex(rows, 1, 60)).toBe(2);   // still only one row
    expect(targetIndex(rows, 1, -30)).toBe(1);  // above row 0 midpoint (24)? no: 42 > 24
    expect(targetIndex(rows, 1, -49)).toBe(0);  // past row 0 midpoint
  });
  it('clamps to the ends', () => {
    expect(targetIndex(rows, 1, 500)).toBe(3);
    expect(targetIndex(rows, 2, -500)).toBe(0);
  });
  it('honours unequal heights', () => {
    const uneven = [80, 40, 40, 80];
    // Row 0 center at 40; dragging +61 puts the center at 101, past
    // row 1 midpoint (100) but not row 2 midpoint (140).
    expect(targetIndex(uneven, 0, 61)).toBe(1);
    expect(targetIndex(uneven, 0, 110)).toBe(2);
  });
});

it('the phone ranked ballot drags by handle — no arrow buttons remain', () => {
  const src = readFileSync(join(__dirname, '../screens/gpoll-body.tsx'), 'utf8');
  expect(src).not.toMatch(/Move .* up|Move .* down|↑|↓/);
  expect(src).toContain('PanResponder');
  expect(src).toContain('moveItem');
  expect(src).toContain('targetIndex');
  expect(src).toContain('Drag the handle to reorder');
});
