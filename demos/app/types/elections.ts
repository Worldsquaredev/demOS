/**
 * Community election contract shared by the API and the UI.
 * Dates cross the wire as ISO strings; eligibility snapshots
 * (eligibleVoterIds) and candidate ownership ids are server-internal
 * and deliberately absent here.
 */

export type ElectionType =
  | 'FIRST_PAST_THE_POST'
  | 'RANKED_CHOICE'
  | 'MAJORITY'
  | 'PROPORTIONAL_REPRESENTATION';

// Canonical lifecycle — kept in sync with lib/community-election.ts.
export type ElectionStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'SCHEDULED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'REJECTED';

export interface Candidate {
  id: string;
  /** Present only to the server; never serialized to clients. */
  userId?: string;
  name: string;
  bio?: string;
  imageUrl?: string | null;
  approved: boolean;
  approvedAt?: string | null;
  /** Present only to the server; never serialized to clients. */
  approvedBy?: string | null;
  /** True when the signed-in viewer owns this nomination. */
  isMine?: boolean;
  termApprovals?: { termId: string; approved: boolean }[];
  createdAt?: string;
}

export interface ElectionTerm {
  id: string;
  content: string;
  version: number;
  createdAt?: string;
}

// Stored shape is the plain string list (the phone's canonical form);
// 0.1.5 records carried ElectionTerm objects — the API normalizes them
// on the way out (lib/core/records/views electionTerms).

export interface Election {
  id: string;
  title: string;
  description?: string;
  /** Voting method — responses use `electionType`, never `type`. */
  electionType: ElectionType;
  status: ElectionStatus;
  isPublic: boolean;
  isAnonymous: boolean;
  startDate: string;
  endDate: string;
  createdAt: string;
  updatedAt?: string;
  createdBy: string;
  communityId: string;
  /** Electorate size snapshotted at scheduling; null before that. */
  eligibleVoterCount?: number | null;
  candidates: Candidate[];
  terms: string[];
  /** Response-only server flags. */
  _count?: { candidates?: number; votes?: number };
  canManage?: boolean;
  canNominate?: boolean;
  viewerEligible?: boolean;
  statusHistory?: { from: string; to: string; at: string }[];
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

export interface Vote {
  id: string;
  electionId: string;
  voterId: string;
  isAnonymous: boolean;
  candidateIds?: string[];
  rankedChoices: {
    candidateId: string;
    rank: number;
  }[];
  createdAt: Date | string;
  ipAddress?: string;
  userAgent?: string;
}

export interface ElectionResult {
  electionId: string;
  totalVotes: number;
  results: {
    candidateId: string;
    candidateName: string;
    votes: number;
    percentage: number;
    isWinner: boolean;
  }[];
  rounds?: any[]; // For ranked-choice or multi-round elections
  calculatedAt: Date | string;
}
