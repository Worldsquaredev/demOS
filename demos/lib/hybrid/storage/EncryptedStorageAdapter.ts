import type { StorageAdapter } from './StorageAdapter';
import { base64ToArrayBuffer, arrayBufferToBase64, generateKeyFromPassword, exportKey, importKey } from '../crypto';

export interface EncryptedStorageAdapterOptions {
  /** The underlying storage adapter to use */
  storage: StorageAdapter;
  
  /** The encryption key or a password to derive a key from */
  key?: CryptoKey | string;
  
  /** Salt for key derivation (required if key is a password) */
  salt?: string;
  
  /** Number of iterations for PBKDF2 key derivation */
  iterations?: number;
  
  /** Whether to encrypt keys (default: true) */
  encryptKeys?: boolean;
}

/**
 * A storage adapter that encrypts all data before storing it
 */
export class EncryptedStorageAdapter implements StorageAdapter {
  private storage: StorageAdapter;
  private key: CryptoKey | null = null;
  private keyPromise: Promise<CryptoKey> | null = null;
  private readonly keyAlgorithm = 'AES-GCM';
  private readonly keyUsages: KeyUsage[] = ['encrypt', 'decrypt'];
  private readonly encryptKeys: boolean;
  private readonly salt: string;
  private readonly iterations: number;
  private keyDerivationInProgress = false;

  constructor(options: EncryptedStorageAdapterOptions) {
    this.storage = options.storage;
    this.encryptKeys = options.encryptKeys ?? true;
    this.salt = options.salt || 'default-salt';
    this.iterations = options.iterations || 100000;
    
    if (options.key) {
      if (typeof options.key === 'string') {
        this.keyPromise = this.deriveKey(options.key);
      } else {
        this.key = options.key;
        this.keyPromise = Promise.resolve(this.key);
      }
    }
  }

  /**
   * Derive a cryptographic key from a password
   */
  private async deriveKey(password: string): Promise<CryptoKey> {
    if (this.key) return this.key;
    if (this.keyDerivationInProgress && this.keyPromise) return this.keyPromise;
    
    this.keyDerivationInProgress = true;
    
    try {
      const derivedKey = await generateKeyFromPassword(
        password,
        this.salt,
        this.iterations
      );
      
      this.key = await importKey(
        derivedKey,
        this.keyAlgorithm,
        this.keyUsages
      );
      
      return this.key;
    } finally {
      this.keyDerivationInProgress = false;
    }
  }

  /**
   * Ensure we have a valid encryption key
   */
  private async ensureKey(): Promise<CryptoKey> {
    if (this.key) return this.key;
    if (this.keyPromise) return this.keyPromise;
    
    throw new Error('No encryption key provided. Call setKey() first.');
  }

  /**
   * Set or update the encryption key
   */
  public async setKey(key: CryptoKey | string): Promise<void> {
    if (typeof key === 'string') {
      this.key = await this.deriveKey(key);
    } else {
      this.key = key;
    }
    this.keyPromise = Promise.resolve(this.key);
  }

  /**
   * Encrypt a value
   */
  private async encrypt(value: string): Promise<string> {
    const key = await this.ensureKey();
    const encoder = new TextEncoder();
    const data = encoder.encode(value);
    
    // Generate a random IV (Initialization Vector)
    const iv = crypto.getRandomValues(new Uint8Array(12));
    
    // Encrypt the data
    const encryptedData = await crypto.subtle.encrypt(
      { name: this.keyAlgorithm, iv },
      key,
      data
    );
    
    // Combine IV and encrypted data into a single array
    const result = new Uint8Array(iv.length + encryptedData.byteLength);
    result.set(iv);
    result.set(new Uint8Array(encryptedData), iv.length);
    
    // Convert to base64 for storage
    return arrayBufferToBase64(result.buffer);
  }

  /**
   * Decrypt a value
   */
  private async decrypt(encryptedValue: string): Promise<string> {
    if (!encryptedValue) return '';
    
    const key = await this.ensureKey();
    
    try {
      // Convert from base64 to ArrayBuffer
      const encryptedData = base64ToArrayBuffer(encryptedValue);
      
      // Extract IV (first 12 bytes)
      const iv = encryptedData.slice(0, 12);
      const data = encryptedData.slice(12);
      
      // Decrypt the data
      const decryptedData = await crypto.subtle.decrypt(
        { name: this.keyAlgorithm, iv },
        key,
        data
      );
      
      // Convert to string
      return new TextDecoder().decode(decryptedData);
    } catch (error) {
      console.error('Decryption failed:', error);
      throw new Error('Failed to decrypt data. The encryption key may be incorrect.');
    }
  }

  /**
   * Encrypt a key if needed
   */
  private async maybeEncryptKey(key: string): Promise<string> {
    if (!this.encryptKeys) return key;
    
    // For encrypted keys, we'll use a hash of the original key
    // This ensures consistent key derivation while making it harder to guess keys
    const encoder = new TextEncoder();
    const data = encoder.encode(`key:${key}`);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    return arrayBufferToBase64(hashBuffer);
  }

  async getItem<T = unknown>(key: string): Promise<T | null> {
    try {
      const encryptedKey = await this.maybeEncryptKey(key);
      const encryptedValue = await this.storage.getItem<string>(encryptedKey);
      
      if (encryptedValue === null || encryptedValue === undefined) {
        return null;
      }
      
      const decryptedValue = await this.decrypt(encryptedValue);
      return JSON.parse(decryptedValue) as T;
    } catch (error) {
      console.error(`Error getting item with key ${key}:`, error);
      return null;
    }
  }

  async setItem<T = unknown>(key: string, value: T): Promise<void> {
    try {
      const encryptedKey = await this.maybeEncryptKey(key);
      const stringValue = JSON.stringify(value);
      const encryptedValue = await this.encrypt(stringValue);
      
      await this.storage.setItem(encryptedKey, encryptedValue);
    } catch (error) {
      console.error(`Error setting item with key ${key}:`, error);
      throw error;
    }
  }

  async removeItem(key: string): Promise<void> {
    try {
      const encryptedKey = await this.maybeEncryptKey(key);
      await this.storage.removeItem(encryptedKey);
    } catch (error) {
      console.error(`Error removing item with key ${key}:`, error);
      throw error;
    }
  }

  async clear(): Promise<void> {
    try {
      await this.storage.clear();
    } catch (error) {
      console.error('Error clearing storage:', error);
      throw error;
    }
  }

  async getAllKeys(): Promise<string[]> {
    try {
      const keys = await this.storage.getAllKeys();
      
      if (!this.encryptKeys) {
        return keys;
      }
      
      // Note: With encrypted keys, we can't reliably get the original keys back
      // This is a limitation of the encryption approach
      return keys;
    } catch (error) {
      console.error('Error getting all keys:', error);
      return [];
    }
  }

  /**
   * Export the encryption key for backup or transfer
   */
  public async exportKey(): Promise<JsonWebKey> {
    const key = await this.ensureKey();
    return exportKey(key);
  }

  /**
   * Import an encryption key
   */
  public async importKey(keyData: JsonWebKey): Promise<void> {
    this.key = await importKey(keyData, this.keyAlgorithm, this.keyUsages);
    this.keyPromise = Promise.resolve(this.key);
  }
}
