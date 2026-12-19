/**
 * "Try it now": the worker co-operative surplus example. Everything is
 * counted by the shared decision engine (demos/lib/core/decisions), the
 * same module the apps use; nothing here decides a winner by itself.
 *
 * The option ids are part of the tested fixture: the engine breaks a tie
 * for last place by eliminating the id that sorts last, so renaming an id
 * changes outcomes (demo.test.ts pins them).
 */
import { compare, labelDecisionExplanation, type Ballot, type TallyResult } from '../../../demos/lib/core/decisions';

export const OPTIONS = [
  { id: 'v', label: 'Invest in the business', detail: 'Purchase a delivery van to accommodate growing demand.' },
  { id: 'p', label: 'Share the surplus', detail: 'Distribute $750 to each of the cooperative’s 24 members.' },
  { id: 'r', label: 'Prepare for the unexpected', detail: 'Set the money aside to help cover expenses during slower months.' },
] as const;
export type OptionId = (typeof OPTIONS)[number]['id'];

/** The 23 fellow members' example ballots: first choice, then second. */
export const FIXTURE: ReadonlyArray<{ first: OptionId; second: OptionId; n: number }> = [
  { first: 'p', second: 'v', n: 10 },
  { first: 'v', second: 'p', n: 8 },
  { first: 'r', second: 'v', n: 4 },
  { first: 'r', second: 'p', n: 1 },
];
export const FIXTURE_TOTAL = FIXTURE.reduce((a, g) => a + g.n, 0);

export interface Vote { first: OptionId; second: OptionId | '' }

export const label = (id: string): string => OPTIONS.find((o) => o.id === id)?.label ?? id;

/** Engine ballots for the remaining example ballots plus the visitor's own vote. */
export function demoBallots(counts: readonly number[], mine: Vote | null): Ballot[] {
  const one = (first: string, second: string): Ballot => ({
    single: first,
    // Each rank is a distinct option: a repeated second choice is dropped.
    ranked: [first, second].filter((v, i, a) => !!v && a.indexOf(v) === i),
  });
  const out: Ballot[] = [];
  FIXTURE.forEach((g, i) => { for (let k = 0; k < (counts[i] ?? 0); k++) out.push(one(g.first, g.second)); });
  if (mine) out.push(one(mine.first, mine.second));
  return out;
}

export interface DemoResult {
  ballots: number;
  plurality: TallyResult;
  ranked: TallyResult;
  /** What to say about the two outcomes, from the engine's own results. */
  comparison: 'different' | 'same' | 'unresolved' | 'empty';
  pluralityText: string;
  rankedText: string;
}

export function runDemo(ballots: Ballot[]): DemoResult {
  const r = compare(['plurality', 'ranked-choice'], ballots, { candidateIds: OPTIONS.map((o) => o.id) });
  const plurality = r['plurality'];
  const ranked = r['ranked-choice'];
  const names = OPTIONS.map((o) => ({ id: o.id, text: o.label }));
  const text = (t: TallyResult) => labelDecisionExplanation(t.explanation, names).split(' — ').join(': ');
  const pw = plurality.winners[0];
  const rw = ranked.winners[0];
  const comparison = ballots.length === 0 ? 'empty'
    : !pw || !rw ? 'unresolved'
    : pw === rw ? 'same' : 'different';
  return { ballots: ballots.length, plurality, ranked, comparison, pluralityText: text(plurality), rankedText: text(ranked) };
}

export interface RoundAccount {
  round: number;
  /** Ballots still counting this round. */
  continuing: number;
  tallies: Array<{ id: string; votes: number; eliminatedEarlier: boolean }>;
  eliminated: string | null;
  /** Where the eliminated option's ballots went next. */
  transfers: Array<{ to: string; votes: number }>;
  /** Of those, ballots with no remaining choice. */
  exhausted: number;
  tieBroken: boolean;
  winner: string | null;
}

/**
 * A round-by-round account of the ranked-choice count, derived from the
 * engine's rounds and the same ballots (transfers are read off the ballots:
 * each ballot of the eliminated option moves to its next choice still in
 * the count, or stops counting).
 */
export function rankedAccount(ballots: Ballot[], ranked: TallyResult): RoundAccount[] {
  const out: RoundAccount[] = [];
  const gone = new Set<string>();
  for (const round of ranked.rounds ?? []) {
    const loser = round.eliminatedCandidateId;
    const transfers = new Map<string, number>();
    let exhausted = 0;
    if (loser) {
      for (const b of ballots) {
        const ranking = b.ranked ?? [];
        if (ranking.find((id) => !gone.has(id)) !== loser) continue;
        const next = ranking.find((id) => !gone.has(id) && id !== loser);
        if (next) transfers.set(next, (transfers.get(next) ?? 0) + 1);
        else exhausted++;
      }
    }
    out.push({
      round: round.round,
      continuing: round.continuing,
      tallies: round.results.map((r) => ({ id: r.candidateId, votes: r.votes, eliminatedEarlier: gone.has(r.candidateId) })),
      eliminated: loser,
      transfers: [...transfers].map(([to, votes]) => ({ to, votes })).sort((a, b) => b.votes - a.votes),
      exhausted,
      tieBroken: !!round.tieBroken,
      winner: round.results.find((r) => r.isWinner)?.candidateId ?? null,
    });
    if (loser) gone.add(loser);
  }
  return out;
}
