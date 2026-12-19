/**
 * Local Storage Adapter
 * 
 * This adapter provides local storage capabilities using platform-specific
 * implementations (IndexedDB for web, AsyncStorage for React Native,
 * and Tauri's fs API for desktop).
 */

import { v4 as uuidv4 } from 'uuid';
import { 
  StorageAdapter,
  StorageAdapterOptions,
  SignedObject,
  QueryOptions,
  AdapterStats
} from '../types';

// Platform detection
const isBrowser = typeof window !== 'undefined';
const isReactNative = typeof navigator !== 'undefined' && navigator.product === 'ReactNative';
const isTauri = isBrowser && window.__TAURI_IPC__ !== undefined;

/**
 * Local Storage Adapter Options
 */
interface LocalStorageAdapterOptions extends StorageAdapterOptions {
  namespace?: string;        // Namespace for storage keys
  persistenceDriver?: any;   // Custom persistence driver
  maxItems?: number;         // Maximum number of items to store
}

/**
 * Local Storage Adapter
 * Provides local storage capabilities using platform-specific implementations
 */
export class LocalStorageAdapter implements StorageAdapter {
  readonly id: string;
  readonly name: string = 'Local Storage';
  readonly description: string = 'Stores data locally using platform-specific storage';
  readonly priority: number = 100; // High priority for local storage
  
  private debug: boolean;
  private namespace: string;
  private maxItems: number;
  private db: any = null;
  private ready: Promise<void>;
  private isInitialized: boolean = false;

  /**
   * Constructor
   * @param options Adapter options
   */
  constructor(options: LocalStorageAdapterOptions = {}) {
    this.id = options.namespace ? `local-${options.namespace}` : `local-${uuidv4()}`;
    this.debug = options.debug || false;
    this.namespace = options.namespace || 'hybrid-storage';
    this.maxItems = options.maxItems || 10000;
    
    // Initialize storage based on platform
    this.ready = this.initStorage();
  }

  /**
   * Initialize storage based on platform
   */
  private async initStorage(): Promise<void> {
    try {
      if (isReactNative) {
        // React Native implementation
        const AsyncStorage = await import('@react-native-async-storage/async-storage').then(m => m.default);
        this.db = AsyncStorage;
        this.log('Initialized React Native AsyncStorage');
      } else if (isTauri) {
        // Tauri implementation
        const fs = await import('@tauri-apps/plugin-fs');
        const path = await import('@tauri-apps/api/path');
        
        // Create app data directory if it doesn't exist
        const appDataDir = await path.appDataDir();
        const storageDir = `${appDataDir}/${this.namespace}`;
        
        try {
          await fs.mkdir(storageDir, { recursive: true });
        } catch (error) {
          // Directory might already exist
          this.log('Storage directory might already exist:', error);
        }
        
        this.db = {
          fs,
          path,
          storageDir
        };
        this.log('Initialized Tauri filesystem storage');
      } else {
        // Web implementation with IndexedDB
        await this.initIndexedDB();
        this.log('Initialized IndexedDB storage');
      }
      
      this.isInitialized = true;
    } catch (error) {
      this.log('Error initializing storage:', error);
      throw error;
    }
  }

  /**
   * Initialize IndexedDB for web platform
   */
  private async initIndexedDB(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error('IndexedDB not supported'));
        return;
      }
      
      const request = window.indexedDB.open(`${this.namespace}-db`, 1);
      
      request.onerror = (event) => {
        this.log('IndexedDB error:', event);
        reject(new Error('Failed to open IndexedDB'));
      };
      
      request.onsuccess = (event) => {
        this.db = (event.target as IDBOpenDBRequest).result;
        resolve();
      };
      
      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        
        // Create object store for signed objects
        if (!db.objectStoreNames.contains('objects')) {
          const objectStore = db.createObjectStore('objects', { keyPath: 'cid' });
          objectStore.createIndex('timestamp', 'timestamp', { unique: false });
          objectStore.createIndex('publicKey', 'publicKey', { unique: false });
          objectStore.createIndex('type', 'data.type', { unique: false });
        }
      };
    });
  }

  /**
   * Ensure storage is initialized
   */
  private async ensureInitialized(): Promise<void> {
    if (!this.isInitialized) {
      await this.ready;
    }
  }

  /**
   * Store a signed object
   * @param object Signed object to store
   */
  async put<T>(object: SignedObject<T>): Promise<string> {
    await this.ensureInitialized();
    
    try {
      if (isReactNative) {
        // React Native implementation
        await this.db.setItem(`${this.namespace}:${object.cid}`, JSON.stringify(object));
      } else if (isTauri) {
        // Tauri implementation
        const { fs } = this.db;
        const filePath = `${this.db.storageDir}/${object.cid}.json`;
        await fs.writeTextFile(filePath, JSON.stringify(object));
      } else {
        // Web implementation with IndexedDB
        await new Promise<void>((resolve, reject) => {
          const transaction = this.db.transaction(['objects'], 'readwrite');
          const objectStore = transaction.objectStore('objects');
          const request = objectStore.put(object);
          
          request.onsuccess = () => resolve();
          request.onerror = (event: any) => {
            this.log('Error storing object:', event);
            reject(new Error('Failed to store object'));
          };
        });
      }
      
      this.log(`Stored object: ${object.cid}`);
      return object.cid;
    } catch (error) {
      this.log('Error in put:', error);
      throw error;
    }
  }

  /**
   * Get a signed object by CID
   * @param cid Content identifier
   */
  async get<T>(cid: string): Promise<SignedObject<T> | undefined> {
    await this.ensureInitialized();
    
    try {
      if (isReactNative) {
        // React Native implementation
        const data = await this.db.getItem(`${this.namespace}:${cid}`);
        return data ? JSON.parse(data) : undefined;
      } else if (isTauri) {
        // Tauri implementation
        const { fs } = this.db;
        const filePath = `${this.db.storageDir}/${cid}.json`;
        
        try {
          const data = await fs.readTextFile(filePath);
          return JSON.parse(data);
        } catch (error) {
          // File might not exist
          return undefined;
        }
      } else {
        // Web implementation with IndexedDB
        return await new Promise<SignedObject<T> | undefined>((resolve, reject) => {
          const transaction = this.db.transaction(['objects'], 'readonly');
          const objectStore = transaction.objectStore('objects');
          const request = objectStore.get(cid);
          
          request.onsuccess = () => {
            resolve(request.result || undefined);
          };
          
          request.onerror = (event: any) => {
            this.log('Error getting object:', event);
            reject(new Error('Failed to get object'));
          };
        });
      }
    } catch (error) {
      this.log('Error in get:', error);
      return undefined;
    }
  }

  /**
   * Query for signed objects
   * @param options Query options
   */
  async query<T>(options: QueryOptions): Promise<SignedObject<T>[]> {
    await this.ensureInitialized();
    
    try {
      let results: SignedObject<T>[] = [];
      
      if (isReactNative) {
        // React Native implementation
        const keys = await this.db.getAllKeys();
        const namespacePrefix = `${this.namespace}:`;
        const relevantKeys = keys.filter((key: string) => key.startsWith(namespacePrefix));
        
        const objects = await Promise.all(
          relevantKeys.map(async (key: string) => {
            const data = await this.db.getItem(key);
            return data ? JSON.parse(data) : null;
          })
        );
        
        results = objects.filter(Boolean);
      } else if (isTauri) {
        // Tauri implementation
        const { fs } = this.db;
        
        try {
          const files = await fs.readDir(this.db.storageDir);
          const jsonFiles = files.filter((file: { name?: string }) => file.name?.endsWith('.json'));

          results = await Promise.all(
            jsonFiles.map(async (file: { name: string }) => {
              const data = await fs.readTextFile(`${this.db.storageDir}/${file.name}`);
              return JSON.parse(data);
            })
          ).then(objects => objects.filter(Boolean));
        } catch (error) {
          this.log('Error reading directory:', error);
          results = [];
        }
      } else {
        // Web implementation with IndexedDB
        results = await new Promise<SignedObject<T>[]>((resolve, reject) => {
          const transaction = this.db.transaction(['objects'], 'readonly');
          const objectStore = transaction.objectStore('objects');
          const request = objectStore.openCursor();
          const objects: SignedObject<T>[] = [];
          
          request.onsuccess = (event: any) => {
            const cursor = event.target.result;
            if (cursor) {
              objects.push(cursor.value);
              cursor.continue();
            } else {
              resolve(objects);
            }
          };
          
          request.onerror = (event: any) => {
            this.log('Error querying objects:', event);
            reject(new Error('Failed to query objects'));
          };
        });
      }
      
      // Apply filters
      let filteredResults = results;
      
      // Filter by type
      if (options.type) {
        filteredResults = filteredResults.filter(obj =>
          obj.data && (obj.data as Record<string, unknown>).type === options.type
        );
      }
      
      // Filter by author ID
      if (options.authorId) {
        filteredResults = filteredResults.filter(obj => 
          obj.publicKey === options.authorId
        );
      }
      
      // Filter by date range
      if (options.startDate) {
        filteredResults = filteredResults.filter(obj => 
          obj.timestamp >= options.startDate!
        );
      }
      
      if (options.endDate) {
        filteredResults = filteredResults.filter(obj => 
          obj.timestamp <= options.endDate!
        );
      }
      
      // Sort results
      if (options.sortBy) {
        filteredResults.sort((a, b) => {
          const aValue = this.getNestedValue(a, options.sortBy!);
          const bValue = this.getNestedValue(b, options.sortBy!);
          
          if (aValue < bValue) return options.sortDirection === 'desc' ? 1 : -1;
          if (aValue > bValue) return options.sortDirection === 'desc' ? -1 : 1;
          return 0;
        });
      } else {
        // Default sort by timestamp (newest first)
        filteredResults.sort((a, b) => b.timestamp - a.timestamp);
      }
      
      // Apply pagination
      const offset = options.offset || 0;
      const limit = options.limit || filteredResults.length;
      
      return filteredResults.slice(offset, offset + limit);
    } catch (error) {
      this.log('Error in query:', error);
      return [];
    }
  }

  /**
   * Delete a signed object by CID
   * @param cid Content identifier
   */
  async delete(cid: string): Promise<boolean> {
    await this.ensureInitialized();
    
    try {
      if (isReactNative) {
        // React Native implementation
        await this.db.removeItem(`${this.namespace}:${cid}`);
      } else if (isTauri) {
        // Tauri implementation
        const { fs } = this.db;
        const filePath = `${this.db.storageDir}/${cid}.json`;
        
        try {
          await fs.remove(filePath);
        } catch (error) {
          // File might not exist
          return false;
        }
      } else {
        // Web implementation with IndexedDB
        await new Promise<void>((resolve, reject) => {
          const transaction = this.db.transaction(['objects'], 'readwrite');
          const objectStore = transaction.objectStore('objects');
          const request = objectStore.delete(cid);
          
          request.onsuccess = () => resolve();
          request.onerror = (event: any) => {
            this.log('Error deleting object:', event);
            reject(new Error('Failed to delete object'));
          };
        });
      }
      
      this.log(`Deleted object: ${cid}`);
      return true;
    } catch (error) {
      this.log('Error in delete:', error);
      return false;
    }
  }

  /**
   * Clear all data
   */
  async clear(): Promise<void> {
    await this.ensureInitialized();
    
    try {
      if (isReactNative) {
        // React Native implementation
        const keys = await this.db.getAllKeys();
        const namespacePrefix = `${this.namespace}:`;
        const relevantKeys = keys.filter((key: string) => key.startsWith(namespacePrefix));
        
        await Promise.all(
          relevantKeys.map((key: string) => this.db.removeItem(key))
        );
      } else if (isTauri) {
        // Tauri implementation
        const { fs } = this.db;
        
        try {
          const files = await fs.readDir(this.db.storageDir);
          const jsonFiles = files.filter((file: { name?: string }) => file.name?.endsWith('.json'));

          await Promise.all(
            jsonFiles.map(async (file: { name: string }) => {
              await fs.remove(`${this.db.storageDir}/${file.name}`);
            })
          );
        } catch (error) {
          this.log('Error clearing directory:', error);
          throw error;
        }
      } else {
        // Web implementation with IndexedDB
        await new Promise<void>((resolve, reject) => {
          const transaction = this.db.transaction(['objects'], 'readwrite');
          const objectStore = transaction.objectStore('objects');
          const request = objectStore.clear();
          
          request.onsuccess = () => resolve();
          request.onerror = (event: any) => {
            this.log('Error clearing objects:', event);
            reject(new Error('Failed to clear objects'));
          };
        });
      }
      
      this.log('Cleared all data');
    } catch (error) {
      this.log('Error in clear:', error);
      throw error;
    }
  }

  /**
   * Check if the adapter is available
   */
  async isAvailable(): Promise<boolean> {
    try {
      await this.ensureInitialized();
      return true;
    } catch (error) {
      return false;
    }
  }

  /**
   * Get adapter statistics
   */
  async getStats(): Promise<AdapterStats> {
    await this.ensureInitialized();
    
    try {
      let itemCount = 0;
      let totalSize = 0;
      
      if (isReactNative) {
        // React Native implementation
        const keys = await this.db.getAllKeys();
        const namespacePrefix = `${this.namespace}:`;
        const relevantKeys = keys.filter((key: string) => key.startsWith(namespacePrefix));
        
        itemCount = relevantKeys.length;
        
        // Estimate size
        for (const key of relevantKeys) {
          const data = await this.db.getItem(key);
          if (data) {
            totalSize += data.length * 2; // Rough estimate of string size in bytes
          }
        }
      } else if (isTauri) {
        // Tauri implementation
        const { fs } = this.db;
        
        try {
          const files = await fs.readDir(this.db.storageDir);
          const jsonFiles = files.filter((file: { name?: string }) => file.name?.endsWith('.json'));

          itemCount = jsonFiles.length;

          // Get file sizes
          for (const file of jsonFiles) {
            if (file.name) {
              const data = await fs.readTextFile(`${this.db.storageDir}/${file.name}`);
              totalSize += data.length;
            }
          }
        } catch (error) {
          this.log('Error getting stats:', error);
        }
      } else {
        // Web implementation with IndexedDB
        const results = await new Promise<{ count: number, size: number }>((resolve, reject) => {
          const transaction = this.db.transaction(['objects'], 'readonly');
          const objectStore = transaction.objectStore('objects');
          const countRequest = objectStore.count();
          let count = 0;
          let size = 0;
          
          countRequest.onsuccess = () => {
            count = countRequest.result;
            
            // Estimate size
            const request = objectStore.openCursor();
            request.onsuccess = (event: any) => {
              const cursor = event.target.result;
              if (cursor) {
                const json = JSON.stringify(cursor.value);
                size += json.length * 2; // Rough estimate of object size in bytes
                cursor.continue();
              } else {
                resolve({ count, size });
              }
            };
          };
          
          countRequest.onerror = (event: any) => {
            this.log('Error getting stats:', event);
            reject(new Error('Failed to get stats'));
          };
        });
        
        itemCount = results.count;
        totalSize = results.size;
      }
      
      return {
        itemCount,
        totalSize,
        status: 'online',
        lastSync: Date.now()
      };
    } catch (error) {
      this.log('Error in getStats:', error);
      return {
        itemCount: 0,
        totalSize: 0,
        status: 'error',
        error: String(error)
      };
    }
  }

  /**
   * Get a nested value from an object using a path string
   * @param obj Object to get value from
   * @param path Path to the value (e.g., 'data.user.name')
   */
  private getNestedValue(obj: any, path: string): any {
    const keys = path.split('.');
    let value = obj;
    
    for (const key of keys) {
      if (value === undefined || value === null) {
        return undefined;
      }
      value = value[key];
    }
    
    return value;
  }

  /**
   * Log debug messages
   * @param args Log arguments
   */
  private log(...args: unknown[]): void {
    if (this.debug) {
      console.log(`[LocalStorageAdapter:${this.id}]`, ...args);
    }
  }
}

export default LocalStorageAdapter;
