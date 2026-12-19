/**
 * Utility functions for the election votes API
 */

import { z } from 'zod';
import crypto from 'crypto';
import { electionStorage, electionVoteQuery } from '@/lib/hybrid-storage-election';
import { communityStorage } from '@/lib/hybrid-storage-community';

/** Expected operational failure — carries the HTTP status to answer with
    instead of collapsing to a generic 500. */
export class ElectionOpError extends Error {
  constructor(public status: number, msg: string) {
    super(msg);
  }
}

// Define schema to avoid import conflicts
export const castVoteSchema = z.object({
  candidateIds: z.array(z.string()).optional(),
  rankedChoices: z.array(z.object({
    candidateId: z.string(),
    rank: z.number()
  })).optional(),
  isAnonymous: z.boolean().default(false),
}).refine(
  (data) => {
    const hasCandidateIds = data.candidateIds && data.candidateIds.length > 0;
    const hasRankedChoices = data.rankedChoices && data.rankedChoices.length > 0;
    return (hasCandidateIds || hasRankedChoices) && !(hasCandidateIds && hasRankedChoices);
  },
  {
    message: "Either provide candidateIds or rankedChoices, but not both",
    path: ["candidateIds"],
  }
);

export type CastVoteInput = z.infer<typeof castVoteSchema>;

// Rate limiting configuration
export const RATE_LIMIT = {
  windowMs: 60 * 1000, // 1 minute
  max: 5 // 5 requests per minute
};

/**
 * Generate a verification hash for vote data
 * @param data Data to hash
 * @returns SHA-256 hash of the data
 */
export const generateVerificationHash = (data: any): string => {
  const hash = crypto.createHash('sha256');
  hash.update(JSON.stringify(data));
  return hash.digest('hex');
};

/**
 * Check if an election exists and is in a valid state for voting operations
 * @param electionId Election ID to check
 * @returns Election data if found
 * @throws Error if election is not in a valid state
 */
export async function validateElection(electionId: string) {
  const election = await electionStorage.get(electionId);
  if (!election) {
    throw new ElectionOpError(404, 'Election not found');
  }

  const now = Date.now();
  if (election.status === 'DRAFT') {
    throw new ElectionOpError(400, 'This election is still a draft');
  }
  if (election.status === 'CANCELLED' || election.status === 'COMPLETED' || election.status === 'REJECTED') {
    throw new ElectionOpError(400, 'This election is finished');
  }
  if (election.startDate && now < new Date(election.startDate).getTime()) {
    throw new ElectionOpError(400, 'Election has not started yet');
  }
  if (election.endDate && now >= new Date(election.endDate).getTime()) {
    throw new ElectionOpError(400, 'Election has already ended');
  }

  // Ballots are only accepted while the election is scheduled or in
  // progress — drafts and terminal states can never take votes.
  if (election.status !== 'SCHEDULED' && election.status !== 'IN_PROGRESS') {
    throw new ElectionOpError(400, 'Election is not accepting votes');
  }

  return election;
}

/**
 * Only the snapshotted electorate may vote; joining later does not make
 * you eligible for an election already scheduled. Elections stored
 * before snapshots existed fall back to current membership.
 * @throws ElectionOpError 403 when the voter is not eligible
 */
export async function assertEligible(election: any, userId: string) {
  if (Array.isArray(election.eligibleVoterIds)) {
    if (!election.eligibleVoterIds.includes(userId)) {
      throw new ElectionOpError(403, 'You were not eligible when this election opened.');
    }
    return;
  }
  if (election.communityId) {
    const member = await communityStorage.isMember(election.communityId, userId).catch(() => false);
    if (!member) {
      throw new ElectionOpError(403, 'Community members only');
    }
  }
}

/**
 * Check if a user has already voted in an election
 * @param electionId Election ID
 * @param userId User ID (DID under SIWE)
 * @returns Existing vote if found, null if not found
 */
export async function getUserVote(electionId: string, userId: string) {
  const votes = await electionVoteQuery.all(electionId);
  const mine = votes.find((v: any) => v.voterId === userId) ?? null;
  if (!mine) return null;
  // rankedChoices used to be a join — embedded now, already sorted by rank
  return {
    ...mine,
    rankedChoices: [...(mine.rankedChoices ?? [])].sort((a: any, b: any) => a.rank - b.rank),
  };
}
