import { openDB, DBSchema, IDBPDatabase } from 'idb';
import { SignedObject, StorageAdapter, EntityType, SyncStatus } from '../types';

// Check if we're in a browser environment
const isBrowser = typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';

// Simple interface for stored objects
interface StoredObject<T = any> {
  cid: string;
  type: string;
  authorId: string;
  timestamp: number;
  data: T;
  signature: string;
  publicKey: string;
  vectorClock: Record<string, number>;
  previousCid?: string;
}

// Enable debug logging
const DEBUG = true;
function debugLog(...args: any[]) {
  if (DEBUG) {
    console.log('[IndexedDBAdapter]', ...args);
  }
}

// Base interface for all stored entities
interface BaseEntity {
  id: string;
  type: string;
  authorId: string;
  [key: string]: unknown;
}

interface DemosDB extends DBSchema {
  objects: {
    key: string; // CID
    value: StoredObject;
    indexes: {
      'by-type': string;
      'by-author': string;
      'by-timestamp': number;
    };
  };
  syncStatus: {
    key: string;
    value: {
      key: string;
      value: number | string | boolean | Record<string, unknown>;
    };
  };
}

export class IndexedDBAdapter implements StorageAdapter {
  private dbName = 'demos-hybrid-db';
  private dbVersion = 1;
  private dbPromise: Promise<IDBPDatabase<DemosDB>>;

  constructor() {
    debugLog('Initializing IndexedDBAdapter...');
    
    if (isBrowser) {
      this.dbPromise = this.initDB().then(db => {
        debugLog('Database initialization complete');
        return db;
      }).catch(error => {
        debugLog('Database initialization failed:', error);
        throw error;
      });
      debugLog('Database initialization started');
    } else {
      debugLog('Not in browser environment, IndexedDB not available');
      // Create a promise that never resolves but doesn't throw
      this.dbPromise = new Promise(() => {});
    }
  }

  private async initDB(): Promise<IDBPDatabase<DemosDB>> {
    if (!isBrowser) {
      throw new Error('IndexedDB is not available in this environment');
    }
    
    debugLog(`Opening database '${this.dbName}' (v${this.dbVersion})...`);
    return openDB<DemosDB>(this.dbName, this.dbVersion, {
      upgrade(db, oldVersion, newVersion) {
        debugLog(`Upgrading database from v${oldVersion} to v${newVersion}`);
        
        // Create or upgrade objects store
        if (!db.objectStoreNames.contains('objects')) {
          debugLog('Creating objects store...');
          const objectStore = db.createObjectStore('objects', {
            keyPath: 'cid',
          });

          // Create indexes for querying
          debugLog('Creating indexes...');
          objectStore.createIndex('by-type', 'type');
          objectStore.createIndex('by-author', 'authorId');
          objectStore.createIndex('by-timestamp', 'timestamp');
          debugLog('Database schema initialized');
        } else {
          debugLog('Objects store already exists');
        }

        // Create sync status store
        if (!db.objectStoreNames.contains('syncStatus')) {
          db.createObjectStore('syncStatus', { keyPath: 'key' });
        }
      },
    });
  }

  async get<T>(cid: string): Promise<SignedObject<T> | null> {
    debugLog(`Getting data for CID: ${cid}`);
    if (!isBrowser) {
      debugLog('IndexedDB not available, returning null');
      return null;
    }
    
    try {
      const db = await this.dbPromise;
      const result = await db.get('objects', cid);
      debugLog('Retrieved object:', result ? 'found' : 'not found');
      if (!result) return null;

      return {
        data: result.data as T,
        signature: result.signature,
        publicKey: result.publicKey,
        timestamp: result.timestamp,
        cid: result.cid,
        vectorClock: result.vectorClock,
        previousCid: result.previousCid,
      };
    } catch (error) {
      debugLog('Error retrieving object:', error);
      throw error;
    }
  }

  async put<T>(data: SignedObject<T>): Promise<string> {
    if (!data.cid) {
      throw new Error('SignedObject must have a CID before storage');
    }

    debugLog(`Putting data with CID: ${data.cid}`);
    if (!isBrowser) {
      debugLog('IndexedDB not available, returning CID without storage');
      return data.cid;
    }
    
    try {
      const db = await this.dbPromise;
      const obj: StoredObject<T> = {
        cid: data.cid,
        type: this.detectType(data.data as any),
        authorId: this.extractAuthorId(data.data as any),
        timestamp: data.timestamp,
        data: data.data,
        signature: data.signature,
        publicKey: data.publicKey,
        vectorClock: data.vectorClock || {},
        previousCid: data.previousCid
      };
      
      debugLog('Storing object:', JSON.stringify(obj, null, 2));
      await db.put('objects', obj);
      debugLog('Successfully stored object');
      return data.cid;
    } catch (error) {
      debugLog('Error storing object:', error);
      throw error;
    }
  }

  async query<T>(
    type: EntityType,
    query: Record<string, unknown> = {}
  ): Promise<SignedObject<T>[]> {
    if (!isBrowser) {
      debugLog('IndexedDB not available, returning empty array');
      return [];
    }
    
    const db = await this.dbPromise;
    let results;

    // Simple type-based query
    if (Object.keys(query).length === 0) {
      results = await db.getAllFromIndex('objects', 'by-type', type);
    } else {
      // For more complex queries, we'll need to filter in-memory
      // This is a simplified implementation - consider using a more robust solution for production
      const allOfType = await db.getAllFromIndex('objects', 'by-type', type);
      results = allOfType.filter((item) => {
        return Object.entries(query).every(([key, value]) => {
          return (item.data as Record<string, unknown>)[key] === value;
        });
      });
    }

    return results.map((item) => ({
      data: item.data as T,
      signature: item.signature,
      publicKey: item.publicKey,
      timestamp: item.timestamp,
      cid: item.cid,
      vectorClock: item.vectorClock,
      previousCid: item.previousCid,
    }));
  }

  async getStatus(): Promise<SyncStatus> {
    if (!isBrowser) {
      debugLog('IndexedDB not available, returning default status');
      return {
        lastSync: 0,
        peerCount: 0,
        pendingChanges: 0,
        conflicts: 0,
      };
    }
    
    const db = await this.dbPromise;
    const tx = db.transaction('syncStatus', 'readonly');
    const store = tx.objectStore('syncStatus');

    const [lastSync, peerCount, pendingChanges, conflicts] = await Promise.all([
      store.get('lastSync'),
      store.get('peerCount'),
      store.get('pendingChanges'),
      store.get('conflicts'),
    ]);

    return {
      lastSync: (lastSync?.value as number) || 0,
      peerCount: (peerCount?.value as number) || 0,
      pendingChanges: (pendingChanges?.value as number) || 0,
      conflicts: (conflicts?.value as number) || 0,
    };
  }

  async sync(): Promise<void> {
    // This is a placeholder for the actual sync implementation
    // In a real implementation, this would:
    // 1. Connect to peers
    // 2. Exchange data
    // 3. Resolve conflicts
    // 4. Update sync status
    if (!isBrowser) {
      debugLog('IndexedDB not available, sync operation skipped');
      return;
    }
    
    console.log('Sync operation triggered');
  }

  private detectType(data: any): string {
    if (data?.type) return data.type;
    if (data?.title && data?.content) return 'proposal';
    if (data?.proposalId && data?.options) return 'poll';
    if (data?.pollId && data?.optionId) return 'vote';
    if (data?.username && data?.email) return 'profile';
    return 'unknown';
  }

  private extractAuthorId(data: any): string {
    return data?.authorId || data?.author?.id || 'unknown';
  }
}

/**
 * Create a new IndexedDBAdapter instance
 */
export function createIndexedDBAdapter(
  options: { dbName?: string; debug?: boolean } = {}
): IndexedDBAdapter {
  return new IndexedDBAdapter();
}

// Export a singleton instance for backward compatibility
// Only create the adapter if we're in a browser environment
export const indexedDBAdapter = new IndexedDBAdapter();

export default IndexedDBAdapter;
