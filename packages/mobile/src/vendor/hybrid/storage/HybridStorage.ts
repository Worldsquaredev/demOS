import type { StorageAdapter, SignedObject, QueryOptions } from './types';
import { IdentityService, type Identity } from '../identity';
import { CryptoUtilsViem } from '../crypto';

/**
 * Configuration options for HybridStorage
 */
export interface HybridStorageOptions {
  /**
   * Whether to enable debug logging
   */
  debug?: boolean;
  
  /**
   * Whether to continue operations if one adapter fails
   */
  continueOnError?: boolean;
}

/**
 * Hybrid storage that coordinates between multiple storage adapters
 */
export class HybridStorage implements StorageAdapter {
  private adapters: StorageAdapter[] = [];
  private options: Required<HybridStorageOptions>;
  private currentIdentity: Identity | null = null;
  private queryCache: Map<string, any> = new Map();

  /**
   * Create a new HybridStorage instance
   * @param adapters Array of storage adapters to use (in order of priority)
   * @param options Configuration options
   */
  constructor(
    adapters: StorageAdapter[] = [],
    options: HybridStorageOptions = {}
  ) {
    this.adapters = [...adapters];
    this.options = {
      debug: options.debug ?? false,
      continueOnError: options.continueOnError ?? true
    };
    this.log('Initialized HybridStorage with', this.adapters.length, 'adapters');
  }

  /**
   * Set the current identity for signing operations
   * @param identity The identity to use for signing
   */
  async setIdentity(identity: Identity): Promise<void> {
    this.currentIdentity = identity;
    this.log('Set active identity:', identity.did);
  }

  /**
   * Get the current identity
   * @returns The current identity or null if not set
   */
  getIdentity(): Identity | null {
    return this.currentIdentity;
  }

  /**
   * Verify the signature of a signed object
   * @param signedObject The signed object to verify
   * @returns A promise that resolves to a boolean indicating if the signature is valid
   */
  async verifyData<T>(signedObject: SignedObject<T>): Promise<boolean> {
    // Ensure vectorClock is defined
    const objToVerify = {
      ...signedObject,
      vectorClock: signedObject.vectorClock || {}
    };
    return CryptoUtilsViem.verifySignedObject(objToVerify);
  }

  /**
   * Ensure we have a valid identity for signing
   * @throws Error if no identity is set
   */
  private ensureIdentity(): Identity {
    if (!this.currentIdentity) {
      throw new Error('No identity set. Call setIdentity() first.');
    }
    return this.currentIdentity;
  }

  /**
   * Add an adapter to the list of adapters
   * @param adapter The adapter to add
   * @param priority The priority of the adapter (lower number = higher priority)
   */
  addAdapter(adapter: StorageAdapter, priority?: number): void {
    if (priority !== undefined) {
      this.adapters.splice(priority, 0, adapter);
    } else {
      this.adapters.push(adapter);
    }
    this.log('Added adapter at priority', priority ?? this.adapters.length - 1);
  }

  /**
   * Remove an adapter from the list of adapters
   * @param adapter The adapter to remove
   */
  removeAdapter(adapter: StorageAdapter): void {
    const index = this.adapters.indexOf(adapter);
    if (index !== -1) {
      this.adapters.splice(index, 1);
      this.log('Removed adapter at index', index);
    }
  }

  /**
   * Log a debug message if debug mode is enabled
   */
  private log(...args: unknown[]): void {
    if (this.options.debug) {
      console.log('[HybridStorage]', ...args);
    }
  }

  /**
   * Execute an operation on all adapters
   */
  private async executeOnAll<T>(
    operation: (adapter: StorageAdapter) => Promise<T>,
    options: { returnFirstSuccess?: boolean } = {}
  ): Promise<T[]> {
    const results: T[] = [];
    const errors: Error[] = [];

    for (const [index, adapter] of this.adapters.entries()) {
      try {
        this.log(`Executing operation on adapter ${index}`);
        const result = await operation(adapter);
        results.push(result);
        
        if (options.returnFirstSuccess && results.length > 0) {
          this.log('Returning first successful result');
          return [result];
        }
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        this.log(`Error in adapter ${index}:`, errorMsg);
        errors.push(error as Error);
        
        if (!this.options.continueOnError) {
          throw new Error(`Operation failed on adapter ${index}: ${errorMsg}`);
        }
      }
    }

    if (results.length === 0 && errors.length > 0) {
      throw new AggregateError(
        errors,
        'All storage adapters failed to execute the operation'
      );
    }

    return results;
  }

  /**
   * Store an object in the storage with automatic signing
   * @param data The data to store
   * @param options Additional options for storage
   * @returns A promise that resolves to the CID of the stored object
   */
  /**
   * Store a signed object in the storage
   * Implements the StorageAdapter interface
   */
  async put<T>(signedObject: SignedObject<T>): Promise<string> {
    // Store in all adapters
    await this.executeOnAll(adapter => adapter.put(signedObject));
    // Invalidate query cache (simple: clear all)
    this.queryCache.clear();
    return signedObject.cid;
  }
  
  /**
   * Store data with automatic signing
   * This is a convenience method that signs the data before storing it
   */
  async storeData<T extends { type: string; authorId: string }>(
    data: T,
    options: { sign?: boolean; vectorClock?: Record<string, number>; previousCid?: string } = { sign: true }
  ): Promise<SignedObject<T>> {
    let signedObject: SignedObject<T>;
    
    if (options.sign !== false) {
      const identity = this.ensureIdentity();
      signedObject = await IdentityService.signData(data, identity);
    } else {
      // For backwards compatibility, create a basic signed object
      const timestamp = Date.now();
      const objectToSign = {
        data,
        publicKey: 'anonymous',
        timestamp,
        vectorClock: options.vectorClock ?? {},
        previousCid: options.previousCid,
      };
      
      const cid = await CryptoUtilsViem.generateCID(objectToSign);
      
      signedObject = {
        ...objectToSign,
        cid,
        signature: '',
      };
    }
    
    await this.put(signedObject);
    return signedObject;
  }

  /**
   * Retrieve an object by CID from the first adapter that has it
   */
  async get<T>(cid: string): Promise<SignedObject<T> | undefined> {
    this.log('Getting object with CID:', cid);
    const results = await this.executeOnAll<SignedObject<T> | undefined>(
      async adapter => {
        const result = await adapter.get<T>(cid);
        if (result) {
          // If we found the object, propagate it to other adapters for caching
          this.propagateToOtherAdapters(cid, result).catch(error => {
            this.log('Error propagating to other adapters:', error);
          });
        }
        return result;
      },
      { returnFirstSuccess: true }
    );
    
    return results[0];
  }

  /**
   * Propagate an object to other adapters for caching
   */
  private async propagateToOtherAdapters<T>(
    cid: string,
    data: SignedObject<T>
  ): Promise<void> {
    this.log(`Propagating object ${cid} to other adapters`);
    
    // Skip the first adapter since it already has the data
    for (let i = 1; i < this.adapters.length; i++) {
      try {
        const adapter = this.adapters[i];
        const exists = await adapter.get(cid);
        if (!exists) {
          await adapter.put(data);
          this.log(`Propagated to adapter ${i}`);
        }
      } catch (error) {
        this.log(`Error propagating to adapter ${i}:`, error);
        if (!this.options.continueOnError) throw error;
      }
    }
  }

  /**
   * Query objects from all adapters and merge the results
   */
  async query<T>(options: QueryOptions): Promise<SignedObject<T>[]> {
    this.log('Querying objects with options:', options);
    const cacheKey = JSON.stringify(options);
    if (this.queryCache.has(cacheKey)) {
      this.log('Returning cached query result');
      return this.queryCache.get(cacheKey);
    }
    // Adapters may ignore limit/offset/sort (InMemoryAdapter does) or
    // apply them before the cross-adapter union, which would starve the
    // merged result. Ask adapters for the full filtered set and enforce
    // ordering and paging globally after dedupe.
    const { limit, offset, sortBy, sortOrder, ...adapterOptions } = options;
    const results = await this.executeOnAll(adapter => adapter.query<T>({ ...adapterOptions, sortBy, sortOrder }));
    // Merge and deduplicate results by CID
    const merged = new Map<string, SignedObject<T>>();
    // Process results in reverse order so higher priority adapters override lower ones
    const flatResults = results.flat() as SignedObject<T>[];
    for (const result of flatResults) {
      if (!merged.has(result.cid)) {
        merged.set(result.cid, result);
      }
    }
    let mergedArr = Array.from(merged.values());
    if (sortBy === 'timestamp') {
      mergedArr.sort((a, b) =>
        sortOrder === 'desc' ? b.timestamp - a.timestamp : a.timestamp - b.timestamp
      );
    } else if (sortBy === 'cid') {
      mergedArr.sort((a, b) =>
        sortOrder === 'desc' ? b.cid.localeCompare(a.cid) : a.cid.localeCompare(b.cid)
      );
    }
    if (offset) mergedArr = mergedArr.slice(offset);
    if (limit !== undefined) mergedArr = mergedArr.slice(0, limit);
    this.queryCache.set(cacheKey, mergedArr);
    return mergedArr;
  }

  /**
   * Delete an object from all adapters
   */
  async delete(cid: string): Promise<boolean> {
    this.log('Deleting object with CID:', cid);
    const results = await this.executeOnAll(adapter => adapter.delete(cid));
    this.queryCache.clear();
    return results.some(Boolean); // Return true if any delete succeeded
  }

  /**
   * Clear all objects from all adapters
   */
  async clear(): Promise<void> {
    this.log('Clearing all objects');
    await this.executeOnAll(adapter => adapter.clear());
    this.queryCache.clear();
  }

  /**
   * Clear the in-memory query cache (for tests or manual invalidation)
   */
  clearQueryCache() {
    this.queryCache.clear();
  }

  /** Receive-order page from the first adapter that tracks it (the
   *  durable adapter — cache adapters may hold a subset). */
  async listSince(seq: number, limit: number) {
    for (const adapter of this.adapters) {
      if (adapter.listSince) return adapter.listSince(seq, limit);
    }
    return { records: [] as SignedObject<unknown>[], seqs: [] as number[], nextSeq: seq };
  }

  async headSeq() {
    for (const adapter of this.adapters) {
      if (adapter.headSeq) return adapter.headSeq();
    }
    return 0;
  }

  async storeId() {
    for (const adapter of this.adapters) {
      if (adapter.storeId) return adapter.storeId();
    }
    return '';
  }

  /**
   * Get sync status for a key
   */
  async getSyncStatus(key: string): Promise<unknown> {
    this.log('Getting sync status for key:', key);
    const results = await this.executeOnAll(adapter => 
      adapter.getSyncStatus(key)
    );
    return results[0]; // Return first result
  }

  /**
   * Set sync status for a key
   */
  async setSyncStatus(key: string, value: unknown): Promise<void> {
    this.log('Setting sync status for key:', key, 'value:', value);
    await this.executeOnAll(adapter => 
      adapter.setSyncStatus(key, value)
    );
  }
}

/**
 * Create a new HybridStorage instance
 * @param adapters Array of storage adapters to use
 * @param options Configuration options
 * @returns A new HybridStorage instance
 */
export function createHybridStorage(
  adapters: StorageAdapter[] = [],
  options: HybridStorageOptions = {}
): HybridStorage {
  return new HybridStorage(adapters, options);
}

// Export for CommonJS
module.exports = {
  HybridStorage,
  createHybridStorage,
};

export default HybridStorage;
