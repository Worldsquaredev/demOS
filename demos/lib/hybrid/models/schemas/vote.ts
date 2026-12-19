import { z } from 'zod';
import { 
  AuthorSchema, 
  CRDTMetadataSchema,
  type Author,
  type CRDTMetadata
} from './common';

export const VoteChoiceSchema = z.union([
  z.number().int(), // For single-choice votes
  z.array(z.number().int()), // For ranked-choice votes
  z.record(z.number().int()) // For weighted votes
]);

export const VoteSchema = z.object({
  id: z.string().uuid(),
  proposalId: z.string().uuid(),
  voter: AuthorSchema,
  choice: VoteChoiceSchema,
  weight: z.number().min(0).max(1).default(1),
  timestamp: z.number(),
  // CRDT metadata
  metadata: CRDTMetadataSchema,
  // Additional metadata
  delegation: z.record(z.string(), z.number().min(0).max(1)).default({}), // delegateId -> weight
  isDelegated: z.boolean().default(false),
  delegatedFrom: z.array(z.string()).default([]) // Array of voterIds who delegated to this vote
});

export type VoteChoice = z.infer<typeof VoteChoiceSchema>;
export type Vote = z.infer<typeof VoteSchema>;

// Helper functions for working with votes
import { CryptoUtilsViem } from '../../crypto';

export const createVote = (
  proposalId: string,
  choice: VoteChoice,
  voter: Author,
  weight: number = 1,
  delegation: Record<string, number> = {}
): Omit<Vote, 'metadata'> => {
  return {
    id: crypto.randomUUID(),
    proposalId,
    voter,
    choice,
    weight,
    timestamp: Date.now(),
    delegation,
    isDelegated: Object.keys(delegation).length > 0,
    delegatedFrom: []
  };
};

// Wallet-based signing helper
export const createSignedVote = async (
  proposalId: string,
  choice: VoteChoice,
  voter: Author,
  publicKey: string,
  address?: string,
  weight: number = 1,
  delegation: Record<string, number> = {},
  vectorClock: Record<string, number> = {},
  previousCid?: string
) => {
  const vote = {
    id: crypto.randomUUID(),
    proposalId,
    voter,
    choice,
    weight,
    timestamp: Date.now(),
    delegation,
    isDelegated: Object.keys(delegation).length > 0,
    delegatedFrom: []
  };
  return await CryptoUtilsViem.createSignedObject(vote, undefined, publicKey, vectorClock, previousCid, address);
};

export const updateVote = (
  existing: Vote,
  updates: Partial<Omit<Vote, 'id' | 'proposalId' | 'voter' | 'metadata'>>
): Omit<Vote, 'metadata'> => {
  return {
    ...existing,
    ...updates,
    timestamp: Date.now(),
    isDelegated: updates.delegation 
      ? Object.keys(updates.delegation).length > 0 
      : existing.isDelegated
  };
};

// Validation functions
export const validateVote = (data: unknown): { success: boolean; data?: Vote; error?: string } => {
  try {
    const result = VoteSchema.safeParse(data);
    if (!result.success) {
      return { 
        success: false, 
        error: result.error.errors.map(e => `${e.path.join('.')}: ${e.message}`).join(', ') 
      };
    }
    
    // Validate delegation weights
    const delegationTotal = Object.values(result.data.delegation).reduce((sum, w) => sum + w, 0);
    if (delegationTotal > 1) {
      return { 
        success: false, 
        error: 'Total delegation weight cannot exceed 1' 
      };
    }
    
    return { success: true, data: result.data };
  } catch (error) {
    return { 
      success: false, 
      error: error instanceof Error ? error.message : 'Unknown error validating vote' 
    };
  }
};

// Helper to check if a vote is valid for a given proposal
export const isVoteValidForProposal = (
  vote: Pick<Vote, 'choice'>,
  proposal: { options: string[] }
): boolean => {
  try {
    // Single choice validation
    if (typeof vote.choice === 'number') {
      return vote.choice >= 0 && vote.choice < proposal.options.length;
    }
    
    // Ranked choice validation
    if (Array.isArray(vote.choice)) {
      // Must have at least one choice
      if (vote.choice.length === 0) return false;
      
      // All choices must be valid indices
      return vote.choice.every(choice => 
        typeof choice === 'number' && 
        choice >= 0 && 
        choice < proposal.options.length
      );
    }
    
    // Weighted vote validation
    if (typeof vote.choice === 'object' && vote.choice !== null) {
      // Must have at least one choice with weight > 0
      if (Object.keys(vote.choice).length === 0) return false;
      
      // All choices must be valid indices and weights must be numbers
      return Object.entries(vote.choice).every(([key, weight]) => {
        const choice = parseInt(key, 10);
        return !isNaN(choice) && 
               choice >= 0 && 
               choice < proposal.options.length &&
               typeof weight === 'number' &&
               weight > 0;
      });
    }
    
    return false;
  } catch (error) {
    console.error('Error validating vote for proposal:', error);
    return false;
  }
};
