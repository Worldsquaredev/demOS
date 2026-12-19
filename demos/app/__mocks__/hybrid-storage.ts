/**
 * Mock implementation of HybridStorage for development/testing
 * This bypasses the actual storage implementation to avoid runtime errors
 */

import { CryptoUtilsViem } from './crypto-utils';
import type { SignedObject, QueryOptions } from '../lib/hybrid/types';

// Mock identity interface
interface Identity {
  did: string;
  publicKey: string;
  privateKey?: string;
}

class HybridStorage {
  private storage: Map<string, SignedObject<any>> = new Map();
  private currentIdentity: Identity | null = null;
  private debug: boolean;

  constructor(adapters: any[] = [], options: any = {}) {
    this.debug = options.debug || false;
    this.log('Initialized Mock HybridStorage');
  }

  async setIdentity(identity: Identity): Promise<void> {
    this.currentIdentity = identity;
    this.log('Set mock identity:', identity.did);
  }

  getIdentity(): Identity | null {
    return this.currentIdentity;
  }

  async verifyData<T>(signedObject: SignedObject<T>): Promise<boolean> {
    // Mock verification always returns true
    return true;
  }

  async put<T>(signedObject: SignedObject<T>): Promise<string> {
    const cid = signedObject.cid || `mock-cid-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
    const objectToStore = {
      ...signedObject,
      cid
    };
    this.storage.set(cid, objectToStore);
    return cid;
  }

  async storeData<T>(data: T, options: { sign?: boolean } = { sign: true }): Promise<SignedObject<T>> {
    // Create a mock signed object
    const identity = this.currentIdentity || { 
      did: 'mock-did', 
      publicKey: 'mock-public-key',
      privateKey: 'mock-private-key'
    };

    const signedObject = await CryptoUtilsViem.createSignedObject(
      data,
      identity.privateKey,
      identity.publicKey
    );

    // Store it
    await this.put(signedObject);
    return signedObject;
  }

  async get<T>(cid: string): Promise<SignedObject<T> | undefined> {
    return this.storage.get(cid) as SignedObject<T> | undefined;
  }

  async query<T>(options: QueryOptions): Promise<SignedObject<T>[]> {
    const results: SignedObject<T>[] = [];
    
    for (const obj of this.storage.values()) {
      // Simple filtering based on type
      if (options.type && obj.data.type !== options.type) {
        continue;
      }
      
      results.push(obj as SignedObject<T>);
    }
    
    return results;
  }

  async delete(cid: string): Promise<boolean> {
    return this.storage.delete(cid);
  }

  async clear(): Promise<void> {
    this.storage.clear();
  }

  clearQueryCache() {
    // No-op in mock
  }

  async getSyncStatus(key: string): Promise<unknown> {
    return null;
  }

  async setSyncStatus(key: string, value: unknown): Promise<void> {
    // No-op in mock
  }

  private log(...args: unknown[]): void {
    if (this.debug) {
      console.log('[MockHybridStorage]', ...args);
    }
  }
}

// Create a singleton instance
const hybridStorage = new HybridStorage([], { debug: true });

export default hybridStorage;
