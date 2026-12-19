/**
 * Wallet-to-DID mapping service
 * Handles the relationship between wallet addresses and DIDs
 */
import hybridStorage from '../hybrid-storage';
import { DecentralizedUserProfile } from '../crypto';
import { v4 as uuidv4 } from 'uuid';

// Supported DID methods
export enum DIDMethod {
  ETHR = 'ethr',  // Ethereum-based DID
  KEY = 'key',    // Key-based DID
  WEB = 'web'     // Web-based DID
}

// Mapping between wallet addresses and DIDs
export interface WalletDIDMapping {
  type: 'wallet-did-mapping';
  authorId: string; // Required by HybridStorage
  walletAddress: string;
  did: string;
  createdAt: number;
  updatedAt: number;
}

/**
 * Service to handle wallet address to DID mappings
 */
export class WalletDIDMappingService {
  /**
   * Create a new DID for a wallet address using the specified method
   * 
   * @param walletAddress Ethereum wallet address
   * @param method DID method to use
   * @returns DID string
   */
  static createDID(walletAddress: string, method: DIDMethod = DIDMethod.ETHR): string {
    const normalizedAddress = walletAddress.toLowerCase();
    
    switch (method) {
      case DIDMethod.ETHR:
        return `did:ethr:${normalizedAddress}`;
      case DIDMethod.KEY:
        // For key-based DIDs, we use the wallet address as the key
        return `did:key:z${normalizedAddress.substring(2)}`;
      case DIDMethod.WEB:
        // For web-based DIDs, we use a UUID to create a unique domain
        const uuid = uuidv4().replace(/-/g, '');
        return `did:web:demOS.${uuid}.id`;
      default:
        return `did:ethr:${normalizedAddress}`;
    }
  }

  /**
   * Get a DID for a wallet address
   * If no mapping exists, creates a new DID
   * 
   * @param walletAddress Ethereum wallet address
   * @returns DID string
   */
  static async getDIDForWallet(walletAddress: string): Promise<string> {
    try {
      const normalizedAddress = walletAddress.toLowerCase();
      
      // Check if mapping already exists
      const mappings = await hybridStorage.query<WalletDIDMapping>('wallet-did-mapping');
      const existingMapping = mappings
        .map(m => m.data as unknown as WalletDIDMapping)
        .find(m => m.walletAddress.toLowerCase() === normalizedAddress);
    
    if (existingMapping) {
      return existingMapping.did;
    }
    
    // Create new DID (using did:ethr method by default)
    const did = WalletDIDMappingService.createDID(normalizedAddress, DIDMethod.ETHR);
    
    // Store the mapping
    await hybridStorage.store({
      type: 'wallet-did-mapping',
      authorId: normalizedAddress, // Use wallet address as authorId
      walletAddress: normalizedAddress,
      did,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    } as any, undefined, normalizedAddress);
    
    return did;
    } catch (error) {
      console.error('Error in getDIDForWallet:', error);
      // Return a fallback DID based on the wallet address
      return `did:ethr:${walletAddress.toLowerCase()}`;
    }
  }
  
  /**
   * Get a wallet address for a DID
   * 
   * @param did DID string
   * @returns Wallet address or null if not found
   */
  static async getWalletForDID(did: string): Promise<string | null> {
    // Check if mapping exists
    const mappings = await hybridStorage.query({ type: 'wallet-did-mapping' });
    const existingMapping = mappings
      .map(m => m.data as unknown as WalletDIDMapping)
      .find(m => m.did === did);
    
    return existingMapping ? existingMapping.walletAddress : null;
  }
  
  /**
   * Verify if a wallet address is the owner of a DID
   * 
   * @param walletAddress Ethereum wallet address
   * @param did DID string to verify
   * @returns boolean indicating if the wallet owns the DID
   */
  static async verifyWalletOwnership(walletAddress: string, did: string): Promise<boolean> {
    const normalizedAddress = walletAddress.toLowerCase();
    
    // Check if mapping exists
    const mappings = await hybridStorage.query({ type: 'wallet-did-mapping' });
    const existingMapping = mappings
      .map(m => m.data as unknown as WalletDIDMapping)
      .find(m => m.walletAddress.toLowerCase() === normalizedAddress && m.did === did);
    
    return !!existingMapping;
  }
  
  /**
   * List all DIDs associated with a wallet address
   * 
   * @param walletAddress Ethereum wallet address
   * @returns Array of DIDs
   */
  static async listDIDsForWallet(walletAddress: string): Promise<string[]> {
    const normalizedAddress = walletAddress.toLowerCase();
    
    // Find all mappings for this wallet
    const mappings = await hybridStorage.query({ type: 'wallet-did-mapping' });
    const walletMappings = mappings
      .map(m => m.data as unknown as WalletDIDMapping)
      .filter(m => m.walletAddress.toLowerCase() === normalizedAddress);
    
    return walletMappings.map(m => m.did);
  }
  
  /**
   * List all wallet addresses associated with a DID
   * 
   * @param did DID string
   * @returns Array of wallet addresses
   */
  static async listWalletsForDID(did: string): Promise<string[]> {
    // Find all mappings for this DID
    const mappings = await hybridStorage.query({ type: 'wallet-did-mapping' });
    const didMappings = mappings
      .map(m => m.data as unknown as WalletDIDMapping)
      .filter(m => m.did === did);
    
    return didMappings.map(m => m.walletAddress);
  }

  /**
   * Remove a wallet-to-DID mapping
   * 
   * @param walletAddress Ethereum wallet address
   * @param did DID string
   * @returns boolean indicating if the mapping was removed
   */
  static async removeDIDMapping(walletAddress: string, did: string): Promise<boolean> {
    const normalizedAddress = walletAddress.toLowerCase();
    
    // Find the mapping
    const mappings = await hybridStorage.query({ type: 'wallet-did-mapping' });
    const existingMapping = mappings
      .find(m => {
        const data = m.data as unknown as WalletDIDMapping;
        return data.walletAddress.toLowerCase() === normalizedAddress && data.did === did;
      });
    
    if (existingMapping && existingMapping.cid) {
      // Remove the mapping
      await hybridStorage.delete(existingMapping.cid);
      return true;
    }
    
    return false;
  }
  
  /**
   * Create or update a user profile with wallet information
   * 
   * @param did DID string
   * @param walletAddress Wallet address
   * @param name Optional user name
   */
  static async updateUserProfile(did: string, walletAddress: string, name?: string): Promise<void> {
    // Check if user exists
    const users = await hybridStorage.query({ type: 'user' });
    const existingUser = users
      .map(u => u.data as unknown as DecentralizedUserProfile)
      .find(u => u.did === did);
    
    if (existingUser) {
      // Update existing user
      await hybridStorage.put({
        data: {
          ...existingUser,
          type: 'user',
          authorId: did, // Use DID as authorId
          walletAddress: walletAddress.toLowerCase(),
          name: name || existingUser.name,
          updatedAt: Date.now(),
        },
        timestamp: Date.now(),
        signature: '',  // Will be filled by HybridStorage
        publicKey: walletAddress.toLowerCase(),
        cid: ''  // Will be generated by HybridStorage
      });
    } else {
      // Create new user
      await hybridStorage.put({
        data: {
          type: 'user',
          authorId: did, // Use DID as authorId
          did,
          publicKey: walletAddress.toLowerCase(), // Use wallet address as public key
          walletAddress: walletAddress.toLowerCase(),
          name: name || `User ${did.substring(0, 8)}...`,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
        timestamp: Date.now(),
        signature: '',  // Will be filled by HybridStorage
        publicKey: walletAddress.toLowerCase(),
        cid: ''  // Will be generated by HybridStorage
      });
    }
  }
}

// Export a singleton instance
export const walletDIDMapping = new WalletDIDMappingService();
