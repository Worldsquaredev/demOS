/**
 * Wallet-DID Mapping Service
 * 
 * This service manages the mapping between wallet addresses and DIDs,
 * providing cross-platform storage and retrieval of these mappings.
 */

import { getPlatform } from '../../lib/utils/platform';

/**
 * Wallet-DID Mapping Service
 */
export class WalletDIDMappingService {
  private platform: string;
  private walletToDIDMap: Map<string, string>;
  private didToWalletMap: Map<string, string>;
  private isInitialized: boolean = false;

  /**
   * Constructor
   */
  constructor() {
    this.platform = getPlatform();
    this.walletToDIDMap = new Map<string, string>();
    this.didToWalletMap = new Map<string, string>();
  }

  /**
   * Initialize the service
   */
  async initialize(): Promise<void> {
    if (this.isInitialized) {
      return;
    }
    
    try {
      // Load existing mappings from storage
      await this.loadMappingsFromStorage();
      
      this.isInitialized = true;
      console.log(`[WalletDIDMappingService] Initialized on ${this.platform} platform`);
    } catch (error) {
      console.error('[WalletDIDMappingService] Initialization error:', error);
      throw error;
    }
  }

  /**
   * Map a wallet address to a DID
   * @param walletAddress Wallet address
   * @param did DID
   */
  async mapWalletToDID(walletAddress: string, did: string): Promise<void> {
    if (!this.isInitialized) {
      await this.initialize();
    }
    
    try {
      // Normalize wallet address
      const normalizedWalletAddress = walletAddress.toLowerCase();
      
      // Store the mapping
      this.walletToDIDMap.set(normalizedWalletAddress, did);
      this.didToWalletMap.set(did, normalizedWalletAddress);
      
      // Save to storage
      await this.saveMappingsToStorage();
      
      console.log(`[WalletDIDMappingService] Mapped wallet ${normalizedWalletAddress} to DID ${did}`);
    } catch (error) {
      console.error('[WalletDIDMappingService] Error mapping wallet to DID:', error);
      throw error;
    }
  }

  /**
   * Get the DID for a wallet address
   * @param walletAddress Wallet address
   * @returns DID or null if not found
   */
  async getDIDForWallet(walletAddress: string): Promise<string | null> {
    if (!this.isInitialized) {
      await this.initialize();
    }
    
    try {
      // Normalize wallet address
      const normalizedWalletAddress = walletAddress.toLowerCase();
      
      // Get the DID
      const did = this.walletToDIDMap.get(normalizedWalletAddress);
      
      return did || null;
    } catch (error) {
      console.error('[WalletDIDMappingService] Error getting DID for wallet:', error);
      return null;
    }
  }

  /**
   * Get the wallet address for a DID
   * @param did DID
   * @returns Wallet address or null if not found
   */
  async getWalletForDID(did: string): Promise<string | null> {
    if (!this.isInitialized) {
      await this.initialize();
    }
    
    try {
      // Get the wallet address
      const walletAddress = this.didToWalletMap.get(did);
      
      return walletAddress || null;
    } catch (error) {
      console.error('[WalletDIDMappingService] Error getting wallet for DID:', error);
      return null;
    }
  }

  /**
   * Remove a mapping
   * @param walletAddressOrDID Wallet address or DID
   * @returns Whether the mapping was removed
   */
  async removeMapping(walletAddressOrDID: string): Promise<boolean> {
    if (!this.isInitialized) {
      await this.initialize();
    }
    
    try {
      // Check if it's a wallet address
      const normalizedInput = walletAddressOrDID.toLowerCase();
      let removed = false;
      
      if (this.walletToDIDMap.has(normalizedInput)) {
        // It's a wallet address
        const did = this.walletToDIDMap.get(normalizedInput);
        this.walletToDIDMap.delete(normalizedInput);
        
        if (did) {
          this.didToWalletMap.delete(did);
        }
        
        removed = true;
      } else if (this.didToWalletMap.has(walletAddressOrDID)) {
        // It's a DID
        const walletAddress = this.didToWalletMap.get(walletAddressOrDID);
        this.didToWalletMap.delete(walletAddressOrDID);
        
        if (walletAddress) {
          this.walletToDIDMap.delete(walletAddress);
        }
        
        removed = true;
      }
      
      if (removed) {
        // Save to storage
        await this.saveMappingsToStorage();
        console.log(`[WalletDIDMappingService] Removed mapping for ${walletAddressOrDID}`);
      }
      
      return removed;
    } catch (error) {
      console.error('[WalletDIDMappingService] Error removing mapping:', error);
      return false;
    }
  }

  /**
   * List all mappings
   * @returns Array of [wallet, DID] pairs
   */
  async listMappings(): Promise<Array<[string, string]>> {
    if (!this.isInitialized) {
      await this.initialize();
    }
    
    try {
      return Array.from(this.walletToDIDMap.entries());
    } catch (error) {
      console.error('[WalletDIDMappingService] Error listing mappings:', error);
      return [];
    }
  }

  /**
   * Load mappings from storage
   */
  private async loadMappingsFromStorage(): Promise<void> {
    try {
      // Implementation depends on the platform
      const platform = this.platform;
      let storedMappings: Record<string, string> | null = null;
      
      if (platform === 'web') {
        // Web implementation using localStorage
        const storedData = localStorage.getItem('socra_wallet_did_mappings');
        if (storedData) {
          storedMappings = JSON.parse(storedData);
        }
      } else if (platform === 'mobile') {
        // Mobile implementation would use AsyncStorage
        // For now, just use an empty object
        storedMappings = {};
      } else if (platform === 'desktop') {
        // Desktop implementation would use Tauri's fs API
        // For now, just use an empty object
        storedMappings = {};
      }
      
      if (storedMappings) {
        // Clear existing mappings
        this.walletToDIDMap.clear();
        this.didToWalletMap.clear();
        
        // Load mappings
        Object.entries(storedMappings).forEach(([wallet, did]) => {
          this.walletToDIDMap.set(wallet.toLowerCase(), did);
          this.didToWalletMap.set(did, wallet.toLowerCase());
        });
        
        console.log(`[WalletDIDMappingService] Loaded ${this.walletToDIDMap.size} mappings from storage`);
      }
    } catch (error) {
      console.error('[WalletDIDMappingService] Error loading mappings from storage:', error);
      // Continue with empty maps
      this.walletToDIDMap.clear();
      this.didToWalletMap.clear();
    }
  }

  /**
   * Save mappings to storage
   */
  private async saveMappingsToStorage(): Promise<void> {
    try {
      // Implementation depends on the platform
      const platform = this.platform;
      const mappingsObj = Object.fromEntries(this.walletToDIDMap.entries());
      
      if (platform === 'web') {
        // Web implementation using localStorage
        localStorage.setItem('socra_wallet_did_mappings', JSON.stringify(mappingsObj));
      } else if (platform === 'mobile') {
        // Mobile implementation would use AsyncStorage
        // Not implemented yet
      } else if (platform === 'desktop') {
        // Desktop implementation would use Tauri's fs API
        // Not implemented yet
      }
      
      console.log(`[WalletDIDMappingService] Saved ${this.walletToDIDMap.size} mappings to storage`);
    } catch (error) {
      console.error('[WalletDIDMappingService] Error saving mappings to storage:', error);
    }
  }
}

export default WalletDIDMappingService;
