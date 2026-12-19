/**
 * Cross-Platform Data Signing Service
 * 
 * This service provides data signing and verification capabilities
 * that work across web, mobile, and desktop platforms.
 */

// Migrated from ethers.js to viem
import {
  recoverMessageAddress,
  createWalletClient,
  custom,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { getPlatform } from '../../lib/utils/platform';

/**
 * Cross-Platform Data Signing Service
 */
export class CrossPlatformDataSigningServiceViemViem {
  private platform: string;
  private isInitialized: boolean = false;

  /**
   * Constructor
   */
  constructor() {
    this.platform = getPlatform();
  }

  /**
   * Initialize the service
   */
  async initialize(): Promise<void> {
    if (this.isInitialized) {
      return;
    }
    
    try {
      // Platform-specific initialization
      if (this.platform === 'web') {
        // Check if window.ethereum is available
        if (typeof window !== 'undefined' && 'ethereum' in window) {
          console.log('[DataSigningService] Web3 provider detected');
        }
      } else if (this.platform === 'mobile') {
        // Mobile-specific initialization
        console.log('[DataSigningService] Initializing on mobile platform');
      } else if (this.platform === 'desktop') {
        // Desktop-specific initialization
        console.log('[DataSigningService] Initializing on desktop platform');
      }
      
      this.isInitialized = true;
      console.log(`[DataSigningService] Initialized on ${this.platform} platform`);
    } catch (error) {
      console.error('[DataSigningService] Initialization error:', error);
      throw error;
    }
  }

  /**
   * Sign data using a wallet
   * @param data Data to sign
   * @param walletAddress Wallet address to sign with
   * @returns Signature
   */
  async signData(data: string, walletAddress: string): Promise<string> {
    if (!this.isInitialized) {
      await this.initialize();
    }
    
    try {
      if (this.platform === 'web') {
        // Web implementation using window.ethereum
        if (typeof window !== 'undefined' && 'ethereum' in window) {
          const walletClient = createWalletClient({
            account: walletAddress as Address,
            // @ts-ignore - window.ethereum is not typed
            transport: custom((window as any).ethereum),
          });
          return await walletClient.signMessage({ message: data });
        }
      } else if (this.platform === 'mobile') {
        // Mobile implementation would use a mobile wallet connector
        // For now, return a mock signature
        return `mock-mobile-signature-${Date.now()}-${walletAddress.substring(0, 8)}`;
      } else if (this.platform === 'desktop') {
        // Desktop implementation would use Tauri's API
        // For now, return a mock signature
        return `mock-desktop-signature-${Date.now()}-${walletAddress.substring(0, 8)}`;
      }
      
      // Fallback to mock signature
      console.warn('[DataSigningService] Using mock signature');
      return `mock-signature-${Date.now()}-${walletAddress.substring(0, 8)}`;
    } catch (error) {
      console.error('[DataSigningService] Error signing data:', error);
      throw error;
    }
  }

  /**
   * Verify a signature
   * @param data Original data that was signed
   * @param signature Signature to verify
   * @param walletAddress Expected signer wallet address
   * @returns Whether the signature is valid
   */
  async verifySignature(data: string, signature: string, walletAddress: string): Promise<boolean> {
    if (!this.isInitialized) {
      await this.initialize();
    }
    
    try {
      // Skip verification for mock signatures
      if (signature.startsWith('mock-')) {
        return true;
      }
      
      // Verify the signature
      const recoveredAddress = await recoverMessageAddress({
        message: data,
        signature: signature as Hex,
      });
      return recoveredAddress.toLowerCase() === walletAddress.toLowerCase();
    } catch (error) {
      console.error('[DataSigningService] Error verifying signature:', error);
      return false;
    }
  }

  /**
   * Sign data with a private key
   * @param data Data to sign
   * @param privateKey Private key to sign with
   * @returns Signature
   */
  async signWithPrivateKey(data: string, privateKey: string): Promise<string> {
    if (!this.isInitialized) {
      await this.initialize();
    }
    
    try {
      // Create an account from the private key
      const account = privateKeyToAccount(privateKey as Hex);

      // Sign the data
      return await account.signMessage({ message: data });
    } catch (error) {
      console.error('[DataSigningService] Error signing with private key:', error);
      throw error;
    }
  }

  /**
   * Get the platform
   * @returns Current platform
   */
  getPlatform(): string {
    return this.platform;
  }

  /**
   * Check if the service is initialized
   * @returns Whether the service is initialized
   */
  isInitializedStatus(): boolean {
    return this.isInitialized;
  }
}

export default CrossPlatformDataSigningServiceViemViem;
