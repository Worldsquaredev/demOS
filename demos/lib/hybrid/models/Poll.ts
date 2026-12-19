import { z } from 'zod';
import { CRDTMetadata, Author, Signed, CRDTRecord, ConflictResolution } from './types';
import { LWWRegister } from './crdt/LWWRegister';
import { LWWMap } from './crdt/LWWMap';
import { CRDT } from './crdt/CRDT';

// Zod schema for validation
export const PollSchema = z.object({
  id: z.string().uuid(),
  title: z.string().min(1).max(200),
  description: z.string().min(1).max(5000).optional(),
  author: z.object({
    id: z.string(),
    name: z.string().optional(),
    avatar: z.string().optional(),
    timestamp: z.number()
  }),
  options: z.array(z.string()).min(2),
  allowMultiple: z.boolean().default(false),
  allowChangeVote: z.boolean().default(true),
  visibility: z.enum(['public', 'unlisted', 'private']).default('public'),
  status: z.enum(['draft', 'active', 'closed', 'archived']).default('draft'),
  tags: z.array(z.string()).default([]),
  startTime: z.number().optional(),
  endTime: z.number().optional(),
  // CRDT metadata
  metadata: z.object({
    cid: z.string(),
    author: z.string(),
    timestamp: z.number(),
    parents: z.array(z.string()),
    type: z.literal('poll'),
    version: z.number()
  })
});

export type Poll = z.infer<typeof PollSchema>;

export class PollCRDT extends CRDT<Poll> {
  private register: LWWRegister<Poll>;
  private votes: LWWMap<string, number>; // userId -> optionIndex
  private tags: LWWMap<string, boolean>; // tag -> exists
  private participants: Set<string>; // userIds of participants

  constructor(initialState?: Poll) {
    super('poll');
    this.register = new LWWRegister<Poll>();
    this.votes = new LWWMap<string, number>();
    this.tags = new LWWMap<string, boolean>();
    this.participants = new Set();
    
    if (initialState) {
      this.register.set(initialState, initialState.metadata);
      initialState.tags?.forEach(tag => this.tags.set(tag, true, initialState.metadata));
    }
  }

  get value(): Poll | null {
    const poll = this.register.value;
    if (!poll) return null;

    return {
      ...poll,
      tags: Array.from(this.tags.entries())
        .filter(([_, exists]) => exists)
        .map(([tag]) => tag)
    };
  }

  update(update: Partial<Poll>, metadata: Omit<CRDTMetadata, 'type'>): Poll {
    const current = this.register.value;
    if (!current) throw new Error('No poll to update');

    // Validate update
    if (update.options && update.options.length < 2) {
      throw new Error('Poll must have at least 2 options');
    }

    const updatedPoll: Poll = {
      ...current,
      ...update,
      metadata: {
        ...current.metadata,
        ...metadata,
        timestamp: Date.now(),
        parents: [current.metadata.cid],
        type: 'poll' as const,
        version: current.metadata.version + 1
      }
    };

    this.register.set(updatedPoll, updatedPoll.metadata);
    return updatedPoll;
  }

  castVote(userId: string, optionIndex: number, metadata: Omit<CRDTMetadata, 'type'>): void {
    const poll = this.value;
    if (!poll) throw new Error('No poll to vote on');
    
    if (poll.status !== 'active') {
      throw new Error('Cannot vote on an inactive poll');
    }
    
    if (poll.endTime && Date.now() > poll.endTime) {
      throw new Error('Voting period has ended');
    }
    
    if (optionIndex < 0 || optionIndex >= poll.options.length) {
      throw new Error('Invalid option index');
    }
    
    if (!poll.allowChangeVote && this.votes.has(userId)) {
      throw new Error('Changing vote is not allowed');
    }
    
    this.votes.set(userId, optionIndex, metadata);
    this.participants.add(userId);
  }

  getResults(): Record<number, number> | null {
    const poll = this.value;
    if (!poll) return null;
    
    // Initialize results with 0 votes for each option
    const results: Record<number, number> = {};
    poll.options.forEach((_, index) => {
      results[index] = 0;
    });
    
    // Count votes
    this.votes.entries().forEach(([_, optionIndex]) => {
      results[optionIndex] = (results[optionIndex] || 0) + 1;
    });
    
    return results;
  }

  getParticipantCount(): number {
    return this.participants.size;
  }

  addTag(tag: string, metadata: Omit<CRDTMetadata, 'type'>): void {
    this.tags.set(tag, true, metadata);
  }

  removeTag(tag: string, metadata: Omit<CRDTMetadata, 'type'>): void {
    this.tags.delete(tag, metadata);
  }

  merge(other: PollCRDT): ConflictResolution<Poll> | null {
    // Merge registers
    this.register.merge(other.register);
    
    // Merge votes and tags
    this.votes.merge(other.votes);
    this.tags.merge(other.tags);
    
    // Merge participants
    other.participants.forEach(userId => this.participants.add(userId));
    
    return null;
  }

  toJSON() {
    const poll = this.value;
    if (!poll) return null;
    
    return {
      ...poll,
      votes: Object.fromEntries(this.votes.entries()),
      tags: Array.from(this.tags.entries())
        .filter(([_, exists]) => exists)
        .map(([tag]) => tag),
      participantCount: this.participants.size
    };
  }

  static fromJSON(json: any): PollCRDT {
    const poll = PollSchema.parse(json);
    const crdt = new PollCRDT(poll);
    
    // Reconstruct votes and participants
    if (json.votes) {
      Object.entries(json.votes).forEach(([userId, optionIndex]) => {
        crdt.votes.set(userId, optionIndex as number, poll.metadata);
        crdt.participants.add(userId);
      });
    }
    
    // Reconstruct tags
    if (json.tags) {
      json.tags.forEach((tag: string) => {
        crdt.tags.set(tag, true, poll.metadata);
      });
    }
    
    return crdt;
  }
}
