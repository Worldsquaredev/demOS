/**
 * Base interface for all stored entities
 */
export interface BaseEntity {
  cid: string;
  type: string;
  authorId: string;
  timestamp: number;
  data: unknown;
  signature: string;
  publicKey: string;
  vectorClock: Record<string, number>;
  previousCid?: string;
}

/**
 * Signed object that can be stored in the database
 */
export interface SignedObject<T = unknown> {
  cid: string;
  data: T & { type: string; authorId: string };
  timestamp: number;
  signature: string;
  publicKey: string;
  vectorClock?: Record<string, number>;
  previousCid?: string;
}

/**
 * Query options for finding objects
 */
export interface QueryOptions {
  type?: string;
  authorId?: string;
  limit?: number;
  offset?: number;
  sortBy?: 'timestamp' | 'cid';
  sortOrder?: 'asc' | 'desc';
}

/**
 * Storage adapter interface that all storage backends must implement
 */
export interface StorageAdapter {
  /**
   * Store an object in the database
   * @param data The object to store
   * @returns A promise that resolves with the CID of the stored object
   */
  put<T>(data: SignedObject<T>): Promise<string>;

  /**
   * Retrieve an object from the database by its CID
   * @param cid The CID of the object to retrieve
   * @returns A promise that resolves with the object, or undefined if not found
   */
  get<T>(cid: string): Promise<SignedObject<T> | undefined>;

  /**
   * Query objects from the database
   * @param options Query options
   * @returns A promise that resolves with an array of matching objects
   */
  query<T>(options: QueryOptions): Promise<SignedObject<T>[]>;

  /**
   * Delete an object from the database
   * @param cid The CID of the object to delete
   * @returns A promise that resolves when the object has been deleted
   */
  delete(cid: string): Promise<boolean>;

  /**
   * Clear all data from the database
   * @returns A promise that resolves when the database has been cleared
   */
  clear(): Promise<void>;

  /**
   * Records stored after the local receive sequence `seq`, ordered by it.
   * The receive order — not record timestamps — is the sync cursor: a
   * record stored late must reach peers whose cursor already passed its
   * timestamp. `nextSeq` is the last record's seq (== seq when empty).
   */
  listSince?(seq: number, limit: number): Promise<{
    records: SignedObject<unknown>[];
    /** Receive seq per record[i] — lets a puller floor its cursor at the
     *  lowest retried record instead of re-fetching the whole page. */
    seqs: number[];
    nextSeq: number;
  }>;

  /** Highest receive sequence assigned so far. */
  headSeq?(): Promise<number>;

  /** Stable identity of this store — changes when the store is wiped.
   *  Peers keep cursors per (origin, storeId) so a reset store re-syncs. */
  storeId?(): Promise<string>;

  /**
   * Get sync status for a given key
   * @param key The key to get status for
   * @returns A promise that resolves with the status value, or undefined if not set
   */
  getSyncStatus(key: string): Promise<unknown>;

  /**
   * Set sync status for a given key
   * @param key The key to set status for
   * @param value The status value to set
   * @returns A promise that resolves when the status has been set
   */
  setSyncStatus(key: string, value: unknown): Promise<void>;
}

/**
 * Configuration options for a storage adapter
 */
export interface StorageAdapterOptions {
  /**
   * Whether to enable debug logging
   */
  debug?: boolean;
  
  /**
   * A unique namespace for this storage instance
   */
  namespace?: string;
}
