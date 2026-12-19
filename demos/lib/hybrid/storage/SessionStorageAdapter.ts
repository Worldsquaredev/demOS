import type { StorageAdapter, SignedObject } from './types';

/**
 * SessionStorage implementation of StorageAdapter
 * Similar to LocalStorage but scoped to the current session
 */
export class SessionStorageAdapter implements StorageAdapter {
  private namespace: string;
  private debug: boolean;

  /**
   * Create a new SessionStorageAdapter
   * @param options Configuration options
   */
  constructor(options: { namespace?: string; debug?: boolean } = {}) {
    this.namespace = options.namespace || 'demos-session-storage';
    this.debug = options.debug || false;
    this.log('Initialized SessionStorageAdapter');
  }

  private log(...args: unknown[]): void {
    if (this.debug) {
      console.log('[SessionStorageAdapter]', ...args);
    }
  }

  private getKey(cid: string): string {
    return `${this.namespace}:${cid}`;
  }

  async put<T>(data: SignedObject<T>): Promise<string> {
    const key = this.getKey(data.cid);
    try {
      sessionStorage.setItem(key, JSON.stringify(data));
      this.log('Stored session object with key:', key);
      return data.cid;
    } catch (error) {
      this.log('Error storing session object:', error);
      throw new Error(`Failed to store session object: ${error}`);
    }
  }

  async get<T>(cid: string): Promise<SignedObject<T> | undefined> {
    const key = this.getKey(cid);
    try {
      const item = sessionStorage.getItem(key);
      if (!item) {
        this.log('No session object found for key:', key);
        return undefined;
      }
      const data = JSON.parse(item) as SignedObject<T>;
      this.log('Retrieved session object with key:', key);
      return data;
    } catch (error) {
      this.log('Error retrieving session object:', error);
      return undefined;
    }
  }

  async query<T>(options: { type?: string; authorId?: string }): Promise<SignedObject<T>[]> {
    const results: SignedObject<T>[] = [];
    const prefix = `${this.namespace}:`;
    
    try {
      for (let i = 0; i < sessionStorage.length; i++) {
        const key = sessionStorage.key(i);
        if (key?.startsWith(prefix)) {
          try {
            const item = sessionStorage.getItem(key);
            if (item) {
              const data = JSON.parse(item) as SignedObject<T>;
              
              // Apply filters
              if (options.type && data.data.type !== options.type) continue;
              if (options.authorId && data.data.authorId !== options.authorId) continue;
              
              results.push(data);
            }
          } catch (error) {
            this.log('Error parsing stored session item:', key, error);
          }
        }
      }
      this.log(`Found ${results.length} matching session objects`);
    } catch (error) {
      this.log('Error querying session objects:', error);
    }
    
    return results;
  }

  async delete(cid: string): Promise<boolean> {
    const key = this.getKey(cid);
    try {
      sessionStorage.removeItem(key);
      this.log('Deleted session object with key:', key);
      return true;
    } catch (error) {
      this.log('Error deleting session object:', error);
      return false;
    }
  }

  async clear(): Promise<void> {
    const prefix = `${this.namespace}:`;
    const keysToRemove: string[] = [];
    
    // First, collect all keys to remove
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i);
      if (key?.startsWith(prefix)) {
        keysToRemove.push(key);
      }
    }
    
    // Then remove them
    for (const key of keysToRemove) {
      sessionStorage.removeItem(key);
    }
    
    this.log(`Cleared ${keysToRemove.length} session objects`);
  }

  async getSyncStatus(key: string): Promise<unknown> {
    const statusKey = `${this.namespace}:sync:${key}`;
    try {
      const status = sessionStorage.getItem(statusKey);
      return status ? JSON.parse(status) : null;
    } catch (error) {
      this.log('Error getting session sync status:', error);
      return null;
    }
  }

  async setSyncStatus(key: string, value: unknown): Promise<void> {
    const statusKey = `${this.namespace}:sync:${key}`;
    try {
      sessionStorage.setItem(statusKey, JSON.stringify(value));
    } catch (error) {
      this.log('Error setting session sync status:', error);
      throw error;
    }
  }
}

/**
 * Create a new SessionStorageAdapter instance
 */
export function createSessionStorageAdapter(options?: {
  namespace?: string;
  debug?: boolean;
}): SessionStorageAdapter {
  return new SessionStorageAdapter(options);
}

export default SessionStorageAdapter;
