import { z } from 'zod';
import { 
  AuthorSchema, 
  CRDTMetadataSchema, 
  TagSchema,
  type Author,
  type CRDTMetadata,
  type Tag
} from './common';

export const PollVisibilitySchema = z.enum(['public', 'unlisted', 'private']);
export const PollStatusSchema = z.enum(['draft', 'active', 'closed', 'archived']);

export const PollSchema = z.object({
  id: z.string().uuid(),
  title: z.string().min(1).max(200),
  description: z.string().min(1).max(5000).optional(),
  author: AuthorSchema,
  options: z.array(z.string()).min(2),
  allowMultiple: z.boolean().default(false),
  allowChangeVote: z.boolean().default(true),
  visibility: PollVisibilitySchema.default('public'),
  status: PollStatusSchema.default('draft'),
  tags: z.array(TagSchema).default([]),
  startTime: z.number().optional(),
  endTime: z.number().optional(),
  // CRDT metadata
  metadata: CRDTMetadataSchema,
  // Voting results (computed, not stored directly in CRDT)
  results: z.record(z.string(), z.number()).default({}).optional(),
  participantCount: z.number().int().min(0).default(0).optional()
});

export type PollVisibility = z.infer<typeof PollVisibilitySchema>;
export type PollStatus = z.infer<typeof PollStatusSchema>;
export type Poll = z.infer<typeof PollSchema>;

// Helper functions for working with polls
import { CryptoUtilsViem } from '../../crypto';

export const createPoll = (data: Omit<Poll, 'id' | 'createdAt' | 'metadata' | 'status'>, author: Author): Omit<Poll, 'metadata'> => {
  const now = Date.now();
  return {
    ...data,
    id: crypto.randomUUID(),
    author,
    status: 'draft',
    startTime: data.startTime || now,
    endTime: data.endTime || (data.startTime ? data.startTime + (7 * 24 * 60 * 60 * 1000) : now + (7 * 24 * 60 * 60 * 1000)),
    results: {},
    participantCount: 0
  };
};

// Wallet-based signing helper
export const createSignedPoll = async (
  data: Omit<Poll, 'id' | 'createdAt' | 'metadata' | 'status'>,
  author: Author,
  publicKey: string,
  address?: string,
  vectorClock: Record<string, number> = {},
  previousCid?: string
) => {
  const now = Date.now();
  const poll = {
    ...data,
    id: crypto.randomUUID(),
    author,
    status: 'draft',
    startTime: data.startTime || now,
    endTime: data.endTime || (data.startTime ? data.startTime + (7 * 24 * 60 * 60 * 1000) : now + (7 * 24 * 60 * 60 * 1000)),
    results: {},
    participantCount: 0
  };
  return await CryptoUtilsViem.createSignedObject(poll, undefined, publicKey, vectorClock, previousCid, address);
};

export const updatePoll = (existing: Poll, updates: Partial<Omit<Poll, 'id' | 'author' | 'metadata'>>): Omit<Poll, 'metadata'> => {
  return {
    ...existing,
    ...updates,
    // Ensure status transitions are valid
    status: updates.status || existing.status
  };
};

// Validation functions
export const validatePoll = (data: unknown): { success: boolean; data?: Poll; error?: string } => {
  try {
    const result = PollSchema.safeParse(data);
    if (!result.success) {
      return { 
        success: false, 
        error: result.error.errors.map(e => `${e.path.join('.')}: ${e.message}`).join(', ') 
      };
    }
    
    // Validate start/end times if both are present
    if (result.data.startTime && result.data.endTime && result.data.startTime >= result.data.endTime) {
      return { 
        success: false, 
        error: 'End time must be after start time' 
      };
    }
    
    return { success: true, data: result.data };
  } catch (error) {
    return { 
      success: false, 
      error: error instanceof Error ? error.message : 'Unknown error validating poll' 
    };
  }
};

// Helper to check if a poll is currently active
export const isPollActive = (poll: Pick<Poll, 'status' | 'startTime' | 'endTime'>): boolean => {
  if (poll.status !== 'active') return false;
  
  const now = Date.now();
  const hasStarted = !poll.startTime || now >= poll.startTime;
  const hasEnded = poll.endTime && now > poll.endTime;
  
  return hasStarted && !hasEnded;
};

// Helper to check if a user can vote on a poll
export const canVoteOnPoll = (
  poll: Pick<Poll, 'status' | 'startTime' | 'endTime' | 'allowChangeVote'>,
  hasVoted: boolean
): { canVote: boolean; reason?: string } => {
  if (poll.status !== 'active') {
    return { canVote: false, reason: 'Poll is not active' };
  }
  
  const now = Date.now();
  
  if (poll.startTime && now < poll.startTime) {
    return { canVote: false, reason: 'Voting has not started yet' };
  }
  
  if (poll.endTime && now > poll.endTime) {
    return { canVote: false, reason: 'Voting has ended' };
  }
  
  if (hasVoted && !poll.allowChangeVote) {
    return { canVote: false, reason: 'Changing vote is not allowed' };
  }
  
  return { canVote: true };
};

// Helper to calculate poll results
export const calculatePollResults = (
  votes: Array<{ choice: number | number[] | Record<string, number>; weight?: number }>,
  options: string[]
): Record<string, number> => {
  const results: Record<string, number> = {};
  
  // Initialize all options with 0
  options.forEach((_, index) => {
    results[index] = 0;
  });
  
  // Count votes
  votes.forEach(vote => {
    const weight = vote.weight || 1;
    
    // Handle different vote types
    if (typeof vote.choice === 'number') {
      // Single choice
      if (vote.choice >= 0 && vote.choice < options.length) {
        results[vote.choice] = (results[vote.choice] || 0) + weight;
      }
    } else if (Array.isArray(vote.choice)) {
      // Ranked choice (for now, just count first choice)
      if (vote.choice.length > 0 && typeof vote.choice[0] === 'number') {
        const firstChoice = vote.choice[0];
        if (firstChoice >= 0 && firstChoice < options.length) {
          results[firstChoice] = (results[firstChoice] || 0) + weight;
        }
      }
    } else if (typeof vote.choice === 'object' && vote.choice !== null) {
      // Weighted vote
      Object.entries(vote.choice).forEach(([optionIndex, voteWeight]) => {
        const index = parseInt(optionIndex, 10);
        if (!isNaN(index) && index >= 0 && index < options.length && typeof voteWeight === 'number' && voteWeight > 0) {
          results[index] = (results[index] || 0) + (voteWeight * weight);
        }
      });
    }
  });
  
  return results;
};
