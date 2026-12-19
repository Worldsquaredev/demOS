import { CryptoUtilsViem } from './crypto';
import { SignedObject } from './types';

export interface Identity {
  did: string;
  publicKey: string;
  privateKey: string;
  name?: string;
  createdAt: number;
  lastUsed: number;
}

export class IdentityService {
  private static STORAGE_KEY = 'demos-identities';
  private static CURRENT_IDENTITY_KEY = 'demos-current-identity';

  /**
   * Generate a new identity
   */
  static async createIdentity(name?: string): Promise<Identity> {
    // In a real implementation, this would generate a proper key pair
    // For now, we'll use a simple implementation with random values
    const keyPair = await this.generateKeyPair();
    
    const did = `did:key:${keyPair.publicKey.substring(0, 32)}`;
    
    const identity: Identity = {
      did,
      publicKey: keyPair.publicKey,
      privateKey: keyPair.privateKey,
      name,
      createdAt: Date.now(),
      lastUsed: Date.now(),
    };

    // Save the new identity
    await this.saveIdentity(identity);
    
    return identity;
  }

  /**
   * Get the current active identity
   */
  static async getCurrentIdentity(): Promise<Identity | null> {
    if (typeof window === 'undefined') return null;
    
    const identityId = localStorage.getItem(this.CURRENT_IDENTITY_KEY);
    if (!identityId) return null;
    
    return this.getIdentity(identityId);
  }

  /**
   * Set the current active identity
   */
  static async setCurrentIdentity(did: string): Promise<boolean> {
    const identity = await this.getIdentity(did);
    if (!identity) return false;
    
    localStorage.setItem(this.CURRENT_IDENTITY_KEY, did);
    return true;
  }

  /**
   * Get all stored identities
   */
  static async listIdentities(): Promise<Identity[]> {
    if (typeof window === 'undefined') return [];
    
    const identitiesJson = localStorage.getItem(this.STORAGE_KEY);
    if (!identitiesJson) return [];
    
    try {
      return JSON.parse(identitiesJson);
    } catch (e) {
      console.error('Failed to parse identities:', e);
      return [];
    }
  }

  /**
   * Sign data with the current identity
   */
  static async signData<T extends { type: string; authorId: string }>(
    data: T,
    identity: Identity
  ): Promise<SignedObject<T>> {
    const signedObject = await CryptoUtilsViem.createSignedObject(
      data,
      identity.privateKey,
      identity.publicKey,
      {}, // vectorClock
      undefined // previousCid
    );
    
    // Update last used timestamp
    await this.updateLastUsed(identity.did);
    
    return signedObject;
  }

  /**
   * Verify signed data
   */
  static async verifyData<T>(
    signedObject: SignedObject<T>
  ): Promise<boolean> {
    return CryptoUtilsViem.verifySignedObject(signedObject);
  }

  private static async generateKeyPair(): Promise<{
    publicKey: string;
    privateKey: string;
  }> {
    // In a real implementation, this would use a proper cryptographic library
    // For now, we'll use a simple implementation with random values
    const array = new Uint8Array(32);
    crypto.getRandomValues(array);
    const privateKey = Array.from(array, byte => 
      byte.toString(16).padStart(2, '0')
    ).join('');
    
    // In a real implementation, we would derive the public key from the private key
    const publicKey = `pub_${privateKey.substring(0, 44)}`;
    
    return { publicKey, privateKey };
  }

  private static async saveIdentity(identity: Identity): Promise<void> {
    const identities = await this.listIdentities();
    const existingIndex = identities.findIndex(id => id.did === identity.did);
    
    if (existingIndex >= 0) {
      identities[existingIndex] = identity;
    } else {
      identities.push(identity);
    }
    
    localStorage.setItem(this.STORAGE_KEY, JSON.stringify(identities));
  }

  private static async getIdentity(did: string): Promise<Identity | null> {
    const identities = await this.listIdentities();
    return identities.find(id => id.did === did) || null;
  }

  private static async updateLastUsed(did: string): Promise<void> {
    const identity = await this.getIdentity(did);
    if (!identity) return;
    
    identity.lastUsed = Date.now();
    await this.saveIdentity(identity);
  }
}

export const identityService = new IdentityService();
