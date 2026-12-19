import { z } from 'zod';
import { CRDTMetadata, Author, Signed, CRDTRecord, ConflictResolution } from './types';
import { LWWRegister } from './crdt/LWWRegister';
import { LWWMap } from './crdt/LWWMap';
import { CRDT } from './crdt/CRDT';

// Zod schema for validation
export const ProposalSchema = z.object({
  id: z.string().uuid(),
  title: z.string().min(1).max(200),
  description: z.string().min(1).max(10000),
  author: z.object({
    id: z.string(),
    name: z.string().optional(),
    avatar: z.string().optional(),
    timestamp: z.number()
  }),
  status: z.enum(['draft', 'published', 'archived', 'rejected']).default('draft'),
  tags: z.array(z.string()).default([]),
  version: z.number().int().positive().default(1),
  createdAt: z.number(),
  updatedAt: z.number(),
  parentId: z.string().optional(),
  attachments: z.array(z.object({
    cid: z.string(),
    name: z.string(),
    mimeType: z.string(),
    size: z.number().int().positive()
  })).default([]),
  // Governance specific fields
  votingPeriod: z.object({
    startsAt: z.number(),
    endsAt: z.number()
  }).optional(),
  quorum: z.number().int().min(0).max(100).optional(),
  approvalThreshold: z.number().int().min(0).max(100).optional(),
  // CRDT metadata
  metadata: z.object({
    cid: z.string(),
    author: z.string(),
    timestamp: z.number(),
    parents: z.array(z.string()),
    type: z.literal('proposal'),
    version: z.number()
  })
});

export type Proposal = z.infer<typeof ProposalSchema>;

export class ProposalCRDT extends CRDT<Proposal> {
  private register: LWWRegister<Proposal>;
  private votes: LWWMap<string, number>; // user -> vote weight
  private comments: LWWMap<string, string>; // commentId -> comment
  private tags: LWWMap<string, boolean>; // tag -> exists
  private attachments: LWWMap<string, boolean>; // cid -> exists

  constructor(initialState?: Proposal) {
    super('proposal');
    this.register = new LWWRegister<Proposal>();
    this.votes = new LWWMap<string, number>();
    this.comments = new LWWMap<string, string>();
    this.tags = new LWWMap<string, boolean>();
    this.attachments = new LWWMap<string, boolean>();
    
    if (initialState) {
      this.register.set(initialState, initialState.metadata);
      initialState.tags?.forEach(tag => this.tags.set(tag, true, initialState.metadata));
      initialState.attachments?.forEach(att => this.attachments.set(att.cid, true, initialState.metadata));
    }
  }

  get value(): Proposal | null {
    const proposal = this.register.value;
    if (!proposal) return null;

    return {
      ...proposal,
      tags: Array.from(this.tags.entries())
        .filter(([_, exists]) => exists)
        .map(([tag]) => tag),
      attachments: proposal.attachments.filter(att => this.attachments.get(att.cid))
    };
  }

  update(update: Partial<Proposal>, metadata: Omit<CRDTMetadata, 'type'>): Proposal {
    const current = this.register.value;
    if (!current) throw new Error('No proposal to update');

    const updatedProposal: Proposal = {
      ...current,
      ...update,
      updatedAt: Date.now(),
      version: current.version + 1,
      metadata: {
        ...current.metadata,
        ...metadata,
        timestamp: Date.now(),
        parents: [current.metadata.cid],
        type: 'proposal' as const,
        version: current.metadata.version + 1
      }
    };

    this.register.set(updatedProposal, updatedProposal.metadata);
    return updatedProposal;
  }

  addVote(userId: string, weight: number, metadata: Omit<CRDTMetadata, 'type'>): void {
    this.votes.set(userId, weight, metadata);
  }

  removeVote(userId: string, metadata: Omit<CRDTMetadata, 'type'>): void {
    this.votes.delete(userId, metadata);
  }

  addComment(commentId: string, content: string, metadata: Omit<CRDTMetadata, 'type'>): void {
    this.comments.set(commentId, content, metadata);
  }

  removeComment(commentId: string, metadata: Omit<CRDTMetadata, 'type'>): void {
    this.comments.delete(commentId, metadata);
  }

  addTag(tag: string, metadata: Omit<CRDTMetadata, 'type'>): void {
    this.tags.set(tag, true, metadata);
  }

  removeTag(tag: string, metadata: Omit<CRDTMetadata, 'type'>): void {
    this.tags.delete(tag, metadata);
  }

  addAttachment(attachment: { cid: string; name: string; mimeType: string; size: number }, metadata: Omit<CRDTMetadata, 'type'>): void {
    this.attachments.set(attachment.cid, true, metadata);
  }

  removeAttachment(cid: string, metadata: Omit<CRDTMetadata, 'type'>): void {
    this.attachments.delete(cid, metadata);
  }

  merge(other: ProposalCRDT): ConflictResolution<Proposal> | null {
    // Merge registers
    this.register.merge(other.register);
    
    // Merge other CRDTs
    this.votes.merge(other.votes);
    this.comments.merge(other.comments);
    this.tags.merge(other.tags);
    this.attachments.merge(other.attachments);
    
    // No conflict resolution needed as CRDTs handle merging internally
    return null;
  }

  toJSON() {
    const proposal = this.value;
    if (!proposal) return null;
    
    return {
      ...proposal,
      votes: Object.fromEntries(this.votes.entries()),
      comments: Object.fromEntries(this.comments.entries()),
      tags: Array.from(this.tags.entries())
        .filter(([_, exists]) => exists)
        .map(([tag]) => tag),
      attachments: proposal.attachments.filter(att => this.attachments.get(att.cid))
    };
  }

  static fromJSON(json: any): ProposalCRDT {
    const proposal = ProposalSchema.parse(json);
    const crdt = new ProposalCRDT(proposal);
    
    // Reconstruct CRDT state from JSON
    if (json.votes) {
      Object.entries(json.votes).forEach(([userId, weight]) => {
        crdt.votes.set(userId, weight as number, proposal.metadata);
      });
    }
    
    if (json.comments) {
      Object.entries(json.comments).forEach(([commentId, content]) => {
        crdt.comments.set(commentId, content as string, proposal.metadata);
      });
    }
    
    return crdt;
  }
}
