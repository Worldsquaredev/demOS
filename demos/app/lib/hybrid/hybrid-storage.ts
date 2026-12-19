/**
 * HybridStorage Implementation
 * 
 * This is the core implementation of the HybridStorage system that coordinates
 * multiple storage adapters and provides a unified interface for data storage,
 * retrieval, and synchronization across platforms.
 */

import { v4 as uuidv4 } from 'uuid';
import { 
  SignedObject,
  QueryOptions,
  StorageAdapter,
  HybridStorageOptions,
  Identity,
  SyncStatus,
  DataStorageOptions
} from './types';
import { CryptoUtilsViem } from './crypto-utils';

/**
 * HybridStorage class
 * Provides a unified interface for working with multiple storage adapters
 */
export class HybridStorage {
  private adapters: Map<string, StorageAdapter> = new Map();
  private currentIdentity: Identity | null = null;
  private queryCache: Map<string, { timestamp: number, results: SignedObject<any>[] }> = new Map();
  private debug: boolean;
  private defaultAdapter: string | null = null;
  private replicationStrategy: 'all' | 'priority' | 'custom';
  private enableQueryCache: boolean;

  /**
   * Constructor
   * @param adapters Initial storage adapters
   * @param options HybridStorage options
   */
  constructor(adapters: StorageAdapter[] = [], options: HybridStorageOptions = {}) {
    this.debug = options.debug || false;
    this.replicationStrategy = options.replicationStrategy || 'all';
    this.enableQueryCache = options.queryCache !== false;
    
    // Register initial adapters
    adapters.forEach(adapter => {
      this.registerAdapter(adapter);
    });
    
    // Set default adapter if specified
    if (options.defaultAdapter) {
      this.defaultAdapter = options.defaultAdapter;
    } else if (adapters.length > 0) {
      // Use highest priority adapter as default
      const highestPriorityAdapter = [...this.adapters.values()]
        .sort((a, b) => b.priority - a.priority)[0];
      this.defaultAdapter = highestPriorityAdapter.id;
    }
    
    this.log('Initialized HybridStorage');
  }

  /**
   * Register a new storage adapter
   * @param adapter Storage adapter to register
   */
  registerAdapter(adapter: StorageAdapter): void {
    this.adapters.set(adapter.id, adapter);
    this.log(`Registered adapter: ${adapter.name} (${adapter.id})`);
  }

  /**
   * Unregister a storage adapter
   * @param adapterId ID of the adapter to unregister
   */
  unregisterAdapter(adapterId: string): boolean {
    const result = this.adapters.delete(adapterId);
    if (result) {
      this.log(`Unregistered adapter: ${adapterId}`);
      
      // Update default adapter if needed
      if (this.defaultAdapter === adapterId) {
        const remainingAdapters = [...this.adapters.values()];
        if (remainingAdapters.length > 0) {
          const highestPriorityAdapter = remainingAdapters
            .sort((a, b) => b.priority - a.priority)[0];
          this.defaultAdapter = highestPriorityAdapter.id;
          this.log(`Updated default adapter to: ${this.defaultAdapter}`);
        } else {
          this.defaultAdapter = null;
          this.log('No default adapter available');
        }
      }
    }
    return result;
  }

  /**
   * Get a storage adapter by ID
   * @param adapterId Adapter ID
   */
  getAdapter(adapterId: string): StorageAdapter | undefined {
    return this.adapters.get(adapterId);
  }

  /**
   * Get all registered adapters
   */
  getAdapters(): StorageAdapter[] {
    return [...this.adapters.values()];
  }

  /**
   * Set the current identity for signing data
   * @param identity Identity object
   */
  async setIdentity(identity: Identity): Promise<void> {
    this.currentIdentity = identity;
    this.log('Set identity:', identity.did);
  }

  /**
   * Get the current identity
   */
  getIdentity(): Identity | null {
    return this.currentIdentity;
  }

  /**
   * Verify the signature of a signed object
   * @param signedObject Signed object to verify
   */
  async verifyData<T>(signedObject: SignedObject<T>): Promise<boolean> {
    try {
      return await CryptoUtilsViem.verifySignedObject(signedObject);
    } catch (error) {
      this.log('Error verifying data:', error);
      return false;
    }
  }

  /**
   * Store a signed object in the storage adapters
   * @param signedObject Signed object to store
   * @param options Storage options
   */
  async put<T>(signedObject: SignedObject<T>, options: DataStorageOptions = {}): Promise<string> {
    // Ensure we have a CID
    const cid = signedObject.cid || `cid-${Date.now()}-${uuidv4()}`;
    const objectToStore = {
      ...signedObject,
      cid
    };
    
    // Determine which adapters to use
    let adaptersToUse: StorageAdapter[] = [];
    
    if (options.adapters && options.adapters.length > 0) {
      // Use specified adapters
      adaptersToUse = options.adapters
        .map(id => this.adapters.get(id))
        .filter(Boolean) as StorageAdapter[];
    } else if (this.replicationStrategy === 'all' || options.replicate) {
      // Use all adapters
      adaptersToUse = [...this.adapters.values()];
    } else if (this.replicationStrategy === 'priority') {
      // Use adapters based on priority
      const priority = options.priority || 0;
      adaptersToUse = [...this.adapters.values()]
        .filter(adapter => adapter.priority >= priority);
    } else if (this.defaultAdapter) {
      // Use default adapter
      const defaultAdapter = this.adapters.get(this.defaultAdapter);
      if (defaultAdapter) {
        adaptersToUse = [defaultAdapter];
      }
    }
    
    if (adaptersToUse.length === 0) {
      throw new Error('No storage adapters available');
    }
    
    // Store in all selected adapters
    const promises = adaptersToUse.map(async adapter => {
      try {
        const adapterCid = await adapter.put(objectToStore);
        this.log(`Stored in adapter ${adapter.id}, CID: ${adapterCid}`);
        return { adapter: adapter.id, success: true, cid: adapterCid };
      } catch (error) {
        this.log(`Error storing in adapter ${adapter.id}:`, error);
        return { adapter: adapter.id, success: false, error };
      }
    });
    
    await Promise.all(promises);
    
    // Invalidate query cache
    this.clearQueryCache();
    
    return cid;
  }

  /**
   * Store data and create a signed object
   * @param data Data to store
   * @param options Storage options
   */
  async storeData<T>(data: T, options: DataStorageOptions = {}): Promise<SignedObject<T>> {
    // Check if we have an identity for signing
    if (options.sign !== false && !this.currentIdentity) {
      throw new Error('No identity set for signing data');
    }
    
    // Create signed object
    let signedObject: SignedObject<T>;
    
    if (options.sign !== false && this.currentIdentity?.privateKey) {
      // Sign the data
      signedObject = await CryptoUtilsViem.createSignedObject(
        data,
        this.currentIdentity.privateKey,
        this.currentIdentity.publicKey
      );
    } else {
      // Create unsigned object
      signedObject = {
        data,
        timestamp: Date.now(),
        signature: '',
        publicKey: this.currentIdentity?.publicKey || '',
        cid: `cid-${Date.now()}-${uuidv4()}`
      };
    }
    
    // Store it
    await this.put(signedObject, options);
    return signedObject;
  }

  /**
   * Get a signed object by CID
   * @param cid Content identifier
   */
  async get<T>(cid: string): Promise<SignedObject<T> | undefined> {
    // Try each adapter in priority order
    const adapters = [...this.adapters.values()]
      .sort((a, b) => b.priority - a.priority);
    
    for (const adapter of adapters) {
      try {
        const result = await adapter.get<T>(cid);
        if (result) {
          this.log(`Retrieved from adapter ${adapter.id}, CID: ${cid}`);
          return result;
        }
      } catch (error) {
        this.log(`Error retrieving from adapter ${adapter.id}:`, error);
      }
    }
    
    this.log(`Object not found, CID: ${cid}`);
    return undefined;
  }

  /**
   * Query for signed objects
   * @param options Query options
   */
  async query<T>(options: QueryOptions): Promise<SignedObject<T>[]> {
    // Check query cache if enabled
    if (this.enableQueryCache) {
      const cacheKey = JSON.stringify(options);
      const cachedResult = this.queryCache.get(cacheKey);
      
      if (cachedResult && Date.now() - cachedResult.timestamp < 5000) {
        this.log('Using cached query results');
        return cachedResult.results as SignedObject<T>[];
      }
    }
    
    // Query all adapters in parallel
    const adapterPromises = [...this.adapters.values()].map(async adapter => {
      try {
        return await adapter.query<T>(options);
      } catch (error) {
        this.log(`Error querying adapter ${adapter.id}:`, error);
        return [] as SignedObject<T>[];
      }
    });
    
    const adapterResults = await Promise.all(adapterPromises);
    
    // Merge results and deduplicate by CID
    const mergedResults = new Map<string, SignedObject<T>>();
    
    adapterResults.flat().forEach(obj => {
      if (!mergedResults.has(obj.cid)) {
        mergedResults.set(obj.cid, obj);
      }
    });
    
    const results = [...mergedResults.values()];
    
    // Sort results by timestamp (newest first) if not specified otherwise
    if (!options.sortBy) {
      results.sort((a, b) => b.timestamp - a.timestamp);
    }
    
    // Apply limit and offset
    const offset = options.offset || 0;
    const limit = options.limit || results.length;
    const paginatedResults = results.slice(offset, offset + limit);
    
    // Cache results if enabled
    if (this.enableQueryCache) {
      const cacheKey = JSON.stringify(options);
      this.queryCache.set(cacheKey, {
        timestamp: Date.now(),
        results: paginatedResults
      });
    }
    
    return paginatedResults;
  }

  /**
   * Delete a signed object by CID
   * @param cid Content identifier
   */
  async delete(cid: string): Promise<boolean> {
    // Delete from all adapters
    const promises = [...this.adapters.values()].map(async adapter => {
      try {
        return await adapter.delete(cid);
      } catch (error) {
        this.log(`Error deleting from adapter ${adapter.id}:`, error);
        return false;
      }
    });
    
    const results = await Promise.all(promises);
    
    // Invalidate query cache
    this.clearQueryCache();
    
    // Return true if at least one adapter succeeded
    return results.some(result => result);
  }

  /**
   * Clear all data from all adapters
   */
  async clear(): Promise<void> {
    // Clear all adapters
    const promises = [...this.adapters.values()].map(async adapter => {
      try {
        await adapter.clear();
        return true;
      } catch (error) {
        this.log(`Error clearing adapter ${adapter.id}:`, error);
        return false;
      }
    });
    
    await Promise.all(promises);
    
    // Clear query cache
    this.clearQueryCache();
  }

  /**
   * Clear the query cache
   */
  clearQueryCache(): void {
    this.queryCache.clear();
    this.log('Query cache cleared');
  }

  /**
   * Get sync status for a specific key
   * @param key Sync status key
   */
  async getSyncStatus(key: string): Promise<SyncStatus | null> {
    // This would be implemented with a specific adapter for sync status
    return null;
  }

  /**
   * Set sync status for a specific key
   * @param key Sync status key
   * @param value Sync status value
   */
  async setSyncStatus(key: string, value: SyncStatus): Promise<void> {
    // This would be implemented with a specific adapter for sync status
  }

  /**
   * Log debug messages
   * @param args Log arguments
   */
  private log(...args: unknown[]): void {
    if (this.debug) {
      console.log('[HybridStorage]', ...args);
    }
  }
}

export default HybridStorage;
