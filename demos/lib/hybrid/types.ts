import { CID } from 'multiformats/cid';

/**
 * Signed object that can be stored in the database
 */
export interface SignedObject<T = unknown> {
  // Content Identifier (CID) of the data
  cid: string;
  // The actual data content
  data: T;
  // Timestamp of when the data was signed
  timestamp: number;
  // Cryptographic signature of the data
  signature: string;
  // Public key of the signer (DID or public key)
  publicKey: string;
  // Vector clock for conflict resolution
  vectorClock: Record<string, number>;
  // Previous CID for creating a chain of updates
  previousCid?: string;
}

export interface ProposalData {
  id: string;
  title: string;
  description: string;
  content: string;
  authorId: string;
  status: 'draft' | 'published' | 'archived';
  tags: string[];
  metadata?: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
}

export interface PollData {
  id: string;
  question: string;
  description: string;
  options: string[];
  authorId: string;
  status: 'active' | 'closed';
  endsAt?: number;
  metadata?: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
}

export interface VoteData {
  id: string;
  pollId: string;
  voterId: string;
  selectedOptions: number[];
  rankedChoices?: number[]; // For ranked-choice voting
  metadata?: Record<string, unknown>;
  createdAt: number;
}

export interface ProfileData {
  id: string;
  did: string;
  name: string;
  avatar?: string;
  bio?: string;
  metadata?: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
}

export type EntityType = 'proposal' | 'poll' | 'vote' | 'profile';

export interface EntityReference {
  cid: string;
  type: EntityType;
  authorId: string;
  timestamp: number;
}

export interface SyncStatus {
  lastSync: number;
  peerCount: number;
  pendingChanges: number;
  conflicts: number;
}

export interface StorageAdapter {
  get<T>(cid: string): Promise<SignedObject<T> | null>;
  put<T>(data: SignedObject<T>): Promise<string>; // Returns CID
  query<T>(type: EntityType, query: Record<string, unknown>): Promise<SignedObject<T>[]>;
  getStatus(): Promise<SyncStatus>;
  sync(): Promise<void>;
}
