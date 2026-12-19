import {
  compareClocks,
  mergeClocks,
  mergeData,
  pickHeads,
  pickWinner,
} from './crdt-merge';
import type { SignedObject } from '../../lib/hybrid/storage/types';

const obj = (
  id: string,
  data: Record<string, unknown>,
  opts: {
    cid?: string;
    timestamp?: number;
    vectorClock?: Record<string, number>;
  } = {}
): SignedObject<unknown> => ({
  cid: opts.cid ?? `cid-${id}-${opts.timestamp ?? 0}`,
  data: { type: 'poll', id, authorId: 'author', ...data } as { type: string; authorId: string },
  timestamp: opts.timestamp ?? 1,
  signature: 'sig',
  publicKey: 'pk',
  vectorClock: opts.vectorClock,
});

describe('compareClocks', () => {
  it('detects domination in both directions', () => {
    expect(compareClocks({ a: 2 }, { a: 1 })).toBe('dominates');
    expect(compareClocks({ a: 1 }, { a: 2 })).toBe('dominated');
  });
  it('detects concurrent clocks', () => {
    expect(compareClocks({ a: 2 }, { b: 1 })).toBe('concurrent');
    expect(compareClocks({ a: 2, b: 1 }, { a: 1, b: 2 })).toBe('concurrent');
  });
  it('treats equal and empty clocks as equal', () => {
    expect(compareClocks({ a: 1 }, { a: 1 })).toBe('equal');
    expect(compareClocks(undefined, undefined)).toBe('equal');
    expect(compareClocks({ a: 0 }, {})).toBe('equal');
  });
});

describe('mergeClocks', () => {
  it('takes the element-wise max so the result dominates both parents', () => {
    const merged = mergeClocks({ a: 2, b: 1 }, { a: 1, c: 5 });
    expect(merged).toEqual({ a: 2, b: 1, c: 5 });
    expect(compareClocks(merged, { a: 2, b: 1 })).toBe('dominates');
    expect(compareClocks(merged, { a: 1, c: 5 })).toBe('dominates');
  });
});

describe('mergeData', () => {
  it('unions fields and resolves conflicts deterministically by rank', () => {
    const older = obj('p1', { title: 'old', extra: 'kept' }, { cid: 'c-old', timestamp: 10 });
    const newer = obj('p1', { title: 'new' }, { cid: 'c-new', timestamp: 20 });
    const merged = mergeData(older, newer);
    expect(merged.title).toBe('new');
    expect(merged.extra).toBe('kept'); // field present in only one parent survives
    expect(merged.mergedFrom).toEqual(['c-new', 'c-old'].sort());
    expect(merged.id).toBe('p1');
  });
  it('is order-independent (commutative winner)', () => {
    const a = obj('p1', { title: 'A' }, { cid: 'c-a', timestamp: 10 });
    const b = obj('p1', { title: 'B' }, { cid: 'c-b', timestamp: 10 });
    expect(mergeData(a, b).title).toBe(mergeData(b, a).title);
    expect(pickWinner(a, b)).toBe(pickWinner(b, a));
  });
});

describe('pickHeads', () => {
  it('keeps only the head per logical id', () => {
    const v1 = obj('p1', {}, { cid: 'c1', timestamp: 10, vectorClock: { n: 1 } });
    const v2 = obj('p1', {}, { cid: 'c2', timestamp: 20, vectorClock: { n: 2 } });
    const other = obj('p2', {}, { cid: 'c3', timestamp: 5 });
    const heads = pickHeads([v1, v2, other]);
    expect(heads.map(h => h.cid).sort()).toEqual(['c2', 'c3']);
  });
  it('a merge record dominates its parents and becomes the single head', () => {
    const a = obj('p1', { title: 'A' }, { cid: 'ca', vectorClock: { x: 1 } });
    const b = obj('p1', { title: 'B' }, { cid: 'cb', vectorClock: { y: 1 } });
    const mergeRec = obj('p1', mergeData(a, b), {
      cid: 'cm',
      vectorClock: mergeClocks(a.vectorClock, b.vectorClock),
    });
    const heads = pickHeads([a, b, mergeRec]);
    expect(heads).toHaveLength(1);
    expect(heads[0].cid).toBe('cm');
  });
  it('breaks remaining concurrency deterministically', () => {
    const a = obj('p1', {}, { cid: 'c1', timestamp: 10, vectorClock: { x: 1 } });
    const b = obj('p1', {}, { cid: 'c2', timestamp: 20, vectorClock: { y: 1 } });
    expect(pickHeads([a, b])).toHaveLength(1);
    expect(pickHeads([a, b])[0].cid).toBe('c2');
    expect(pickHeads([b, a])[0].cid).toBe('c2');
  });
});
