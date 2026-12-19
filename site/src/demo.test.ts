import { FIXTURE, FIXTURE_TOTAL, OPTIONS, demoBallots, rankedAccount, runDemo, type Vote } from './lib/demo';

const full = FIXTURE.map((g) => g.n);
const run = (mine: Vote | null, counts: number[] = full) => {
  const ballots = demoBallots(counts, mine);
  const result = runDemo(ballots);
  return { ballots, result, rounds: rankedAccount(ballots, result.ranked) };
};
const votes = (t: { results: Array<{ candidateId: string; votes: number }> }) =>
  Object.fromEntries(t.results.map((r) => [r.candidateId, r.votes]));

describe('Try it now: the worker co-operative surplus fixture', () => {
  it('pins the option ids and the 23 example ballots (changing them changes outcomes)', () => {
    expect(OPTIONS.map((o) => o.id)).toEqual(['v', 'p', 'r']);
    expect(FIXTURE).toEqual([
      { first: 'p', second: 'v', n: 10 }, { first: 'v', second: 'p', n: 8 },
      { first: 'r', second: 'v', n: 4 }, { first: 'r', second: 'p', n: 1 },
    ]);
    expect(FIXTURE_TOTAL).toBe(23);
  });

  it('untouched: plurality favours sharing 10-8-5; ranked choice gives the van 12 to 11', () => {
    const { result, rounds } = run(null);
    expect(votes(result.plurality)).toEqual({ p: 10, v: 8, r: 5 });
    expect(result.plurality.winners).toEqual(['p']);
    expect(result.ranked.winners).toEqual(['v']);
    expect(votes(result.ranked)).toMatchObject({ v: 12, p: 11 });
    expect(result.comparison).toBe('different');
    expect(rounds).toHaveLength(2);
    expect(rounds[0]).toMatchObject({ eliminated: 'r', exhausted: 0, tieBroken: false, continuing: 23 });
    expect(rounds[0].transfers).toEqual([{ to: 'v', votes: 4 }, { to: 'p', votes: 1 }]);
    expect(rounds[1].winner).toBe('v');
  });

  it('a van vote: the van wins ranked choice 13 to 11', () => {
    const { result } = run({ first: 'v', second: '' });
    expect(result.ballots).toBe(24);
    expect(votes(result.ranked)).toMatchObject({ v: 13, p: 11 });
    expect(result.ranked.winners).toEqual(['v']);
    expect(result.plurality.winners).toEqual(['p']);
  });

  it('a sharing vote: 12-12 after the reserve transfers; the tie rule eliminates the van, and says so', () => {
    const { result, rounds } = run({ first: 'p', second: 'v' });
    expect(rounds[1].tallies.filter((t) => !t.eliminatedEarlier).map((t) => t.votes)).toEqual([12, 12]);
    expect(rounds[1]).toMatchObject({ eliminated: 'v', tieBroken: true });
    // The van's ballots: 8 move to sharing, 4 (reserve then van) have no choice left.
    expect(rounds[1].transfers).toEqual([{ to: 'p', votes: 8 }]);
    expect(rounds[1].exhausted).toBe(4);
    expect(result.ranked.winners).toEqual(['p']);
    expect(result.rankedText).toContain('Ties for last place are broken deterministically');
    expect(result.comparison).toBe('same');
  });

  it('a reserve vote counts its backup once the reserve is eliminated; a repeated or absent backup is ignored', () => {
    expect(run({ first: 'r', second: 'p' }).result.ranked.winners).toEqual(['p']);
    expect(votes(run({ first: 'r', second: 'v' }).result.ranked)).toMatchObject({ v: 13, p: 11 });
    const absent = run({ first: 'r', second: '' });
    expect(absent.rounds[0].exhausted).toBe(1);
    expect(votes(absent.result.ranked)).toMatchObject({ v: 12, p: 11 });
    const repeated = demoBallots([0, 0, 0, 0], { first: 'r', second: 'r' as never });
    expect(repeated[0].ranked).toEqual(['r']);
  });

  it('explanations name the options, never the internal ids', () => {
    const { result } = run(null);
    expect(result.pluralityText).toContain('Share the surplus');
    expect(result.rankedText).toContain('Invest in the business');
    expect(result.rankedText).not.toMatch(/\b[vpr] wins\b/);
  });

  it('a plurality tie declares no winner; an empty set has no result', () => {
    const tie = run(null, [8, 8, 0, 0]);
    expect(tie.result.plurality.winners).toEqual([]);
    expect(tie.result.plurality.tied).toBe(true);
    expect(tie.result.comparison).toBe('unresolved');
    const empty = run(null, [0, 0, 0, 0]);
    expect(empty.result.ballots).toBe(0);
    expect(empty.result.comparison).toBe('empty');
    expect(empty.rounds).toEqual([]);
  });

  it('removing example ballots recounts; restoring returns the 23', () => {
    expect(run(null, [9, 8, 4, 1]).result.ballots).toBe(22);
    expect(run(null).result.ballots).toBe(23);
  });
});
