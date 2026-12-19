/**
 * Shared election tally — the exact computation
 * GET /api/elections/[id]/results uses, extracted so the public recount
 * route (…/tally) returns identical totals.
 */
import { electionVoteQuery } from './hybrid-storage-election';
import { electionCandidateIds, validateElectionBallot } from './community-election';
import { plurality, majority, rankedChoice, dhondt } from './decisions';
import type { Ballot, TallyResult } from './decisions';

/** A stored vote carries candidateIds[] (plurality/majority/D'Hondt) or
    rankedChoices[] (ranked choice). */
const toBallot = (v: any): Ballot => ({
  single: v.candidateIds?.[0],
  multiple: v.candidateIds,
  ranked: (v.rankedChoices ?? [])
    .slice()
    .sort((a: any, b: any) => a.rank - b.rank)
    .map((c: any) => c.candidateId),
});

const countFirstChoice = (candidateId: string, ballots: Ballot[]) =>
  ballots.filter(b => b.single === candidateId || b.ranked?.[0] === candidateId).length;

export async function computeElectionTally(
  election: any,
  opts: { ballots?: Ballot[] } = {},
): Promise<{
  ballots: Ballot[];
  totalVotes: number;
  tallyResult: TallyResult | null;
  approved: any[];
  candidateMap: Map<string, any>;
}> {
  const approved = (election.candidates ?? []).filter((c: any) => c.approved)
    .sort((a: any, b: any) => (a.name ?? '').localeCompare(b.name ?? ''));

  // Only ballots from the snapshotted electorate count — one per
  // voter, and only their first ballot that passes the same validation
  // the vote route applies (snapshot candidate set included). Stray or
  // malformed stored records cannot change a result. Anonymous
  // elections pass pre-decrypted ballots (opts.ballots): eligibility is
  // enforced by the blind-token round, not the voter-id filter.
  let ballots: Ballot[];
  if (opts.ballots) {
    ballots = opts.ballots;
  } else {
    const votes = await electionVoteQuery.all(election.id);
    const eligible = Array.isArray(election.eligibleVoterIds) ? new Set(election.eligibleVoterIds) : null;
    const byVoter = new Map<string, Ballot>();
    for (const v of votes) {
      if (typeof v.voterId !== 'string' || v.voterId.length === 0) continue;
      if (byVoter.has(v.voterId)) continue;
      if (eligible && !eligible.has(v.voterId)) continue;
      try {
        const valid = validateElectionBallot(election, {
          candidateIds: v.candidateIds,
          rankedChoices: v.rankedChoices,
        });
        byVoter.set(v.voterId, toBallot(valid));
      } catch {
        // Invalid ballot — keep scanning for this voter's first valid one.
      }
    }
    ballots = [...byVoter.values()];
  }
  const candidateIds = electionCandidateIds(election);

  let tallyResult: TallyResult | null;
  switch (election.electionType) {
    case 'FIRST_PAST_THE_POST':
      tallyResult = plurality(ballots, { candidateIds });
      break;
    case 'RANKED_CHOICE':
      tallyResult = rankedChoice(ballots, { candidateIds });
      break;
    case 'MAJORITY':
      tallyResult = majority(ballots, { candidateIds });
      break;
    case 'PROPORTIONAL_REPRESENTATION':
      tallyResult = dhondt(ballots, {
        candidateIds,
        seats: election.metadata?.totalSeats || 5,
      });
      break;
    default:
      tallyResult = null;
  }

  const candidateMap = new Map<string, any>(
    approved.map((c: any) => [c.id, { id: c.id, name: c.name, imageUrl: c.imageUrl, voteCount: countFirstChoice(c.id, ballots) }])
  );
  // Total = valid ballots cast by unique eligible voters.
  return { ballots, totalVotes: ballots.length, tallyResult, approved, candidateMap };
}

/**
 * The number "Ballots cast" and the index card's "Votes" display: the
 * ballots that actually count — attributed: unique valid ballots from
 * the snapshotted electorate (stray/invalid records do not count);
 * anonymous: unlocked choices once counting is allowed (submitted
 * ballots while still sealed, matching the poll detail response).
 */
export async function countedBallotCount(election: any): Promise<number> {
  if (election.anonymous === true) {
    const { serverView } = await import('./records/server-view');
    const { anonTally } = await import('../../lib/core/voting/anon');
    const tally = await anonTally(serverView, 'election', election.id, Date.now());
    return tally.phase === 'closed' ? tally.choices.length : tally.ballots;
  }
  const { totalVotes } = await computeElectionTally(election);
  return totalVotes;
}
