export * from './types';
export * from './crypto';
export * from './storage/indexedDBAdapter';

import { indexedDBAdapter } from './storage/indexedDBAdapter';
import { CryptoUtilsViem } from './crypto';
import { SignedObject, StorageAdapter } from './types';

/**
 * Main Hybrid Storage API
 * Provides a unified interface for working with the hybrid storage system
 */
class HybridStorage {
  private storage: StorageAdapter;

  constructor(storageAdapter: StorageAdapter = indexedDBAdapter) {
    this.storage = storageAdapter;
  }

  /**
   * Store a signed object in the local database
   */
  async store<T>(
    data: T,
    privateKey: string,
    publicKey: string,
    vectorClock: Record<string, number> = {},
    previousCid?: string
  ): Promise<string> {
    const signedObject = await CryptoUtilsViem.createSignedObject(
      data,
      privateKey,
      publicKey,
      vectorClock,
      previousCid
    );

    // Verify the object before storing
    const isValid = await CryptoUtilsViem.verifySignedObject(signedObject);
    if (!isValid) {
      throw new Error('Failed to verify signed object');
    }

    // Store the object
    return this.storage.put(signedObject);
  }

  /**
   * Retrieve an object by its CID
   */
  async get<T>(cid: string): Promise<SignedObject<T> | null> {
    return this.storage.get<T>(cid);
  }

  /**
   * Query objects by type and optional filters
   */
  async query<T>(
    type: 'proposal' | 'poll' | 'vote' | 'profile',
    filters: Record<string, unknown> = {}
  ): Promise<SignedObject<T>[]> {
    return this.storage.query(type, filters);
  }

  /**
   * Get the current sync status
   */
  async getStatus() {
    return this.storage.getStatus();
  }

  /**
   * Trigger a sync operation
   */
  async sync() {
    return this.storage.sync();
  }
}

// Export a singleton instance
export const hybridStorage = new HybridStorage();

// Types
export * from './types';
