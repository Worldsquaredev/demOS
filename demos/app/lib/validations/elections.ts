import { z } from "zod";
import { SUPPORTED_COMMUNITY_ELECTION_TYPES } from "@/lib/community-election";

/**
 * Schemas mirror the API contracts exactly — the server enforces them
 * with .strict(), so client validation rejects the same payloads early.
 * See api/elections/route.ts and api/elections/[electionId]/route.ts.
 */
const electionTypeEnum = z.enum(SUPPORTED_COMMUNITY_ELECTION_TYPES as [string, ...string[]]);

export const createElectionSchema = z.object({
  title: z.string().min(3, "Title must be at least 3 characters").max(100),
  description: z.string().min(10, "Description must be at least 10 characters").max(5000),
  type: electionTypeEnum,
  startDate: z.string().datetime(),
  endDate: z.string().datetime(),
  isPublic: z.boolean().default(true),
  isAnonymous: z.boolean().default(true),
  terms: z.array(z.string().min(1).max(1000)).min(1).max(20),
  communityId: z.string().min(1),
}).strict();

export const updateElectionSchema = z.object({
  title: z.string().min(3).max(100).optional(),
  description: z.string().min(10).max(5000).optional(),
  electionType: electionTypeEnum.optional(),
  startDate: z.string().datetime().optional(),
  endDate: z.string().datetime().optional(),
  isPublic: z.boolean().optional(),
  isAnonymous: z.boolean().optional(),
  terms: z.array(z.string().min(1).max(1000)).min(1).max(20).optional(),
}).strict();

// Candidate nominations are self-nominations — no userId field.
export const candidateSchema = z.object({
  name: z.string().min(2, "Candidate name must be at least 2 characters").max(100),
  bio: z.string().max(2000).optional(),
  imageUrl: z.string().url().max(2000).optional(),
}).strict();

export const updateCandidateSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  bio: z.string().max(2000).optional(),
  imageUrl: z.string().url().max(2000).optional().or(z.literal("")),
  approved: z.boolean().optional(),
}).strict();

export const rankedChoiceSchema = z.object({
  candidateId: z.string(),
  rank: z.number().int().positive("Rank must be a positive number"),
});

export const voteSchema = z.object({
  candidateIds: z.array(z.string()).optional(),
  rankedChoices: z.array(rankedChoiceSchema).optional(),
  isAnonymous: z.boolean().default(true),
}).refine(
  (data) => {
    // Either candidateIds or rankedChoices must be provided, but not both
    const hasCandidateIds = data.candidateIds && data.candidateIds.length > 0;
    const hasRankedChoices = data.rankedChoices && data.rankedChoices.length > 0;
    return (hasCandidateIds || hasRankedChoices) && !(hasCandidateIds && hasRankedChoices);
  },
  {
    message: "Either provide candidateIds or rankedChoices, but not both",
    path: ["candidateIds"],
  }
);

// Canonical lifecycle statuses — same union as types/elections.ts.
const statusEnum = z.enum([
  "DRAFT",
  "PENDING_APPROVAL",
  "SCHEDULED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
  "REJECTED",
]);

export const electionFiltersSchema = z.object({
  status: statusEnum.optional(),
  type: electionTypeEnum.optional(),
  search: z.string().optional(),
  page: z.number().int().positive().default(1),
  limit: z.number().int().positive().max(50).default(10),
  sortBy: z.string().optional(),
});

// Export types
export type CreateElectionInput = z.infer<typeof createElectionSchema>;
export type UpdateElectionInput = z.infer<typeof updateElectionSchema>;
export type CandidateInput = z.infer<typeof candidateSchema>;
export type UpdateCandidateInput = z.infer<typeof updateCandidateSchema>;
export type RankedChoiceInput = z.infer<typeof rankedChoiceSchema>;
export type VoteInput = z.infer<typeof voteSchema>;
export type ElectionFilters = z.infer<typeof electionFiltersSchema>;
