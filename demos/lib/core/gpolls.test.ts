/** @jest-environment node */
/**
 * ADR 046 — the built-in global-poll catalogue, choice validation,
 * tally (gpollResults) and ring choice (selectRing).
 */
import {
  GPOLLS, GPOLL_RING_N, GPOLL_RING_MAX, GPOLL_TIME_BUCKET_MS, GPOLL_CHANGE_MAX,
  gpollById, gpollInCatalogue, validChoice, gpollResults, selectRing, gpollTimestamp,
  gpollAnswerSeq, nonWinningAnswerCids, GPOLL_RESET_AT,
} from './gpolls';
import type { SignedObject } from '../hybrid/storage/types';

describe('catalogue', () => {
  it('lists 19 polls in display order: gpoll-01..20 without the retired gpoll-05', () => {
    const ids = Array.from({ length: 20 }, (_, i) => `gpoll-${String(i + 1).padStart(2, '0')}`)
      .filter((id) => id !== 'gpoll-05');
    expect(GPOLLS.map((p) => p.id)).toEqual(ids);
    GPOLLS.forEach((p) => {
      expect(p.retired).toBeUndefined();
      expect(p.question.length).toBeGreaterThan(0);
      expect(p.options.length).toBeGreaterThan(1);
    });
  });

  it('a retired poll is not shown, answered or tallied, but stays in the catalogue', () => {
    expect(gpollById('gpoll-05')).toBeUndefined();
    expect(gpollResults([], 'gpoll-05')).toBeUndefined();
    expect(gpollInCatalogue('gpoll-05')).toMatchObject({ id: 'gpoll-05', retired: true, kind: 'single' });
    expect(gpollInCatalogue('gpoll-05')!.options).toHaveLength(7);
    expect(gpollInCatalogue('gpoll-01')).toBe(gpollById('gpoll-01'));
    expect(gpollInCatalogue('gpoll-21')).toBeUndefined();
    expect(gpollInCatalogue(7)).toBeUndefined();
  });

  it('marks 11, 12, 16, 17 ranked and the rest single', () => {
    const ranked = GPOLLS.filter((p) => p.kind === 'ranked').map((p) => p.id);
    expect(ranked).toEqual(['gpoll-11', 'gpoll-12', 'gpoll-16', 'gpoll-17']);
  });

  it('gpollById resolves only known ids', () => {
    expect(gpollById('gpoll-01')?.section).toBe('B');
    expect(gpollById('gpoll-20')?.section).toBe('D');
    expect(gpollById('gpoll-21')).toBeUndefined();
    expect(gpollById('gpoll-1')).toBeUndefined();
    expect(gpollById(undefined)).toBeUndefined();
    expect(gpollById(7)).toBeUndefined();
  });
});

describe('validChoice', () => {
  const single = gpollById('gpoll-01')!; // 6 options
  const ranked = gpollById('gpoll-11')!; // 5 options

  it('single: integer option index only', () => {
    expect(validChoice(single, 0)).toBe(true);
    expect(validChoice(single, 5)).toBe(true);
    expect(validChoice(single, -1)).toBe(false);
    expect(validChoice(single, 6)).toBe(false);
    expect(validChoice(single, 1.5)).toBe(false);
    expect(validChoice(single, '1')).toBe(false);
    expect(validChoice(single, [1])).toBe(false);
  });

  it('ranked: a permutation of all option indices only', () => {
    expect(validChoice(ranked, [0, 1, 2, 3, 4])).toBe(true);
    expect(validChoice(ranked, [4, 3, 2, 1, 0])).toBe(true);
    expect(validChoice(ranked, [0, 1, 2, 3])).toBe(false); // missing one
    expect(validChoice(ranked, [0, 1, 2, 3, 4, 5])).toBe(false); // extra index
    expect(validChoice(ranked, [0, 0, 1, 2, 3])).toBe(false); // duplicate
    expect(validChoice(ranked, [0, 1, 2, 3, 9])).toBe(false); // out of range
    expect(validChoice(ranked, 0)).toBe(false); // single shape on a ranked poll
    expect(validChoice(ranked, ['0', '1', '2', '3', '4'])).toBe(false);
  });
});

// Answers are stamped after the 0.1.6 restart (ADR 077); `at` is an
// offset from it so the tests read the same as before.
const T0 = GPOLL_RESET_AT;
const answer = (
  tag: string, choice: unknown, seq: number,
  at = seq, cid = `cid-${tag}-${seq}`,
): SignedObject<any> =>
  ({ cid, timestamp: T0 + at, data: { type: 'gpoll-answer', pollId: 'gpoll-01', tag, choice, seq } }) as SignedObject<any>;

describe('gpollResults', () => {
  it('returns undefined for an unknown poll', () => {
    expect(gpollResults([], 'gpoll-99')).toBeUndefined();
  });

  it('counts single choices per distinct tag', () => {
    const res = gpollResults([
      answer('t1', 0, 1), answer('t2', 0, 1), answer('t3', 5, 1),
    ], 'gpoll-01');
    expect(res).toEqual({
      respondents: 3, kind: 'single',
      counts: [2, 0, 0, 0, 0, 1],
    });
  });

  it('a re-answer replaces the earlier one by seq — never adds', () => {
    const res = gpollResults([
      answer('t1', 0, 1), answer('t1', 2, 3), answer('t2', 2, 1),
    ], 'gpoll-01');
    expect(res).toEqual({
      respondents: 2, kind: 'single',
      counts: [0, 0, 2, 0, 0, 0],
    });
  });

  it('higher seq wins regardless of the envelope timestamp', () => {
    // seq 2 signed with an EARLIER timestamp still beats seq 1 stamped
    // far in the future — the timestamp orders nothing.
    const res = gpollResults([
      answer('t1', 0, 1, 10_000_000_000_000),
      answer('t1', 4, 2, 1),
      answer('t2', 0, 1, 5),
    ], 'gpoll-01');
    expect(res).toEqual({
      respondents: 2, kind: 'single',
      counts: [1, 0, 0, 0, 1, 0],
    });
  });

  it('ties on seq break by cid', () => {
    const res = gpollResults([
      answer('t1', 0, 2, 100, 'cid-t1-aaa'),
      answer('t1', 3, 2, 100, 'cid-t1-zzz'),
    ], 'gpoll-01');
    expect(res?.counts?.[3]).toBe(1);
    expect(res?.respondents).toBe(1);
  });

  it('ranked: k points for first … 1 for last, plus first-choice counts', () => {
    const rk = (tag: string, choice: number[], seq: number) => ({
      cid: `cid-${tag}-${seq}`, timestamp: T0 + seq,
      data: { type: 'gpoll-answer', pollId: 'gpoll-11', tag, choice, seq },
    }) as SignedObject<any>;
    const res = gpollResults([
      rk('t1', [0, 1, 2, 3, 4], 1),   // opt0:5 opt1:4 opt2:3 opt3:2 opt4:1
      rk('t2', [1, 0, 2, 3, 4], 1),   // opt1:5 opt0:4 opt2:3 opt3:2 opt4:1
      rk('t3', [4, 3, 2, 1, 0], 1),   // opt4:5 opt3:4 opt2:3 opt1:2 opt0:1
    ], 'gpoll-11');
    expect(res).toEqual({
      respondents: 3, kind: 'ranked',
      points: [10, 11, 9, 8, 7],
      firstChoice: [1, 1, 0, 0, 1],
    });
  });

  it('ignores records of other polls, malformed rows, and missing/invalid seq', () => {
    const res = gpollResults([
      answer('t1', 0, 1),
      { cid: 'x', timestamp: T0 + 1, data: { type: 'gpoll-answer', pollId: 'gpoll-02', tag: 't2', choice: 0, seq: 1 } },
      { cid: 'y', timestamp: T0 + 1, data: { type: 'gpoll-answer', pollId: 'gpoll-01', tag: 't3', choice: 1 } },
      { cid: 'z', timestamp: T0 + 1, data: { type: 'gpoll-answer', pollId: 'gpoll-01', tag: 't4', choice: 1, seq: 999 } },
      { cid: 'w', timestamp: T0 + 1, data: { type: 'gpoll-answer', pollId: 'gpoll-01', tag: 't5', choice: 1, seq: '3' } },
    ] as SignedObject<any>[], 'gpoll-01');
    expect(res?.respondents).toBe(1);
  });
});

describe('selectRing', () => {
  const keys = (n: number, start = 0) =>
    Array.from({ length: n }, (_, i) => ({
      pubKey: `key${String(start + i).padStart(3, '0')}`,
      timestamp: start + i,
      cid: `cid${start + i}`,
    }));

  it('returns null with fewer than 2 keys or when the signer is absent', () => {
    expect(selectRing([], 'key000')).toBeNull();
    expect(selectRing(keys(1), 'key000')).toBeNull();
    expect(selectRing(keys(3), 'key999')).toBeNull();
  });

  it('returns priorRing unchanged when given', () => {
    const prior = ['zz', 'yy'];
    expect(selectRing(keys(40), 'key000', prior)).toBe(prior);
  });

  it('returns the ring ascending-sorted, bucket membership by registration order', () => {
    // Scrambled input order; registration order is (timestamp, cid) →
    // bucket 1 is key000..key015, returned ascending-sorted.
    const reg = keys(2 * GPOLL_RING_N);
    const ring = selectRing([...reg].reverse(), 'key000')!;
    expect(ring).toEqual(reg.slice(0, GPOLL_RING_N).map((k) => k.pubKey).sort());
    // Under N: everyone, sorted — not registration order.
    const small = [
      { pubKey: 'b', timestamp: 2, cid: 'c2' },
      { pubKey: 'a', timestamp: 1, cid: 'c9' },
      { pubKey: 'c', timestamp: 1, cid: 'c1' },
    ];
    expect(selectRing(small, 'a')).toEqual(['a', 'b', 'c']);
  });

  it('under N keys the ring is everyone', () => {
    const ks = keys(GPOLL_RING_N - 1);
    const all = ks.map((k) => k.pubKey).sort();
    expect(selectRing(ks, 'key000')).toEqual(all);
    expect(selectRing(ks, 'key005')).toEqual(all);
  });

  it('exactly N keys form one bucket', () => {
    const ks = keys(GPOLL_RING_N);
    expect(selectRing(ks, `key${String(GPOLL_RING_N - 1).padStart(3, '0')}`))
      .toHaveLength(GPOLL_RING_N);
  });

  it('a trailing partial bucket merges into the previous one (size N..2N-1)', () => {
    // N+3 keys → buckets [N, 3] → merged [N+3]
    const ks = keys(GPOLL_RING_N + 3);
    const ring = selectRing(ks, 'key000')!;
    expect(ring).toHaveLength(GPOLL_RING_N + 3);
    // signer in the trailing partial gets the same merged ring
    const ring2 = selectRing(ks, `key${String(GPOLL_RING_N + 2).padStart(3, '0')}`)!;
    expect(ring2).toEqual(ring);
    // ascending-sorted output
    expect([...ring].sort()).toEqual(ring);
  });

  it('two full buckets keep signers in their own bucket', () => {
    const ks = keys(2 * GPOLL_RING_N);
    const first = selectRing(ks, 'key000')!;
    const last = selectRing(ks, `key${String(2 * GPOLL_RING_N - 1).padStart(3, '0')}`)!;
    expect(first).toHaveLength(GPOLL_RING_N);
    expect(last).toHaveLength(GPOLL_RING_N);
    expect(first).not.toEqual(last);
    expect(first).toContain('key000');
    expect(last).toContain(`key${String(2 * GPOLL_RING_N - 1).padStart(3, '0')}`);
  });

  it('two-and-a-bit buckets merge the tail: sizes stay within 2N-1', () => {
    // 2N+1 → [N, N, 1] → [N, N+1]
    const ks = keys(2 * GPOLL_RING_N + 1);
    const ring = selectRing(ks, `key${String(2 * GPOLL_RING_N).padStart(3, '0')}`)!;
    expect(ring.length).toBe(GPOLL_RING_N + 1);
    expect(ring.length).toBeLessThanOrEqual(GPOLL_RING_MAX);
  });
});

describe('gpollTimestamp', () => {
  it('floors now into the 10-minute bucket', () => {
    const now = 1_234_567_890;
    expect(gpollTimestamp(now)).toBe(
      Math.floor(now / GPOLL_TIME_BUCKET_MS) * GPOLL_TIME_BUCKET_MS);
  });

  it('two answers inside the same bucket share the bucket floor — seq orders them in the tally', () => {
    const bucket = (Math.floor(T0 / GPOLL_TIME_BUCKET_MS) + 42) * GPOLL_TIME_BUCKET_MS;
    const ts = gpollTimestamp(bucket + 9999); // both answers, same bucket
    expect(ts).toBe(bucket);
    const res = gpollResults([
      answer('t1', 0, 1, ts - T0), answer('t1', 4, 2, ts - T0), answer('t2', 0, 1, ts - T0),
    ], 'gpoll-01');
    expect(res).toEqual({
      respondents: 2, kind: 'single',
      counts: [1, 0, 0, 0, 1, 0],
    });
  });
});

describe('gpollAnswerSeq', () => {
  it('accepts only integers in 1..GPOLL_CHANGE_MAX', () => {
    expect(GPOLL_CHANGE_MAX).toBe(200);
    for (const seq of [1, 7, 200]) {
      expect(gpollAnswerSeq({ seq })).toBe(seq);
    }
    for (const seq of [undefined, null, 0, -1, 201, 1.5, '3', NaN, Infinity]) {
      expect(gpollAnswerSeq({ seq })).toBeUndefined();
    }
    expect(gpollAnswerSeq({})).toBeUndefined();
    expect(gpollAnswerSeq(undefined)).toBeUndefined();
  });
});

describe('nonWinningAnswerCids', () => {
  // A minimal heads view over an in-memory list — same shape as
  // serverView / the mobile validationView.
  const memView = (held: SignedObject<any>[]) => ({
    heads: async (_type: string, filter?: (d: any) => boolean) =>
      held.filter((h) => !filter || filter(h.data)),
  });
  const held = (
    tag: string, seq: number | undefined, cid: string,
    pollId = 'gpoll-01',
  ): SignedObject<any> =>
    ({ cid, timestamp: T0 + 1, data: { type: 'gpoll-answer', pollId, tag, seq } }) as SignedObject<any>;

  it('returns every same-(poll,tag) answer that is not the (seq,cid) winner — including the record itself', async () => {
    const obj = held('t1', 3, 'new');
    const view = memView([
      held('t1', 1, 'old1'), held('t1', 2, 'old2'),
      held('t1', 4, 'newer'),
      held('t2', 1, 'other-tag'), held('t1', 1, 'other-poll', 'gpoll-02'),
      obj,
    ]);
    // 'newer' (seq 4) wins — even the just-stored seq-3 obj is returned.
    expect(await nonWinningAnswerCids(view, obj)).toEqual(['old1', 'old2', 'new']);
  });

  it('two equal-seq answers: only the greater cid is kept', async () => {
    const obj = held('t1', 5, 'zz9');
    expect(await nonWinningAnswerCids(
      memView([held('t1', 5, 'aa1'), obj]), obj)).toEqual(['aa1']);
    // And when the stored obj loses the cid tiebreak, it is returned too.
    const loser = held('t1', 5, 'aa0');
    expect(await nonWinningAnswerCids(
      memView([held('t1', 5, 'aa1')]), loser)).toEqual(['aa0']);
  });

  it('invalid-seq answers never win and are always replaced', async () => {
    const obj = held('t1', 5, 'new');
    expect(await nonWinningAnswerCids(
      memView([held('t1', undefined, 'legacy'), held('t1', 1, 'old'), obj]), obj))
      .toEqual(['legacy', 'old']);
    // No valid-seq candidate at all: every record is non-winning.
    const bad1 = held('t1', undefined, 'bad1');
    expect(await nonWinningAnswerCids(memView([bad1]), held('t1', undefined, 'bad2')))
      .toEqual(['bad1', 'bad2']);
  });

  it('returns [] for non-answer input', async () => {
    expect(await nonWinningAnswerCids(memView([held('t1', 1, 'x')]),
      { cid: 'c', data: { type: 'post' } } as SignedObject<any>)).toEqual([]);
  });
});
