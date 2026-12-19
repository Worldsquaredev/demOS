/**
 * demOS shared decision engine (DM-1)
 * Pure TypeScript — no storage, no I/O. Every decision kind in the app
 * (polls, seconding, proposal votes, elections, rule-change votes) should
 * count through this module so each method is implemented and tested once.
 *
 * Ballot shapes are normalized: callers convert their storage format into
 * Ballot before tallying. Results always carry a plain-language
 * "how this was counted" explanation (Charter Art. VII).
 */
import { drawOrder } from '../voting/panel';

export type DecisionMethod =
  | 'plurality'
  | 'approval'
  | 'majority'
  | 'ranked-choice'
  | 'dhondt'
  | 'stv'
  | 'threshold';

export interface Ballot {
  /** Single-choice ballots: one option id. */
  single?: string;
  /** Approval ballots: all approved option ids. */
  multiple?: string[];
  /** Ranked ballots: option ids ordered most-preferred first. */
  ranked?: string[];
}

export interface CandidateResult {
  candidateId: string;
  votes: number;
  isWinner: boolean;
  seatsWon?: number;
  percentage?: number;
}

export interface RankedRound {
  round: number;
  /** Continuing (non-exhausted) ballots this round. */
  continuing: number;
  results: Array<{ candidateId: string; votes: number; isWinner: boolean; isEliminated: boolean }>;
  eliminatedCandidateId: string | null;
  /** Set when the last place was tied; the tie rule decides who is out. */
  tieBroken?: boolean;
}

export interface TallyResult {
  method: DecisionMethod;
  winners: string[];
  /** True when the outcome is unresolved (tie or no majority). */
  tied: boolean;
  tieNote?: string;
  results: CandidateResult[];
  rounds?: RankedRound[];
  /** Total ballots supplied. */
  ballots: number;
  /** Plain-language explanation of how the result was reached. */
  explanation: string;
}

/**
 * Documented tie rule (deterministic, shown to voters):
 * wherever a decision needs one option eliminated or declared ahead and
 * the counts are equal, the option whose id sorts LAST alphabetically is
 * treated as the loser. This makes outcomes reproducible — never random.
 */
const tieLoser = (ids: string[]) => ids.slice().sort().reverse()[0];

function base(
  method: DecisionMethod,
  results: CandidateResult[],
  ballots: number,
  explanation: string,
  extra: Partial<TallyResult> = {}
): TallyResult {
  const winners = results.filter(r => r.isWinner).map(r => r.candidateId);
  return {
    method,
    winners,
    tied: extra.tied ?? false,
    results,
    ballots,
    explanation,
    ...extra,
  };
}

/** Plurality / first-past-the-post: most votes wins; tie = no winner. */
export function plurality(ballots: Ballot[], options: { candidateIds: string[] }): TallyResult {
  const counts = new Map(options.candidateIds.map(id => [id, 0]));
  for (const b of ballots) if (b.single && counts.has(b.single)) counts.set(b.single, counts.get(b.single)! + 1);
  const results = options.candidateIds
    .map(id => ({ candidateId: id, votes: counts.get(id) ?? 0, isWinner: false }))
    .sort((a, b) => b.votes - a.votes);
  const top = results[0]?.votes ?? 0;
  const leaders = results.filter(r => r.votes === top && top > 0);
  const tied = leaders.length > 1;
  if (!tied && leaders[0]) leaders[0].isWinner = true;
  const explanation = tied
    ? `No winner: ${leaders.map(l => l.candidateId).join(' and ')} tied with ${top} vote${top === 1 ? '' : 's'} each. Most votes wins; a tie means no winner is declared.`
    : leaders[0]
      ? `${leaders[0].candidateId} wins with ${top} vote${top === 1 ? '' : 's'} — the most votes wins under plurality.`
      : 'No votes were counted, so there is no winner.';
  return base('plurality', results, ballots.length, explanation, { tied });
}

/** Approval voting: every approval counts; most approvals wins. */
export function approval(ballots: Ballot[], options: { candidateIds: string[] }): TallyResult {
  const counts = new Map(options.candidateIds.map(id => [id, 0]));
  for (const b of ballots) for (const id of b.multiple ?? []) if (counts.has(id)) counts.set(id, counts.get(id)! + 1);
  const results = options.candidateIds
    .map(id => ({ candidateId: id, votes: counts.get(id) ?? 0, isWinner: false }))
    .sort((a, b) => b.votes - a.votes);
  const top = results[0]?.votes ?? 0;
  const leaders = results.filter(r => r.votes === top && top > 0);
  const tied = leaders.length > 1;
  if (!tied && leaders[0]) leaders[0].isWinner = true;
  const explanation = tied
    ? `No winner: ${leaders.map(l => l.candidateId).join(' and ')} tied with ${top} approvals each.`
    : leaders[0]
      ? `${leaders[0].candidateId} wins with ${top} approval${top === 1 ? '' : 's'} — every option a voter approves of gets one point, and the most approved wins.`
      : 'No approvals were counted, so there is no winner.';
  return base('approval', results, ballots.length, explanation, { tied });
}

/** Majority: winner needs strictly more than half the counted votes. */
export function majority(ballots: Ballot[], options: { candidateIds: string[] }): TallyResult {
  const p = plurality(ballots, options);
  const total = p.results.reduce((s, r) => s + r.votes, 0);
  const leader = p.results[0];
  const hasMajority = !!leader && !p.tied && leader.votes > total / 2;
  const results = p.results.map(r => ({ ...r, isWinner: hasMajority && r.candidateId === leader?.candidateId }));
  const tied = !hasMajority;
  const explanation = hasMajority
    ? `${leader!.candidateId} wins outright with ${leader!.votes} of ${total} votes — more than half.`
    : total > 0
      ? `No majority: the leader has ${leader?.votes ?? 0} of ${total} votes, which is not more than half. No winner is declared.`
      : 'No votes were counted, so there is no winner.';
  return base('majority', results, ballots.length, explanation, { tied });
}

/**
 * Ranked choice (instant runoff). FIX vs the old inline implementation:
 * the threshold is a majority of CONTINUING ballots each round — a ballot
 * whose remaining ranks are all eliminated stops counting, instead of
 * still needing to be outvoted, which previously could produce no winner
 * (e.g. [A],[A],[B],[C],[C]).
 */
export function rankedChoice(ballots: Ballot[], options: { candidateIds: string[] }): TallyResult {
  const eliminated = new Set<string>();
  const rounds: RankedRound[] = [];
  let winner: string | null = null;

  while (!winner && eliminated.size < options.candidateIds.length) {
    // Every candidate is listed every round — a candidate with zero
    // first choices still shows as 0, and eliminated candidates stay
    // listed (marked) so result pages can show the whole ballot.
    const counts = new Map(options.candidateIds.filter(id => !eliminated.has(id)).map(id => [id, 0]));
    let continuing = 0;
    for (const b of ballots) {
      const valid = (b.ranked ?? []).find(id => !eliminated.has(id));
      if (valid) {
        continuing++;
        counts.set(valid, (counts.get(valid) ?? 0) + 1);
      }
    }
    if (continuing === 0) break;

    const continuingMajority = Math.floor(continuing / 2) + 1;
    const continuingResults = Array.from(counts.entries())
      .map(([candidateId, votes]) => ({ candidateId, votes, isWinner: false, isEliminated: false }))
      .sort((a, b) => b.votes - a.votes);
    const roundResults = [
      ...continuingResults,
      ...[...eliminated].map(candidateId => ({ candidateId, votes: 0, isWinner: false, isEliminated: true })),
    ];

    const leader = continuingResults[0] ?? null;
    if (leader && leader.votes >= continuingMajority) {
      leader.isWinner = true;
      winner = leader.candidateId;
      rounds.push({ round: rounds.length + 1, continuing, results: roundResults, eliminatedCandidateId: null });
      break;
    }

    if (continuingResults.length <= 1) break; // no one left to eliminate

    // Eliminate the last place among continuing candidates; break ties
    // deterministically.
    const minVotes = continuingResults[continuingResults.length - 1].votes;
    const tiedForLast = continuingResults.filter(r => r.votes === minVotes).map(r => r.candidateId);
    const loser = tieLoser(tiedForLast);
    eliminated.add(loser);
    rounds.push({
      round: rounds.length + 1,
      continuing,
      results: roundResults.map(r => ({ ...r, isEliminated: r.isEliminated || r.candidateId === loser })),
      eliminatedCandidateId: loser,
      tieBroken: tiedForLast.length > 1,
    });
  }

  const final = rounds[rounds.length - 1];
  const results = (final?.results ?? options.candidateIds.map(candidateId => ({ candidateId, votes: 0 })))
    .map(r => ({ candidateId: r.candidateId, votes: r.votes, isWinner: r.candidateId === winner }))
    .sort((a, b) => b.votes - a.votes);

  let explanation: string;
  if (winner && rounds.length === 1) {
    explanation = `${winner} wins in round 1 with a majority of the votes still in play.`;
  } else if (winner) {
    const path = rounds
      .filter(r => r.eliminatedCandidateId)
      .map(r => r.eliminatedCandidateId)
      .join(', then ');
    explanation = `${winner} wins in round ${rounds.length}. Lowest-ranked option eliminated each round (${path}); voters for an eliminated option move to their next choice. A ballot with no remaining choices stops counting.`;
    if (rounds.some(r => r.tieBroken)) {
      explanation += ' Ties for last place are broken deterministically: the option whose id sorts last is eliminated.';
    }
  } else {
    explanation = 'No option reached a majority of the votes still in play, so no winner is declared.';
  }

  return base('ranked-choice', results, ballots.length, explanation, { tied: !winner, rounds });
}

/**
 * Single transferable vote, several seats (D9, governance.md 3.6):
 * Scottish council rules (2007) — Weighted Inclusive Gregory Method.
 * Droop quota floor(valid/(seats+1))+1. An elected candidate's surplus
 * transfers at ballotValue × surplus/votes, truncated to 5 decimals;
 * surpluses transfer largest first. With nobody at quota the lowest
 * candidate is excluded. Every tie is broken by drawOrder over the tied
 * ids (deterministic, published) — the last in that order loses.
 * Needs `tieSeed` (the election poll id) so every device breaks ties
 * the same way.
 */
export function stv(
  ballots: Ballot[],
  options: { candidateIds: string[]; seats: number; tieSeed: string },
): TallyResult {
  const seats = Math.max(1, options.seats);
  const ids = options.candidateIds;
  const weights = ballots.map(() => 1);
  const elected = new Set<string>();
  const excluded = new Set<string>();
  const rounds: RankedRound[] = [];
  const quota = Math.floor(ballots.length / (seats + 1)) + 1;
  const trunc5 = (v: number) => Math.floor(v * 100000) / 100000;

  const tieLoserStv = (tied: string[]) => {
    const order = drawOrder(options.tieSeed, tied);
    return order[order.length - 1];
  };

  let guard = 0;
  while (elected.size < seats && guard++ < 1000) {
    const continuing = ids.filter((id) => !elected.has(id) && !excluded.has(id));
    if (continuing.length === 0) break;
    if (continuing.length <= seats - elected.size) {
      for (const id of continuing) elected.add(id);
      break;
    }
    const votes = new Map<string, number>(continuing.map((id) => [id, 0]));
    let nonTransferable = 0;
    for (let i = 0; i < ballots.length; i++) {
      const next = (ballots[i].ranked ?? []).find(
        (id) => !elected.has(id) && !excluded.has(id),
      );
      // An elected candidate keeps their ballots only until the surplus
      // transfers — ballots stay with them this round.
      const own = (ballots[i].ranked ?? []).find((id) => continuing.includes(id) || elected.has(id));
      if (next !== undefined) votes.set(next, (votes.get(next) ?? 0) + weights[i]);
      else if (own !== undefined && elected.has(own)) {
        // stays with the elected candidate pending transfer (WIGM)
      } else nonTransferable += weights[i];
    }
    // WIGM: ballots already count for the elected holder; their tally is
    // the weight that reached them. Recompute including elected piles so
    // the round display shows the real standing.
    const over = continuing.filter((id) => (votes.get(id) ?? 0) >= quota)
      .sort((a, b) => (votes.get(b)! - votes.get(a)!) || (a < b ? -1 : 1));

    const roundResults = ids.map((candidateId) => ({
      candidateId,
      votes: votes.get(candidateId) ?? 0,
      isWinner: elected.has(candidateId) || over.includes(candidateId),
      isEliminated: excluded.has(candidateId),
    })).sort((a, b) => b.votes - a.votes);

    if (over.length === 0) {
      // Exclude the lowest continuing candidate.
      const minVotes = Math.min(...continuing.map((id) => votes.get(id)!));
      const tied = continuing.filter((id) => votes.get(id)! === minVotes);
      const loser = tieLoserStv(tied);
      excluded.add(loser);
      rounds.push({
        round: rounds.length + 1,
        continuing: ballots.length - nonTransferable,
        results: roundResults.map((r) => ({ ...r, isEliminated: r.isEliminated || r.candidateId === loser })),
        eliminatedCandidateId: loser,
        tieBroken: tied.length > 1,
      });
      continue;
    }

    // Elect everyone at quota; transfer the largest surplus per round.
    for (const id of over) elected.add(id);
    rounds.push({
      round: rounds.length + 1,
      continuing: ballots.length - nonTransferable,
      results: roundResults,
      eliminatedCandidateId: null,
      tieBroken: false,
    });
    if (elected.size >= seats) break;

    // Largest surplus transfers first (Scottish order).
    const id = over[0];
    const pile = votes.get(id)!;
    const surplus = pile - quota;
    if (surplus > 0) {
      const frac = surplus / pile;
      for (let i = 0; i < ballots.length; i++) {
        const holder = (ballots[i].ranked ?? []).find((c) => !excluded.has(c));
        if (holder === id) weights[i] = trunc5(weights[i] * frac);
      }
    } else {
      // No surplus to transfer — ballots parked with the elected
      // candidate stop moving (they already did their work).
      for (let i = 0; i < ballots.length; i++) {
        const holder = (ballots[i].ranked ?? []).find((c) => !excluded.has(c));
        if (holder === id) weights[i] = 0;
      }
    }
  }

  const winners = ids.filter((id) => elected.has(id));
  const lastRound = rounds[rounds.length - 1];
  const results = (lastRound?.results ?? ids.map((candidateId) => ({ candidateId, votes: 0 })))
    .map((r) => ({ ...r, votes: r.votes, isWinner: elected.has(r.candidateId), seatsWon: elected.has(r.candidateId) ? 1 : 0 }))
    .sort((a, b) => Number(b.isWinner) - Number(a.isWinner) || b.votes - a.votes);

  const explanation = winners.length
    ? `${winners.join(', ')} elected to ${winners.length} seat${winners.length === 1 ? '' : 's'} under single transferable vote: quota ${quota} of ${ballots.length} ballots. ` +
      `Each seat a candidate wins moves the spare part of their ballots to the next choice on each ballot; when nobody reaches the quota the lowest candidate is removed and their ballots move on. ` +
      `Ties are broken by a deterministic draw order published with the election.`
    : `No candidate reached the quota of ${quota} and the seats could not be filled.`;

  return base('stv', results, ballots.length, explanation, {
    tied: winners.length === 0,
    rounds,
  });
}

/** D'Hondt proportional allocation over `seats` seats. */
export function dhondt(ballots: Ballot[], options: { candidateIds: string[]; seats: number }): TallyResult {
  const seats = Math.max(1, options.seats);
  const votes = new Map(options.candidateIds.map(id => [id, 0]));
  for (const b of ballots) if (b.single && votes.has(b.single)) votes.set(b.single, votes.get(b.single)! + 1);
  const won = new Map(options.candidateIds.map(id => [id, 0]));
  for (let s = 0; s < seats; s++) {
    let best = -1, bestId: string | null = null;
    for (const id of options.candidateIds) {
      const q = votes.get(id)! / (won.get(id)! + 1);
      if (q > best) { best = q; bestId = id; }
    }
    if (bestId && best > 0) won.set(bestId, won.get(bestId)! + 1);
  }
  const total = ballots.length;
  const results = options.candidateIds
    .map(id => ({
      candidateId: id,
      votes: votes.get(id) ?? 0,
      seatsWon: won.get(id) ?? 0,
      isWinner: (won.get(id) ?? 0) > 0,
      percentage: total > 0 ? ((votes.get(id) ?? 0) / total) * 100 : 0,
    }))
    .sort((a, b) => b.seatsWon - a.seatsWon || b.votes - a.votes);
  const explanation =
    `D'Hondt allocation of ${seats} seat${seats === 1 ? '' : 's'}: each seat goes to the option with the highest votes÷(seats won + 1) quotient, repeatedly.`;
  return base('dhondt', results, ballots.length, explanation);
}

/** Threshold rule — used for agenda seconding, not for picking winners. */
export function threshold(
  supportCount: number,
  options: { required: number; label?: string }
): TallyResult {
  const met = supportCount >= options.required;
  const results: CandidateResult[] = [
    { candidateId: 'support', votes: supportCount, isWinner: met },
  ];
  const explanation = met
    ? `${options.label ?? 'Item'} reached the bar: ${supportCount} of ${options.required} needed supported it.`
    : `${options.label ?? 'Item'} has ${supportCount} of the ${options.required} supporters needed to move forward.`;
  return base('threshold', results, supportCount, explanation, { tied: !met });
}

/** Dispatch on method. Ballots must already be normalized. */
export function tally(
  method: DecisionMethod,
  ballots: Ballot[],
  options: { candidateIds: string[]; seats?: number; tieSeed?: string }
): TallyResult {
  switch (method) {
    case 'plurality': return plurality(ballots, options);
    case 'approval': return approval(ballots, options);
    case 'majority': return majority(ballots, options);
    case 'ranked-choice': return rankedChoice(ballots, options);
    case 'dhondt': return dhondt(ballots, { candidateIds: options.candidateIds, seats: options.seats ?? 5 });
    case 'stv': return stv(ballots, { candidateIds: options.candidateIds, seats: options.seats ?? 1, tieSeed: options.tieSeed ?? '' });
    case 'threshold':
      throw new Error('Use threshold(supportCount, {required}) directly.');
  }
}

/** Run the same ballots through several methods — compare outcomes. */
export function compare(
  methods: DecisionMethod[],
  ballots: Ballot[],
  options: { candidateIds: string[]; seats?: number }
): Record<string, TallyResult> {
  const out: Record<string, TallyResult> = {};
  for (const m of methods) {
    if (m === 'threshold') continue;
    out[m] = tally(m, ballots, options);
  }
  return out;
}

export function labelDecisionExplanation(explanation: string | null | undefined, options: readonly { id: string; text: string }[]): string {
  const labels = new Map(options.map(option => [option.id, option.text]));
  return (explanation ?? '').split(/([\s,();.]+)/).map(part => labels.get(part) ?? part).join('');
}
