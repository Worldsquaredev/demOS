import { z } from "zod";

export const candidateSchema = z.object({
  id: z.string().min(1, "Candidate ID is required"),
  name: z.string().min(1, "Name is required"),
  description: z.string().optional(),
  imageUrl: z.string().url().optional(),
});

export const rankedChoiceSchema = z.object({
  candidateId: z.string().min(1, "Candidate ID is required"),
  rank: z.number().int().positive("Rank must be a positive integer"),
});

export const createElectionSchema = z.object({
  title: z.string().min(1, "Title is required"),
  description: z.string().optional(),
  startDate: z.string().datetime(),
  endDate: z.string().datetime(),
  type: z.enum(["FIRST_PAST_POST", "RANKED_CHOICE", "MAJORITY", "PROPORTIONAL_REPRESENTATION"]),
  isAnonymous: z.boolean().default(false),
  candidates: z.array(candidateSchema).min(1, "At least one candidate is required"),
  organizationId: z.string().min(1, "Organization ID is required"),
});

export const updateElectionSchema = createElectionSchema.partial().extend({
  id: z.string().min(1, "Election ID is required"),
  status: z.enum(["DRAFT", "PENDING", "VOTING", "CLOSED", "CANCELLED"]).optional(),
});

export const voteSchema = z.object({
  candidateIds: z.array(z.string()).optional(),
  rankedChoices: z.array(rankedChoiceSchema).optional(),
  isAnonymous: z.boolean().default(false),
  ipAddress: z.string().optional(),
  userAgent: z.string().optional(),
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
).refine(
  (data) => {
    if (!data.rankedChoices) return true;
    const ranks = data.rankedChoices.map(choice => choice.rank);
    return new Set(ranks).size === ranks.length;
  },
  {
    message: "Ranks must be unique",
    path: ["rankedChoices"],
  }
);

// Types
export type Candidate = z.infer<typeof candidateSchema>;
export type RankedChoiceInput = z.infer<typeof rankedChoiceSchema>;
export type CreateElectionInput = z.infer<typeof createElectionSchema>;
export type UpdateElectionInput = z.infer<typeof updateElectionSchema>;
export type VoteInput = z.infer<typeof voteSchema>;
