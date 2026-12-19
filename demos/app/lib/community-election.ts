// Community election rules — pure, browser-safe, shared by API and UI.

export type SupportedCommunityElectionType =
  | 'FIRST_PAST_THE_POST'
  | 'MAJORITY'
  | 'RANKED_CHOICE';

export const SUPPORTED_COMMUNITY_ELECTION_TYPES: SupportedCommunityElectionType[] = [
  'FIRST_PAST_THE_POST',
  'MAJORITY',
  'RANKED_CHOICE',
];

export type ElectionStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'SCHEDULED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'REJECTED';

export class ElectionBallotError extends Error {
  readonly status = 400;
}

interface ElectionLike {
  status?: string;
  startDate?: string | null;
  endDate?: string | null;
  electionType?: string;
  type?: string;
  candidateSnapshotIds?: string[] | null;
  candidates?: Array<{ id: string; approved?: boolean }>;
}

/** Wall-clock status: stored status wins for terminal/draft states. */
export function effectiveElectionStatus(election: ElectionLike, now: number = Date.now()): ElectionStatus {
  const stored = election.status as ElectionStatus;
  if (stored === 'CANCELLED' || stored === 'DRAFT' || stored === 'COMPLETED' || stored === 'REJECTED') {
    return stored;
  }
  const start = election.startDate ? new Date(election.startDate).getTime() : null;
  const end = election.endDate ? new Date(election.endDate).getTime() : null;
  if (start !== null && now < start) return 'SCHEDULED';
  if (end !== null && now >= end) return 'COMPLETED';
  if (stored === 'PENDING_APPROVAL') return stored;
  return 'IN_PROGRESS';
}

export function isElectionVotingOpen(election: ElectionLike, now: number = Date.now()): boolean {
  return effectiveElectionStatus(election, now) === 'IN_PROGRESS';
}

const electionType = (e: ElectionLike) => (e.electionType ?? e.type) as string;

/** The candidate set a ballot may name: the scheduled snapshot, else currently approved. */
export function electionCandidateIds(election: ElectionLike): string[] {
  if (Array.isArray(election.candidateSnapshotIds) && election.candidateSnapshotIds.length > 0) {
    return election.candidateSnapshotIds;
  }
  return (election.candidates ?? []).filter((c) => c.approved).map((c) => c.id);
}

export function validateElectionBallot(
  election: ElectionLike,
  input: { candidateIds?: unknown; rankedChoices?: unknown }
): { candidateIds: string[]; rankedChoices: { candidateId: string; rank: number }[] } {
  const allowed = new Set(electionCandidateIds(election));
  const type = electionType(election);

  if (type === 'RANKED_CHOICE') {
    if (!Array.isArray(input.rankedChoices) || input.rankedChoices.length < 1) {
      throw new ElectionBallotError('Ranked ballots must rank at least one candidate');
    }
    const seen = new Set<string>();
    const ranks = new Set<number>();
    const rankedChoices = (input.rankedChoices as any[]).map((rc) => {
      const candidateId = rc?.candidateId;
      const rank = rc?.rank;
      if (typeof candidateId !== 'string' || !allowed.has(candidateId)) {
        throw new ElectionBallotError('Ballot names a candidate that is not on this ballot');
      }
      if (!Number.isInteger(rank) || (rank as number) < 1) {
        throw new ElectionBallotError('Ranks must be positive integers');
      }
      if (seen.has(candidateId)) throw new ElectionBallotError('Each candidate may be ranked once');
      if (ranks.has(rank as number)) throw new ElectionBallotError('Ranks must be unique');
      seen.add(candidateId);
      ranks.add(rank as number);
      return { candidateId, rank: rank as number };
    });
    // Ranks must be contiguous 1..N.
    const sorted = [...ranks].sort((a, b) => a - b);
    for (let i = 0; i < sorted.length; i++) {
      if (sorted[i] !== i + 1) throw new ElectionBallotError('Ranks must be contiguous starting at 1');
    }
    return { candidateIds: rankedChoices.map((r) => r.candidateId), rankedChoices };
  }

  if (type === 'FIRST_PAST_THE_POST' || type === 'MAJORITY') {
    if (!Array.isArray(input.candidateIds) || input.candidateIds.length !== 1) {
      throw new ElectionBallotError('Choose exactly one candidate');
    }
    const candidateId = input.candidateIds[0];
    if (typeof candidateId !== 'string' || !allowed.has(candidateId)) {
      throw new ElectionBallotError('Ballot names a candidate that is not on this ballot');
    }
    return { candidateIds: [candidateId], rankedChoices: [] };
  }

  throw new ElectionBallotError('This election method is not supported');
}
