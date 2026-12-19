import type { StorageAdapter, SignedObject } from './types';

/**
 * LocalStorage implementation of StorageAdapter
 */
export class LocalStorageAdapter implements StorageAdapter {
  private namespace: string;
  private debug: boolean;

  /**
   * Create a new LocalStorageAdapter
   * @param options Configuration options
   */
  constructor(options: { namespace?: string; debug?: boolean } = {}) {
    this.namespace = options.namespace || 'demos-storage';
    this.debug = options.debug || false;
    this.log('Initialized LocalStorageAdapter');
  }

  private log(...args: unknown[]): void {
    if (this.debug) {
      console.log('[LocalStorageAdapter]', ...args);
    }
  }

  private getKey(cid: string): string {
    return `${this.namespace}:${cid}`;
  }

  async put<T>(data: SignedObject<T>): Promise<string> {
    const key = this.getKey(data.cid);
    try {
      localStorage.setItem(key, JSON.stringify(data));
      this.log('Stored object with key:', key);
      return data.cid;
    } catch (error) {
      this.log('Error storing object:', error);
      throw new Error(`Failed to store object: ${error}`);
    }
  }

  async get<T>(cid: string): Promise<SignedObject<T> | undefined> {
    const key = this.getKey(cid);
    try {
      const item = localStorage.getItem(key);
      if (!item) {
        this.log('No object found for key:', key);
        return undefined;
      }
      const data = JSON.parse(item) as SignedObject<T>;
      this.log('Retrieved object with key:', key);
      return data;
    } catch (error) {
      this.log('Error retrieving object:', error);
      return undefined;
    }
  }

  async query<T>(options: { type?: string; authorId?: string }): Promise<SignedObject<T>[]> {
    const results: SignedObject<T>[] = [];
    const prefix = `${this.namespace}:`;
    
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key?.startsWith(prefix)) {
          try {
            const item = localStorage.getItem(key);
            if (item) {
              const data = JSON.parse(item) as SignedObject<T>;
              
              // Apply filters
              if (options.type && data.data.type !== options.type) continue;
              if (options.authorId && data.data.authorId !== options.authorId) continue;
              
              results.push(data);
            }
          } catch (error) {
            this.log('Error parsing stored item:', key, error);
          }
        }
      }
      this.log(`Found ${results.length} matching objects`);
    } catch (error) {
      this.log('Error querying objects:', error);
    }
    
    return results;
  }

  async delete(cid: string): Promise<boolean> {
    const key = this.getKey(cid);
    try {
      localStorage.removeItem(key);
      this.log('Deleted object with key:', key);
      return true;
    } catch (error) {
      this.log('Error deleting object:', error);
      return false;
    }
  }

  async clear(): Promise<void> {
    const prefix = `${this.namespace}:`;
    const keysToRemove: string[] = [];
    
    // First, collect all keys to remove
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(prefix)) {
        keysToRemove.push(key);
      }
    }
    
    // Then remove them
    for (const key of keysToRemove) {
      localStorage.removeItem(key);
    }
    
    this.log(`Cleared ${keysToRemove.length} objects`);
  }

  async getSyncStatus(key: string): Promise<unknown> {
    const statusKey = `${this.namespace}:sync:${key}`;
    try {
      const status = localStorage.getItem(statusKey);
      return status ? JSON.parse(status) : null;
    } catch (error) {
      this.log('Error getting sync status:', error);
      return null;
    }
  }

  async setSyncStatus(key: string, value: unknown): Promise<void> {
    const statusKey = `${this.namespace}:sync:${key}`;
    try {
      localStorage.setItem(statusKey, JSON.stringify(value));
    } catch (error) {
      this.log('Error setting sync status:', error);
      throw error;
    }
  }
}

/**
 * Create a new LocalStorageAdapter instance
 */
export function createLocalStorageAdapter(options?: {
  namespace?: string;
  debug?: boolean;
}): LocalStorageAdapter {
  return new LocalStorageAdapter(options);
}

export default LocalStorageAdapter;
