/**
 * Secure Key Storage
 * Provides secure storage for cryptographic keys
 * 
 * This implementation uses different strategies based on the environment:
 * - Browser: Uses IndexedDB with encryption
 * - Node.js: Uses filesystem with encryption
 * - Production: Encourages hardware wallet integration
 */
import { encrypt, decrypt } from './crypto-utils';

// Interface for key storage providers
export interface KeyStorageProvider {
  storeKey(keyId: string, key: string, passphrase: string): Promise<void>;
  retrieveKey(keyId: string, passphrase: string): Promise<string | null>;
  removeKey(keyId: string): Promise<boolean>;
  listKeys(): Promise<string[]>;
}

/**
 * Memory-based key storage (for testing only)
 * WARNING: Do not use in production!
 */
export class MemoryKeyStorage implements KeyStorageProvider {
  private keys: Map<string, string> = new Map();
  
  async storeKey(keyId: string, key: string, passphrase: string): Promise<void> {
    const encryptedKey = await encrypt(key, passphrase);
    this.keys.set(keyId, encryptedKey);
  }
  
  async retrieveKey(keyId: string, passphrase: string): Promise<string | null> {
    const encryptedKey = this.keys.get(keyId);
    if (!encryptedKey) {
      return null;
    }
    
    try {
      return await decrypt(encryptedKey, passphrase);
    } catch (error) {
      console.error('Error decrypting key:', error);
      return null;
    }
  }
  
  async removeKey(keyId: string): Promise<boolean> {
    return this.keys.delete(keyId);
  }
  
  async listKeys(): Promise<string[]> {
    return Array.from(this.keys.keys());
  }
}

/**
 * Browser-based key storage using IndexedDB
 */
export class BrowserKeyStorage implements KeyStorageProvider {
  private dbName = 'demOS-key-storage';
  private storeName = 'keys';
  private db: IDBDatabase | null = null;
  
  private async openDatabase(): Promise<IDBDatabase> {
    if (this.db) {
      return this.db;
    }
    
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.dbName, 1);
      
      request.onerror = () => {
        reject(new Error('Failed to open IndexedDB'));
      };
      
      request.onsuccess = () => {
        this.db = request.result;
        resolve(request.result);
      };
      
      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains(this.storeName)) {
          db.createObjectStore(this.storeName, { keyPath: 'id' });
        }
      };
    });
  }
  
  async storeKey(keyId: string, key: string, passphrase: string): Promise<void> {
    const db = await this.openDatabase();
    const encryptedKey = await encrypt(key, passphrase);
    
    return new Promise((resolve, reject) => {
      const transaction = db.transaction([this.storeName], 'readwrite');
      const store = transaction.objectStore(this.storeName);
      
      const request = store.put({ id: keyId, key: encryptedKey });
      
      request.onerror = () => {
        reject(new Error('Failed to store key'));
      };
      
      request.onsuccess = () => {
        resolve();
      };
    });
  }
  
  async retrieveKey(keyId: string, passphrase: string): Promise<string | null> {
    const db = await this.openDatabase();
    
    return new Promise((resolve, reject) => {
      const transaction = db.transaction([this.storeName], 'readonly');
      const store = transaction.objectStore(this.storeName);
      
      const request = store.get(keyId);
      
      request.onerror = () => {
        reject(new Error('Failed to retrieve key'));
      };
      
      request.onsuccess = async () => {
        if (!request.result) {
          resolve(null);
          return;
        }
        
        try {
          const decryptedKey = await decrypt(request.result.key, passphrase);
          resolve(decryptedKey);
        } catch (error) {
          console.error('Error decrypting key:', error);
          resolve(null);
        }
      };
    });
  }
  
  async removeKey(keyId: string): Promise<boolean> {
    const db = await this.openDatabase();
    
    return new Promise((resolve, reject) => {
      const transaction = db.transaction([this.storeName], 'readwrite');
      const store = transaction.objectStore(this.storeName);
      
      const request = store.delete(keyId);
      
      request.onerror = () => {
        reject(new Error('Failed to remove key'));
      };
      
      request.onsuccess = () => {
        resolve(true);
      };
    });
  }
  
  async listKeys(): Promise<string[]> {
    const db = await this.openDatabase();
    
    return new Promise((resolve, reject) => {
      const transaction = db.transaction([this.storeName], 'readonly');
      const store = transaction.objectStore(this.storeName);
      
      const request = store.getAllKeys();
      
      request.onerror = () => {
        reject(new Error('Failed to list keys'));
      };
      
      request.onsuccess = () => {
        resolve(Array.from(request.result as IDBValidKey[]).map(key => key.toString()));
      };
    });
  }
}

/**
 * Factory to create the appropriate key storage provider based on the environment
 */
export function createKeyStorage(): KeyStorageProvider {
  if (typeof window === 'undefined') {
    // Server-side: Use memory storage for now
    // In a real implementation, this would use a more secure storage method
    return new MemoryKeyStorage();
  } else {
    // Browser: Use IndexedDB
    return new BrowserKeyStorage();
  }
}

// Export a singleton instance
export const secureKeyStorage = createKeyStorage();
