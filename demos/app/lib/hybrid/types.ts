/**
 * Core Data Layer Types
 * 
 * This file contains the type definitions for the HybridStorage system,
 * including storage adapters, signed objects, and query options.
 */

/**
 * Signed object interface
 * Represents a data object that has been cryptographically signed
 */
export interface SignedObject<T> {
  data: T;                 // The actual data being stored
  timestamp: number;       // Unix timestamp when the object was created/signed
  signature: string;       // Cryptographic signature of the data
  publicKey: string;       // Public key of the signer (can be a DID)
  cid: string;             // Content identifier (unique ID)
}

/**
 * Query options for retrieving data from storage
 */
export interface QueryOptions {
  type?: string;           // Filter by data type
  authorId?: string;       // Filter by author ID (DID or public key)
  limit?: number;          // Limit number of results
  offset?: number;         // Offset for pagination
  sortBy?: string;         // Field to sort by
  sortDirection?: 'asc' | 'desc'; // Sort direction
  startDate?: number;      // Filter by start date (timestamp)
  endDate?: number;        // Filter by end date (timestamp)
  tags?: string[];         // Filter by tags
  [key: string]: any;      // Additional custom filters
}

/**
 * Storage adapter interface
 * Defines the methods that all storage adapters must implement
 */
export interface StorageAdapter {
  id: string;              // Unique identifier for the adapter
  name: string;            // Human-readable name
  description: string;     // Description of the adapter
  priority: number;        // Priority for read/write operations (higher = more priority)
  
  // Core methods
  put<T>(object: SignedObject<T>): Promise<string>;
  get<T>(cid: string): Promise<SignedObject<T> | undefined>;
  query<T>(options: QueryOptions): Promise<SignedObject<T>[]>;
  delete(cid: string): Promise<boolean>;
  clear(): Promise<void>;
  
  // Status methods
  isAvailable(): Promise<boolean>;
  getStats(): Promise<AdapterStats>;
}

/**
 * Storage adapter statistics
 */
export interface AdapterStats {
  itemCount: number;       // Number of items stored
  totalSize: number;       // Total size in bytes
  lastSync?: number;       // Timestamp of last sync
  status: 'online' | 'offline' | 'syncing' | 'error';
  error?: string;          // Error message if status is 'error'
}

/**
 * Storage adapter options
 */
export interface StorageAdapterOptions {
  debug?: boolean;         // Enable debug logging
  encrypt?: boolean;       // Enable encryption
  encryptionKey?: string;  // Encryption key
  [key: string]: any;      // Additional adapter-specific options
}

/**
 * HybridStorage options
 */
export interface HybridStorageOptions {
  debug?: boolean;         // Enable debug logging
  defaultAdapter?: string; // Default adapter ID
  replicationStrategy?: 'all' | 'priority' | 'custom'; // Replication strategy
  queryCache?: boolean;    // Enable query cache
  adapters?: StorageAdapter[]; // Initial adapters
}

/**
 * Identity interface
 */
export interface Identity {
  did: string;             // Decentralized identifier
  publicKey: string;       // Public key
  privateKey?: string;     // Private key (optional, may not be available)
}

/**
 * Sync status interface
 */
export interface SyncStatus {
  lastSync: number;        // Timestamp of last sync
  status: 'synced' | 'pending' | 'error';
  error?: string;          // Error message if status is 'error'
  pendingItems?: number;   // Number of items pending sync
}

/**
 * Data storage options
 */
export interface DataStorageOptions {
  sign?: boolean;          // Whether to sign the data
  encrypt?: boolean;       // Whether to encrypt the data
  adapters?: string[];     // Specific adapters to use
  replicate?: boolean;     // Whether to replicate to all adapters
  priority?: number;       // Priority for replication
}
