import { z } from 'zod';
import { 
  AuthorSchema, 
  AttachmentSchema, 
  CRDTMetadataSchema, 
  TagSchema, 
  VotingPeriodSchema,
  type Author,
  type Attachment,
  type CRDTMetadata,
  type Tag,
  type VotingPeriod
} from './common';

export const ProposalStatusSchema = z.enum([
  'draft',
  'published',
  'archived',
  'rejected'
]);

export const ProposalSchema = z.object({
  id: z.string().uuid(),
  title: z.string().min(1).max(200),
  description: z.string().min(1).max(10000),
  author: AuthorSchema,
  status: ProposalStatusSchema.default('draft'),
  tags: z.array(TagSchema).default([]),
  version: z.number().int().positive().default(1),
  createdAt: z.number(),
  updatedAt: z.number(),
  parentId: z.string().uuid().optional(),
  attachments: z.array(AttachmentSchema).default([]),
  // Governance specific fields
  votingPeriod: VotingPeriodSchema.optional(),
  quorum: z.number().int().min(0).max(100).optional(),
  approvalThreshold: z.number().int().min(0).max(100).optional(),
  // CRDT metadata
  metadata: CRDTMetadataSchema
});

export type ProposalStatus = z.infer<typeof ProposalStatusSchema>;
export type Proposal = z.infer<typeof ProposalSchema>;

// Helper functions for working with proposals
import { CryptoUtilsViem } from '../../crypto';

export const createProposal = (data: Omit<Proposal, 'id' | 'createdAt' | 'updatedAt' | 'metadata' | 'version'>, author: Author): Omit<Proposal, 'metadata'> => {
  const now = Date.now();
  return {
    ...data,
    id: crypto.randomUUID(),
    author,
    createdAt: now,
    updatedAt: now,
    version: 1
  };
};

// Wallet-based signing helper
export const createSignedProposal = async (
  data: Omit<Proposal, 'id' | 'createdAt' | 'updatedAt' | 'metadata' | 'version'>,
  author: Author,
  publicKey: string,
  address?: string,
  vectorClock: Record<string, number> = {},
  previousCid?: string
) => {
  const now = Date.now();
  const proposal = {
    ...data,
    id: crypto.randomUUID(),
    author,
    createdAt: now,
    updatedAt: now,
    version: 1
  };
  return await CryptoUtilsViem.createSignedObject(proposal, undefined, publicKey, vectorClock, previousCid, address);
};

export const updateProposal = (existing: Proposal, updates: Partial<Omit<Proposal, 'id' | 'createdAt' | 'author' | 'metadata'>>): Omit<Proposal, 'metadata'> => {
  return {
    ...existing,
    ...updates,
    updatedAt: Date.now(),
    version: existing.version + 1
  };
};

export const isProposalActive = (proposal: Pick<Proposal, 'status' | 'votingPeriod'>): boolean => {
  if (proposal.status !== 'published') return false;
  
  const now = Date.now();
  if (proposal.votingPeriod) {
    return now >= proposal.votingPeriod.startsAt && now <= proposal.votingPeriod.endsAt;
  }
  
  return true;
};

// Validation functions
export const validateProposal = (data: unknown): { success: boolean; data?: Proposal; error?: string } => {
  try {
    const result = ProposalSchema.safeParse(data);
    if (!result.success) {
      return { 
        success: false, 
        error: result.error.errors.map(e => `${e.path.join('.')}: ${e.message}`).join(', ') 
      };
    }
    return { success: true, data: result.data };
  } catch (error) {
    return { 
      success: false, 
      error: error instanceof Error ? error.message : 'Unknown error validating proposal' 
    };
  }
};
