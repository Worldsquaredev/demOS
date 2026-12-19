/**
 * Mock implementation of the hybrid storage system
 * This provides stub implementations of the hybrid storage APIs
 * to allow the application to compile and run without errors
 */

// Basic types needed for the mock
export interface SignedObject<T> {
  cid: string;
  data: T;
  signature: string;
  publicKey: string;
  timestamp: number;
  vectorClock?: Record<string, number>;
  previousCid?: string;
}

export interface QueryOptions {
  type?: string;
  filters?: Record<string, unknown>;
  sortBy?: string;
  sortDirection?: 'asc' | 'desc';
  limit?: number;
  offset?: number;
}

export interface StorageAdapter {
  id: string;
  name: string;
  priority: number;
  put<T>(signedObject: SignedObject<T>): Promise<string>;
  get<T>(cid: string): Promise<SignedObject<T> | null>;
  query<T>(options: QueryOptions): Promise<SignedObject<T>[]>;
  delete(cid: string): Promise<boolean>;
  clear(): Promise<void>;
  getStatus(): Promise<any>;
  sync(): Promise<any>;
}

// Mock implementation of the hybrid storage class
export class HybridStorage {
  private storage: StorageAdapter | null = null;
  
  constructor() {
    console.log('Using mock HybridStorage implementation');
  }
  
  async store<T>(data: T, privateKey?: string, publicKey?: string, vectorClock?: Record<string, number>, previousCid?: string): Promise<string> {
    console.log('Mock store called with:', data);
    return 'mock-cid-' + Date.now();
  }
  
  async get<T>(cid: string): Promise<SignedObject<T> | null> {
    console.log('Mock get called with:', cid);
    return null;
  }
  
  async query<T>(type: string, filters: Record<string, unknown> = {}): Promise<SignedObject<T>[]> {
    console.log('Mock query called with:', type, filters);
    return [];
  }
  
  async getStatus() {
    return { status: 'mock' };
  }
  
  async sync() {
    console.log('Mock sync called');
    return true;
  }
}

// Export a singleton instance
export const hybridStorage = new HybridStorage();
