import { z } from 'zod';
import { CRDTMetadata, Author, Signed, CRDTRecord, ConflictResolution } from './types';
import { LWWRegister } from './crdt/LWWRegister';
import { CRDT } from './crdt/CRDT';

// Zod schema for validation
export const VoteSchema = z.object({
  id: z.string().uuid(),
  proposalId: z.string().uuid(),
  voter: z.object({
    id: z.string(),
    name: z.string().optional(),
    avatar: z.string().optional(),
    timestamp: z.number()
  }),
  choice: z.union([
    z.number().int(), // For single-choice votes
    z.array(z.number().int()), // For ranked-choice votes
    z.record(z.number().int()) // For weighted votes
  ]),
  weight: z.number().min(0).max(1).default(1),
  timestamp: z.number(),
  // CRDT metadata
  metadata: z.object({
    cid: z.string(),
    author: z.string(),
    timestamp: z.number(),
    parents: z.array(z.string()),
    type: z.literal('vote'),
    version: z.number()
  })
});

export type Vote = z.infer<typeof VoteSchema>;

export class VoteCRDT extends CRDT<Vote> {
  private register: LWWRegister<Vote>;
  private delegateVotes: Map<string, number>; // delegateId -> weight

  constructor(initialState?: Vote) {
    super('vote');
    this.register = new LWWRegister<Vote>();
    this.delegateVotes = new Map();
    
    if (initialState) {
      this.register.set(initialState, initialState.metadata);
    }
  }

  get value(): Vote | null {
    return this.register.value;
  }

  update(update: Partial<Vote>, metadata: Omit<CRDTMetadata, 'type'>): Vote {
    const current = this.register.value;
    if (!current) throw new Error('No vote to update');

    const updatedVote: Vote = {
      ...current,
      ...update,
      timestamp: Date.now(),
      metadata: {
        ...current.metadata,
        ...metadata,
        timestamp: Date.now(),
        parents: [current.metadata.cid],
        type: 'vote' as const,
        version: current.metadata.version + 1
      }
    };

    this.register.set(updatedVote, updatedVote.metadata);
    return updatedVote;
  }

  delegateVote(delegateId: string, weight: number): void {
    if (weight < 0 || weight > 1) {
      throw new Error('Delegation weight must be between 0 and 1');
    }
    
    // Ensure total delegation doesn't exceed 1
    const currentTotal = Array.from(this.delegateVotes.values())
      .reduce((sum, w) => sum + w, 0);
      
    if (currentTotal + weight > 1) {
      throw new Error('Total delegation weight cannot exceed 1');
    }
    
    this.delegateVotes.set(delegateId, weight);
  }

  
  removeDelegation(delegateId: string): void {
    this.delegateVotes.delete(delegateId);
  }

  getEffectiveVote(): { choice: Vote['choice'], weight: number } | null {
    const vote = this.value;
    if (!vote) return null;

    // If there are delegations, calculate the effective vote
    if (this.delegateVotes.size > 0) {
      // In a real implementation, we'd fetch the delegate votes and combine them
      // For now, we'll just return the original vote with weight 1
      return {
        choice: vote.choice,
        weight: 1 - Array.from(this.delegateVotes.values()).reduce((sum, w) => sum + w, 0)
      };
    }

    return {
      choice: vote.choice,
      weight: vote.weight
    };
  }

  merge(other: VoteCRDT): ConflictResolution<Vote> | null {
    // For votes, we typically want to keep the most recent vote
    // This could be customized based on application requirements
    const thisVote = this.value;
    const otherVote = other.value;
    
    if (!thisVote) {
      if (otherVote) {
        this.register.set(otherVote, otherVote.metadata);
      }
      return null;
    }
    
    if (!otherVote) {
      return null;
    }
    
    // Keep the most recent vote
    if (otherVote.timestamp > thisVote.timestamp) {
      this.register.set(otherVote, otherVote.metadata);
    }
    
    // Merge delegate votes (keep the most recent)
    other.delegateVotes.forEach((weight, delegateId) => {
      this.delegateVotes.set(delegateId, weight);
    });
    
    return null;
  }

  toJSON() {
    const vote = this.value;
    if (!vote) return null;
    
    return {
      ...vote,
      delegateVotes: Object.fromEntries(this.delegateVotes.entries())
    };
  }

  static fromJSON(json: any): VoteCRDT {
    const vote = VoteSchema.parse(json);
    const crdt = new VoteCRDT(vote);
    
    // Reconstruct delegate votes
    if (json.delegateVotes) {
      Object.entries(json.delegateVotes).forEach(([delegateId, weight]) => {
        crdt.delegateVotes.set(delegateId, weight as number);
      });
    }
    
    return crdt;
  }
}
