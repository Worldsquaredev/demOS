import type { PeerId } from '@libp2p/interface-peer-id';
import type { CID } from 'multiformats/cid';

export interface Author {
  id: string; // DID or public key
  name?: string;
  avatar?: string;
  timestamp: number;
}

export interface Timestamped {
  createdAt: number;
  updatedAt: number;
}

export interface Signed<T> {
  data: T;
  signature: string;
  publicKey: string;
  author: string;
  timestamp: number;
}

export interface CRDTMetadata {
  cid: string;
  author: string;
  timestamp: number;
  parents: string[]; // Array of CIDs
  type: 'proposal' | 'vote' | 'poll' | 'user' | 'comment';
  version: number;
}

export interface CRDTRecord<T> {
  id: string;
  data: T;
  metadata: CRDTMetadata;
  signatures: Record<string, string>; // peerId -> signature
}

export interface SyncState {
  lastSync: number;
  peerId: string;
  syncedCids: Set<string>;
  pendingCids: Set<string>;
}

export type ConflictResolutionStrategy = 'last-write-wins' | 'merge' | 'custom';

export interface ConflictResolution<T> {
  strategy: ConflictResolutionStrategy;
  resolve?: (existing: T, incoming: T) => T;
}

export interface StorageAdapter {
  get<T>(key: string): Promise<T | null>;
  put<T>(key: string, value: T): Promise<CID>;
  delete(key: string): Promise<void>;
  query<T>(query: any): Promise<T[]>;
  getKeys(): Promise<string[]>;
  clear(): Promise<void>;
}

export interface P2PAdapter {
  broadcast(topic: string, data: Uint8Array): Promise<void>;
  subscribe(topic: string, handler: (data: Uint8Array) => void): Promise<() => void>;
  getConnectedPeers(): Promise<PeerId[]>;
  getPeerId(): PeerId;
}

export interface SyncOptions {
  batchSize?: number;
  timeout?: number;
  concurrency?: number;
  fullSync?: boolean;
}
