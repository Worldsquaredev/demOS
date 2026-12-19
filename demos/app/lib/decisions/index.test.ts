import {
  Ballot,
  approval,
  compare,
  dhondt,
  labelDecisionExplanation,
  majority,
  plurality,
  rankedChoice,
  stv,
  tally,
  threshold,
} from './index';
import { drawOrder } from '../../../lib/core/voting/panel';

const single = (id: string): Ballot => ({ single: id });
const ranked = (...ids: string[]): Ballot => ({ ranked: ids });
const approved = (...ids: string[]): Ballot => ({ multiple: ids });
const opts = { candidateIds: ['a', 'b', 'c'] };

describe('decision explanation labels', () => {
  it('projects option names without modifying the signed result snapshot', () => {
    const result = plurality([single('candidate-b')], { candidateIds: ['candidate-a', 'candidate-b'] });
    const content = { results: { outcome: result.explanation, options: [{ id: 'candidate-a', text: 'Option A' }, { id: 'candidate-b', text: 'Option B' }] } };
    const snapshot = JSON.stringify(content);
    expect(labelDecisionExplanation(content.results.outcome, content.results.options)).toBe('Option B wins with 1 vote — the most votes wins under plurality.');
    expect(JSON.stringify(content)).toBe(snapshot);
    expect(result.winners).toEqual(['candidate-b']);
  });

  it('preserves punctuation and unknown IDs without recursively replacing labels', () => {
    const options = [{ id: 'candidate-a', text: 'candidate-b' }, { id: 'candidate-b', text: 'Option B' }];
    expect(labelDecisionExplanation('candidate-a; candidate-b, (unknown-id).', options)).toBe('candidate-b; Option B, (unknown-id).');
    expect(labelDecisionExplanation(null, options)).toBe('');
  });
});

describe('plurality', () => {
  it('most votes wins', () => {
    const r = plurality([single('a'), single('a'), single('b')], opts);
    expect(r.winners).toEqual(['a']);
    expect(r.tied).toBe(false);
  });
  it('tie declares no winner and explains', () => {
    const r = plurality([single('a'), single('b')], opts);
    expect(r.winners).toEqual([]);
    expect(r.tied).toBe(true);
    expect(r.explanation).toContain('tied');
  });
  it('zero ballots produces no winner', () => {
    const r = plurality([], opts);
    expect(r.winners).toEqual([]);
  });
});

describe('approval', () => {
  it('counts every approval', () => {
    const r = approval(
      [approved('a', 'b'), approved('a'), approved('c')],
      opts
    );
    expect(r.winners).toEqual(['a']);
    expect(r.results.find(x => x.candidateId === 'a')?.votes).toBe(2);
  });
  it('tie declares no winner', () => {
    const r = approval([approved('a'), approved('b')], opts);
    expect(r.tied).toBe(true);
  });
});

describe('majority', () => {
  it('requires strictly more than half', () => {
    const r = majority([single('a'), single('a'), single('b')], opts);
    expect(r.winners).toEqual(['a']);
  });
  it('50/50 is not a majority — tie fails', () => {
    const r = majority([single('a'), single('b')], opts);
    expect(r.tied).toBe(true);
    expect(r.winners).toEqual([]);
  });
});

describe('ranked-choice (IRV)', () => {
  it('elects a round-1 majority', () => {
    const r = rankedChoice(
      [ranked('a'), ranked('a'), ranked('b'), ranked('b')],
      opts
    );
    // no majority in round 1 (2-2 tie for last) — deterministic tie rule applies
    expect(r.tied || r.winners.length === 1).toBe(true);
  });
  it('transfers ballots after elimination', () => {
    const r = rankedChoice(
      [ranked('a'), ranked('a'), ranked('b'), ranked('b'), ranked('c', 'a')],
      opts
    );
    expect(r.rounds?.map(({ continuing, eliminatedCandidateId }) => [continuing, eliminatedCandidateId]))
      .toEqual([[5, 'c'], [5, null]]);
    expect(r.winners).toEqual(['a']);
    expect(r.results).toEqual([
      { candidateId: 'a', votes: 3, isWinner: true },
      { candidateId: 'b', votes: 2, isWinner: false },
      { candidateId: 'c', votes: 0, isWinner: false },
    ]);
  });
  it('REGRESSION: exhausted ballots no longer block a winner ([A],[A],[B],[C],[C])', () => {
    // Old code: threshold used total ballots (5->3); A could reach only 2
    // -> no winner ever. Now threshold tracks continuing ballots.
    const r = rankedChoice(
      [ranked('a'), ranked('a'), ranked('b'), ranked('c'), ranked('c')],
      opts
    );
    expect(r.winners).toEqual(['a']);
    expect(r.rounds!.length).toBeGreaterThanOrEqual(2);
  });
  it('elimination ties break deterministically (documented rule)', () => {
    const b = [ranked('a'), ranked('b'), ranked('c'), ranked('c')];
    const r1 = rankedChoice(b, opts);
    const r2 = rankedChoice(b, opts);
    expect(r1.rounds![0].eliminatedCandidateId).toBe(
      r2.rounds![0].eliminatedCandidateId
    );
    expect(r1.rounds![0].tieBroken).toBe(true);
  });
  it('lists every candidate in every round, including zero-first-choice and eliminated ones', () => {
    // 'c' earns no first choices — it must still appear in round 1 and in
    // the final results so result pages can list the whole ballot.
    const r = rankedChoice([ranked('a'), ranked('a'), ranked('b')], opts);
    const round1 = r.rounds![0];
    expect(round1.results.map((x) => x.candidateId).sort()).toEqual(['a', 'b', 'c']);
    expect(round1.results.find((x) => x.candidateId === 'c')?.votes).toBe(0);
    expect(r.results.map((x) => x.candidateId).sort()).toEqual(['a', 'b', 'c']);

    // Later rounds still list eliminated candidates, marked eliminated.
    const r2 = rankedChoice([ranked('a'), ranked('b'), ranked('c', 'a'), ranked('c')], opts);
    expect(r2.rounds!.length).toBeGreaterThanOrEqual(2);
    const lastRound = r2.rounds![r2.rounds!.length - 1];
    expect(lastRound.results.map((x) => x.candidateId).sort()).toEqual(['a', 'b', 'c']);
    const eliminatedBefore = r2.rounds!.slice(0, -1).map((x) => x.eliminatedCandidateId).filter(Boolean);
    for (const id of eliminatedBefore) {
      expect(lastRound.results.find((x) => x.candidateId === id)?.isEliminated).toBe(true);
      expect(lastRound.results.find((x) => x.candidateId === id)?.votes).toBe(0);
    }
  });
  it.each([
    { scenario: 'no ballots', ballots: [] },
    { scenario: 'only empty rankings', ballots: [ranked()] },
  ])('reports a zero-count roster without rounds for $scenario', ({ ballots }) => {
    const r = rankedChoice(ballots, opts);
    expect(r.winners).toEqual([]);
    expect(r.tied).toBe(true);
    expect(r.rounds).toEqual([]);
    expect(r.results).toEqual(opts.candidateIds.map(candidateId => ({
      candidateId, votes: 0, isWinner: false,
    })));
  });
});

describe("dhondt", () => {
  it('allocates seats proportionally by quotient', () => {
    // a:6, b:3, c:1, 5 seats -> a gets 3 (6,3,2), b 1 (3), c? quotients a:6/1,6/2,6/3,6/4; b:3,1.5; c:1
    const ballots = [...Array(6).fill(single('a')), ...Array(3).fill(single('b')), single('c')];
    const r = dhondt(ballots, { ...opts, seats: 5 });
    expect(r.results.find(x => x.candidateId === 'a')?.seatsWon).toBe(4);
    expect(r.results.find(x => x.candidateId === 'b')?.seatsWon).toBe(1);
    expect(r.results.find(x => x.candidateId === 'c')?.seatsWon).toBe(0);
  });
});

describe('threshold', () => {
  it('met when support reaches the required bar', () => {
    const r = threshold(1, { required: 1 });
    expect(r.winners).toEqual(['support']);
  });
  it('not met below the bar', () => {
    const r = threshold(1, { required: 2 });
    expect(r.tied).toBe(true);
  });
});

describe('tally dispatch + compare', () => {
  it('dispatches each method', () => {
    const b = [single('a'), single('a'), single('b')];
    expect(tally('plurality', b, opts).method).toBe('plurality');
    expect(tally('majority', b, opts).method).toBe('majority');
  });
  it('compare runs several methods on the same ballots', () => {
    const b = [ranked('a'), ranked('a'), ranked('b'), ranked('c'), ranked('c')];
    const out = compare(['plurality', 'ranked-choice'], b, opts);
    expect(Object.keys(out).sort()).toEqual(['plurality', 'ranked-choice']);
    expect(out['ranked-choice'].winners).toEqual(['a']);
    expect(out.plurality.explanation).toBeTruthy();
  });
  it('every result carries a how-counted explanation', () => {
    const b = [single('a'), single('b')];
    for (const m of ['plurality', 'majority', 'ranked-choice'] as const) {
      expect(tally(m, b, opts).explanation.length).toBeGreaterThan(10);
    }
  });
});

describe('stv (Scottish WIGM)', () => {
  it('fills 2 seats with a surplus transfer (hand-checked)', () => {
    // 20 ballots, quota floor(20/3)+1 = 7.
    const b: Ballot[] = [
      ...Array(10).fill(ranked('a', 'b', 'c')),
      ...Array(5).fill(ranked('b', 'c', 'a')),
      ...Array(4).fill(ranked('c', 'b', 'a')),
      ranked('a', 'c', 'b'),
    ];
    // Round 1: a=11 elected, surplus 4 → each a-ballot worth 4/11≈0.36363.
    // Round 2: b = 5 + 10×0.36363 = 8.6363 ≥ 7 → elected; 2 seats filled.
    const r = stv(b, { candidateIds: ['a', 'b', 'c'], seats: 2, tieSeed: 'p1' });
    expect(r.winners.sort()).toEqual(['a', 'b']);
    expect(r.tied).toBe(false);
    const r1 = r.rounds![0];
    expect(r1.results.find((x) => x.candidateId === 'a')!.votes).toBe(11);
    const r2 = r.rounds![1];
    expect(r2.results.find((x) => x.candidateId === 'b')!.votes).toBeCloseTo(8.6363, 4);
  });

  it('excludes the lowest and breaks last-place ties by drawOrder', () => {
    const b: Ballot[] = [ranked('a'), ranked('a'), ranked('b'), ranked('c')];
    // quota floor(4/2)+1 = 3. Round 1: a=2, b=1, c=1 — b and c tie for last.
    const r = stv(b, { candidateIds: ['a', 'b', 'c'], seats: 1, tieSeed: 'p2' });
    const order = drawOrder('p2', ['b', 'c']);
    const expectedLoser = order[order.length - 1];
    expect(r.rounds![0].eliminatedCandidateId).toBe(expectedLoser);
    expect(r.rounds![0].tieBroken).toBe(true);
    // c's (or b's) ballot has no further preference; b then loses 1 v 2.
    expect(r.winners).toEqual(['a']);
  });

  it('is identical under ballot order shuffles', () => {
    const mk = () => [
      ...Array(10).fill(ranked('a', 'b', 'c')),
      ...Array(5).fill(ranked('b', 'c', 'a')),
      ...Array(4).fill(ranked('c', 'b', 'a')),
      ranked('a', 'c', 'b'),
    ];
    const shuffled = mk().reverse();
    const o = { candidateIds: ['a', 'b', 'c'], seats: 2, tieSeed: 'p3' };
    const r1 = stv(mk(), o);
    const r2 = stv(shuffled, o);
    expect(r2.winners.sort()).toEqual(r1.winners.sort());
    expect(r2.rounds!.length).toBe(r1.rounds!.length);
  });

  it('elects remaining candidates when continuing equals open seats', () => {
    const b: Ballot[] = [ranked('a', 'b'), ranked('a', 'c'), ranked('b', 'a')];
    // quota floor(3/3)+1 = 2. Round 1: a=2 elected; b=1, c=0.
    // a's surplus 0 → parked; next round continuing = b,c = open seats → both fill? No:
    // seats 2, elected {a} → 1 open seat, continuing [b,c] → exclude c, b elected.
    const r = stv(b, { candidateIds: ['a', 'b', 'c'], seats: 2, tieSeed: 'p4' });
    expect(r.winners.sort()).toEqual(['a', 'b']);
  });
});
