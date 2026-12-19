/**
 * Cross-Platform DID Management Service
 * 
 * This service provides decentralized identifier (DID) management capabilities
 * that work across web, mobile, and desktop platforms.
 */

import { v4 as uuidv4 } from 'uuid';
import { getPlatform } from '../../lib/utils/platform';

// DID Document interface
export interface DIDDocument {
  id: string;
  controller: string;
  created: string;
  updated: string;
  verificationMethod: Array<{
    id: string;
    type: string;
    controller: string;
    publicKeyHex?: string;
    publicKeyMultibase?: string;
  }>;
  authentication: string[];
  assertionMethod?: string[];
  keyAgreement?: string[];
  capabilityInvocation?: string[];
  capabilityDelegation?: string[];
  service?: Array<{
    id: string;
    type: string;
    serviceEndpoint: string;
  }>;
}

/**
 * Cross-Platform DID Management Service
 */
export class CrossPlatformDIDManagementService {
  private platform: string;
  private didDocuments: Map<string, DIDDocument>;
  private isInitialized: boolean = false;

  /**
   * Constructor
   */
  constructor() {
    this.platform = getPlatform();
    this.didDocuments = new Map<string, DIDDocument>();
  }

  /**
   * Initialize the service
   */
  async initialize(): Promise<void> {
    if (this.isInitialized) {
      return;
    }
    
    try {
      // Load existing DIDs from storage
      await this.loadDIDsFromStorage();
      
      this.isInitialized = true;
      console.log(`[DIDManagementService] Initialized on ${this.platform} platform`);
    } catch (error) {
      console.error('[DIDManagementService] Initialization error:', error);
      throw error;
    }
  }

  /**
   * Create a new DID
   * @param controller Optional controller identity
   * @returns New DID string
   */
  async createDID(controller?: string): Promise<string> {
    if (!this.isInitialized) {
      await this.initialize();
    }
    
    try {
      // Generate a new DID
      const didId = `did:demOS:${uuidv4()}`;
      const didController = controller || didId;
      
      // Create a new key pair for the DID
      const keyId = `${didId}#keys-1`;
      
      // Create the DID document
      const didDocument: DIDDocument = {
        id: didId,
        controller: didController,
        created: new Date().toISOString(),
        updated: new Date().toISOString(),
        verificationMethod: [
          {
            id: keyId,
            type: 'Ed25519VerificationKey2020',
            controller: didController,
            publicKeyMultibase: `z${uuidv4().replace(/-/g, '')}`
          }
        ],
        authentication: [keyId]
      };
      
      // Store the DID document
      this.didDocuments.set(didId, didDocument);
      await this.saveDIDsToStorage();
      
      console.log(`[DIDManagementService] Created new DID: ${didId}`);
      return didId;
    } catch (error) {
      console.error('[DIDManagementService] Error creating DID:', error);
      throw error;
    }
  }

  /**
   * Resolve a DID to get its document
   * @param did DID to resolve
   * @returns DID document or null if not found
   */
  async resolveDID(did: string): Promise<DIDDocument | null> {
    if (!this.isInitialized) {
      await this.initialize();
    }
    
    try {
      // Check if we have the DID document locally
      const didDocument = this.didDocuments.get(did);
      
      if (didDocument) {
        return didDocument;
      }
      
      // If not found locally, we could implement resolution via external resolvers
      // For now, just return null
      console.log(`[DIDManagementService] DID not found: ${did}`);
      return null;
    } catch (error) {
      console.error('[DIDManagementService] Error resolving DID:', error);
      return null;
    }
  }

  /**
   * Update a DID document
   * @param did DID to update
   * @param updates Updates to apply to the DID document
   * @returns Updated DID document or null if not found
   */
  async updateDID(did: string, updates: Partial<DIDDocument>): Promise<DIDDocument | null> {
    if (!this.isInitialized) {
      await this.initialize();
    }
    
    try {
      // Check if we have the DID document
      const didDocument = this.didDocuments.get(did);
      
      if (!didDocument) {
        console.log(`[DIDManagementService] DID not found for update: ${did}`);
        return null;
      }
      
      // Apply updates
      const updatedDocument = {
        ...didDocument,
        ...updates,
        updated: new Date().toISOString()
      };
      
      // Store the updated document
      this.didDocuments.set(did, updatedDocument);
      await this.saveDIDsToStorage();
      
      console.log(`[DIDManagementService] Updated DID: ${did}`);
      return updatedDocument;
    } catch (error) {
      console.error('[DIDManagementService] Error updating DID:', error);
      return null;
    }
  }

  /**
   * Delete a DID
   * @param did DID to delete
   * @returns Whether the deletion was successful
   */
  async deleteDID(did: string): Promise<boolean> {
    if (!this.isInitialized) {
      await this.initialize();
    }
    
    try {
      // Check if we have the DID document
      if (!this.didDocuments.has(did)) {
        console.log(`[DIDManagementService] DID not found for deletion: ${did}`);
        return false;
      }
      
      // Delete the DID document
      this.didDocuments.delete(did);
      await this.saveDIDsToStorage();
      
      console.log(`[DIDManagementService] Deleted DID: ${did}`);
      return true;
    } catch (error) {
      console.error('[DIDManagementService] Error deleting DID:', error);
      return false;
    }
  }

  /**
   * List all DIDs
   * @returns Array of DIDs
   */
  async listDIDs(): Promise<string[]> {
    if (!this.isInitialized) {
      await this.initialize();
    }
    
    try {
      return Array.from(this.didDocuments.keys());
    } catch (error) {
      console.error('[DIDManagementService] Error listing DIDs:', error);
      return [];
    }
  }

  /**
   * Load DIDs from storage
   */
  private async loadDIDsFromStorage(): Promise<void> {
    try {
      // Implementation depends on the platform
      const platform = this.platform;
      let storedDIDs: Record<string, DIDDocument> | null = null;
      
      if (platform === 'web') {
        // Web implementation using localStorage
        const storedData = localStorage.getItem('socra_did_documents');
        if (storedData) {
          storedDIDs = JSON.parse(storedData);
        }
      } else if (platform === 'mobile') {
        // Mobile implementation would use AsyncStorage
        // For now, just use an empty object
        storedDIDs = {};
      } else if (platform === 'desktop') {
        // Desktop implementation would use Tauri's fs API
        // For now, just use an empty object
        storedDIDs = {};
      }
      
      if (storedDIDs) {
        Object.entries(storedDIDs).forEach(([did, document]) => {
          this.didDocuments.set(did, document);
        });
        console.log(`[DIDManagementService] Loaded ${this.didDocuments.size} DIDs from storage`);
      }
    } catch (error) {
      console.error('[DIDManagementService] Error loading DIDs from storage:', error);
      // Continue with an empty map
      this.didDocuments.clear();
    }
  }

  /**
   * Save DIDs to storage
   */
  private async saveDIDsToStorage(): Promise<void> {
    try {
      // Implementation depends on the platform
      const platform = this.platform;
      const didDocumentsObj = Object.fromEntries(this.didDocuments.entries());
      
      if (platform === 'web') {
        // Web implementation using localStorage
        localStorage.setItem('socra_did_documents', JSON.stringify(didDocumentsObj));
      } else if (platform === 'mobile') {
        // Mobile implementation would use AsyncStorage
        // Not implemented yet
      } else if (platform === 'desktop') {
        // Desktop implementation would use Tauri's fs API
        // Not implemented yet
      }
      
      console.log(`[DIDManagementService] Saved ${this.didDocuments.size} DIDs to storage`);
    } catch (error) {
      console.error('[DIDManagementService] Error saving DIDs to storage:', error);
    }
  }
}

export default CrossPlatformDIDManagementService;
