/**
 * HybridStorage Integration
 * 
 * This module integrates the HybridStorage system with the wallet authentication
 * and DID system, providing a unified interface for authenticated data storage,
 * retrieval, and verification across platforms.
 */

import HybridStorage from './hybrid-storage';
import LocalStorageAdapter from './adapters/local-storage-adapter';
import P2PStorageAdapter from './adapters/p2p-storage-adapter';
import { Identity, StorageAdapter } from './types';
import { CrossPlatformDIDManagementService } from '../../auth/did/cross-platform-did-management-service';
import { CrossPlatformDataSigningServiceViemViem } from '../../auth/did/cross-platform-data-signing-service';
import { WalletDIDMappingService } from '../../auth/did/wallet-did-mapping-service';

// Platform detection
const isBrowser = typeof window !== 'undefined';
const isReactNative = typeof navigator !== 'undefined' && navigator.product === 'ReactNative';
const isTauri = isBrowser && typeof window.__TAURI_IPC__ !== 'undefined';

/**
 * HybridStorage Integration Options
 */
interface HybridStorageIntegrationOptions {
  debug?: boolean;
  namespace?: string;
  enableP2P?: boolean;
  bootstrapPeers?: string[];
  autoInitialize?: boolean;
  encryptData?: boolean;
}

/**
 * HybridStorage Integration
 * Integrates HybridStorage with wallet authentication and DID system
 */
export class HybridStorageIntegration {
  private hybridStorage: HybridStorage;
  private didManagementService: CrossPlatformDIDManagementService;
  private dataSigningService: CrossPlatformDataSigningServiceViemViem;
  private walletDIDMappingService: WalletDIDMappingService;
  private debug: boolean;
  private namespace: string;
  private enableP2P: boolean;
  private bootstrapPeers: string[];
  private encryptData: boolean;
  private isInitialized: boolean = false;
  private currentWalletAddress: string | null = null;
  private currentDID: string | null = null;

  /**
   * Constructor
   * @param options Integration options
   */
  constructor(options: HybridStorageIntegrationOptions = {}) {
    this.debug = options.debug || false;
    this.namespace = options.namespace || 'demOS';
    this.enableP2P = options.enableP2P !== false;
    this.bootstrapPeers = options.bootstrapPeers || [];
    this.encryptData = options.encryptData || false;
    
    // Create services
    this.didManagementService = new CrossPlatformDIDManagementService();
    this.dataSigningService = new CrossPlatformDataSigningServiceViemViem();
    this.walletDIDMappingService = new WalletDIDMappingService();
    
    // Create storage adapters
    const adapters: StorageAdapter[] = [
      new LocalStorageAdapter({
        namespace: this.namespace,
        debug: this.debug
      })
    ];
    
    // Add P2P adapter if enabled
    if (this.enableP2P) {
      adapters.push(
        new P2PStorageAdapter({
          namespace: this.namespace,
          bootstrapPeers: this.bootstrapPeers,
          debug: this.debug
        })
      );
    }
    
    // Create HybridStorage instance
    this.hybridStorage = new HybridStorage(adapters, {
      debug: this.debug,
      queryCache: true
    });
    
    // Auto-initialize if specified
    if (options.autoInitialize) {
      this.initialize().catch(error => {
        this.log('Error auto-initializing:', error);
      });
    }
  }

  /**
   * Initialize the integration
   */
  async initialize(): Promise<void> {
    if (this.isInitialized) {
      return;
    }
    
    try {
      this.log('Initializing HybridStorage integration...');
      
      // Initialize services
      await this.didManagementService.initialize();
      await this.dataSigningService.initialize();
      
      this.isInitialized = true;
      this.log('HybridStorage integration initialized');
    } catch (error) {
      this.log('Error initializing HybridStorage integration:', error);
      throw error;
    }
  }

  /**
   * Set the current wallet address
   * @param walletAddress Wallet address
   */
  async setWalletAddress(walletAddress: string): Promise<void> {
    if (!this.isInitialized) {
      await this.initialize();
    }
    
    try {
      this.currentWalletAddress = walletAddress;
      
      // Get or create DID for wallet
      this.currentDID = await this.walletDIDMappingService.getDIDForWallet(walletAddress);
      
      if (!this.currentDID) {
        // Create new DID for wallet
        this.currentDID = await this.didManagementService.createDID();
        
        // Map wallet to DID
        await this.walletDIDMappingService.mapWalletToDID(walletAddress, this.currentDID);
      }

      if (!this.currentDID) {
        throw new Error('Failed to obtain or create a DID for wallet');
      }

      // Get DID document
      const didDocument = await this.didManagementService.resolveDID(this.currentDID);
      
      if (!didDocument) {
        throw new Error(`DID document not found for ${this.currentDID}`);
      }
      
      // Set identity in HybridStorage
      const identity: Identity = {
        did: this.currentDID,
        publicKey: walletAddress,
        // Note: privateKey is not available for wallet-based identities
      };
      
      await this.hybridStorage.setIdentity(identity);
      
      this.log(`Set wallet address: ${walletAddress}, DID: ${this.currentDID}`);
    } catch (error) {
      this.log('Error setting wallet address:', error);
      throw error;
    }
  }

  /**
   * Get the current DID
   */
  getCurrentDID(): string | null {
    return this.currentDID;
  }

  /**
   * Get the current wallet address
   */
  getCurrentWalletAddress(): string | null {
    return this.currentWalletAddress;
  }

  /**
   * Store data
   * @param data Data to store
   * @param options Storage options
   */
  async storeData<T>(data: T, options: any = {}): Promise<string> {
    if (!this.isInitialized) {
      await this.initialize();
    }
    
    if (!this.currentWalletAddress || !this.currentDID) {
      throw new Error('No wallet address or DID set');
    }
    
    try {
      // Prepare data for storage
      const dataToStore = this.encryptData ? 
        await this.encryptDataWithDID(data) : 
        data;
      
      // Create storage options
      const storageOptions = {
        sign: true,
        ...options
      };
      
      // If we're using wallet-based signing, we need to sign the data
      // using the wallet instead of the HybridStorage's built-in signing
      if (storageOptions.sign && this.currentWalletAddress) {
        // Create the data object to sign
        const timestamp = Date.now();
        const dataObject = {
          data: dataToStore,
          timestamp,
          author: this.currentDID,
          nonce: Math.floor(Math.random() * 1000000)
        };
        
        // Sign the data using the wallet
        const signature = await this.dataSigningService.signData(
          JSON.stringify(dataObject),
          this.currentWalletAddress
        );
        
        // Create the signed object manually
        const signedObject = {
          data: dataToStore,
          timestamp,
          signature,
          publicKey: this.currentWalletAddress,
          cid: `cid-${timestamp}-${Math.random().toString(36).substring(2, 9)}`
        };
        
        // Store the signed object
        return await this.hybridStorage.put(signedObject, options);
      } else {
        // Use HybridStorage's built-in signing
        const signedObject = await this.hybridStorage.storeData(dataToStore, storageOptions);
        return signedObject.cid;
      }
    } catch (error) {
      this.log('Error storing data:', error);
      throw error;
    }
  }

  /**
   * Get data by CID
   * @param cid Content identifier
   */
  async getData<T>(cid: string): Promise<T | undefined> {
    if (!this.isInitialized) {
      await this.initialize();
    }
    
    try {
      const signedObject = await this.hybridStorage.get<T>(cid);
      
      if (!signedObject) {
        return undefined;
      }
      
      // Verify the signature
      const isValid = await this.hybridStorage.verifyData(signedObject);
      
      if (!isValid) {
        this.log(`Invalid signature for data: ${cid}`);
        return undefined;
      }
      
      // Decrypt if needed
      if (this.encryptData) {
        return await this.decryptDataWithDID(signedObject.data);
      }
      
      return signedObject.data;
    } catch (error) {
      this.log('Error getting data:', error);
      return undefined;
    }
  }

  /**
   * Query for data
   * @param options Query options
   */
  async queryData<T>(options: any = {}): Promise<T[]> {
    if (!this.isInitialized) {
      await this.initialize();
    }
    
    try {
      const results = await this.hybridStorage.query<T>(options);
      
      // Filter out invalid signatures
      const validResults = await Promise.all(
        results.map(async signedObject => {
          const isValid = await this.hybridStorage.verifyData(signedObject);
          return isValid ? signedObject : null;
        })
      );
      
      // Extract and decrypt data if needed
      const dataResults = await Promise.all(
        validResults
          .filter(Boolean)
          .map(async signedObject => {
            if (this.encryptData) {
              return await this.decryptDataWithDID(signedObject!.data);
            }
            return signedObject!.data;
          })
      );
      
      return dataResults as T[];
    } catch (error) {
      this.log('Error querying data:', error);
      return [];
    }
  }

  /**
   * Delete data by CID
   * @param cid Content identifier
   */
  async deleteData(cid: string): Promise<boolean> {
    if (!this.isInitialized) {
      await this.initialize();
    }
    
    try {
      return await this.hybridStorage.delete(cid);
    } catch (error) {
      this.log('Error deleting data:', error);
      return false;
    }
  }

  /**
   * Clear all data
   */
  async clearData(): Promise<void> {
    if (!this.isInitialized) {
      await this.initialize();
    }
    
    try {
      await this.hybridStorage.clear();
    } catch (error) {
      this.log('Error clearing data:', error);
      throw error;
    }
  }

  /**
   * Encrypt data using DID
   * @param data Data to encrypt
   */
  private async encryptDataWithDID<T>(data: T): Promise<any> {
    if (!this.currentDID) {
      throw new Error('No DID set for encryption');
    }
    
    // In a real implementation, this would use the DID's encryption key
    // For now, we'll just return a mock encrypted object
    return {
      encrypted: true,
      encryptedData: `encrypted-${Date.now()}-${JSON.stringify(data)}`,
      encryptedFor: this.currentDID
    };
  }

  /**
   * Decrypt data using DID
   * @param encryptedData Encrypted data
   */
  private async decryptDataWithDID<T>(encryptedData: any): Promise<T> {
    if (!this.currentDID) {
      throw new Error('No DID set for decryption');
    }
    
    // Check if the data is encrypted
    if (encryptedData && encryptedData.encrypted && encryptedData.encryptedData) {
      // Check if the data was encrypted for this DID
      if (encryptedData.encryptedFor !== this.currentDID) {
        throw new Error('Data was not encrypted for this DID');
      }
      
      // In a real implementation, this would use the DID's decryption key
      // For now, we'll just parse the mock encrypted data
      const encryptedString = encryptedData.encryptedData;
      const jsonStart = encryptedString.indexOf('{');
      
      if (jsonStart >= 0) {
        const jsonString = encryptedString.substring(jsonStart);
        return JSON.parse(jsonString);
      }
      
      throw new Error('Failed to decrypt data');
    }
    
    // Data is not encrypted
    return encryptedData as T;
  }

  /**
   * Get the HybridStorage instance
   */
  getHybridStorage(): HybridStorage {
    return this.hybridStorage;
  }

  /**
   * Get the DID Management Service
   */
  getDIDManagementService(): CrossPlatformDIDManagementService {
    return this.didManagementService;
  }

  /**
   * Get the Data Signing Service
   */
  getDataSigningService(): CrossPlatformDataSigningServiceViemViem {
    return this.dataSigningService;
  }

  /**
   * Get the Wallet-DID Mapping Service
   */
  getWalletDIDMappingService(): WalletDIDMappingService {
    return this.walletDIDMappingService;
  }

  /**
   * Log debug messages
   * @param args Log arguments
   */
  private log(...args: unknown[]): void {
    if (this.debug) {
      console.log('[HybridStorageIntegration]', ...args);
    }
  }
}

export default HybridStorageIntegration;
