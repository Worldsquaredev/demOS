/**
 * Cross-Platform Data Signing Service
 * 
 * This service provides data signing functionality across web, mobile, and desktop platforms.
 * It integrates with the cross-platform DID management system and wallet authentication
 * to enable secure data signing and verification using DIDs.
 */

// Migrated from ethers.js to viem
import {
  recoverMessageAddress,
  createWalletClient,
  custom,
  getAddress,
  type Address,
  type Hex,
} from 'viem';
import { CrossPlatformDIDManagementService } from './cross-platform-did-management';
import { CrossPlatformDIDMappingService } from '../wallet/cross-platform-did-mapping';

// Platform detection
const isBrowser = typeof window !== 'undefined';
const isReactNative = typeof navigator !== 'undefined' && navigator.product === 'ReactNative';
const isTauri = isBrowser && window.__TAURI_IPC__ !== undefined;

// Import platform-specific wallet signing
let walletSigning: any;

// Dynamic imports to avoid reference errors on different platforms
if (isBrowser && !isReactNative && !isTauri) {
  // Web implementation
  try {
    walletSigning = require('../wallet/web-wallet-signing').default;
  } catch (error) {
    console.warn('Web wallet signing module not available');
  }
} else if (isReactNative) {
  // Mobile implementation
  try {
    walletSigning = require('../wallet/mobile-wallet-signing').default;
  } catch (error) {
    console.warn('Mobile wallet signing module not available');
  }
} else if (isTauri) {
  // Desktop implementation
  try {
    walletSigning = require('../wallet/desktop-wallet-signing').default;
  } catch (error) {
    console.warn('Desktop wallet signing module not available');
  }
}

// Signature types
export enum SignatureType {
  ETHEREUM_PERSONAL_SIGN = 'ethereum-personal-sign',
  ETHEREUM_SIGN_TYPED_DATA = 'ethereum-sign-typed-data',
  JWS = 'jws',
  ED25519 = 'ed25519'
}

// Signed data interface
export interface SignedData {
  data: any;
  signature: string;
  signer: string;
  signatureType: SignatureType;
  timestamp: number;
}

/**
 * Cross-platform data signing service
 */
export class CrossPlatformDataSigningServiceViemViem {
  /**
   * Sign data with a DID
   * 
   * @param did DID string
   * @param data Data to sign
   * @param signatureType Signature type
   * @returns Signed data
   */
  static async signData(
    did: string,
    data: any,
    signatureType: SignatureType = SignatureType.ETHEREUM_PERSONAL_SIGN
  ): Promise<SignedData | null> {
    try {
      // Get wallet address for DID
      const walletAddress = await CrossPlatformDIDMappingService.getWalletForDID(did);
      
      if (!walletAddress) {
        throw new Error(`No wallet address found for DID: ${did}`);
      }
      
      // Prepare data for signing
      const dataToSign = typeof data === 'string' ? data : JSON.stringify(data);
      
      // Sign data using platform-specific wallet signing
      let signature: string;
      
      if (walletSigning) {
        // Use platform-specific wallet signing
        signature = await walletSigning.signMessage(walletAddress, dataToSign);
      } else {
        // Fallback to viem (only works if window.ethereum is available)
        if (typeof window !== 'undefined' && window.ethereum) {
          const walletClient = createWalletClient({
            account: walletAddress as Address,
            // @ts-ignore - window.ethereum is not typed
            transport: custom(window.ethereum),
          });
          signature = await walletClient.signMessage({ message: dataToSign });
        } else {
          throw new Error('No wallet signing implementation available');
        }
      }

      // Return signed data
      return {
        data,
        signature,
        signer: did,
        signatureType,
        timestamp: Date.now()
      };
    } catch (error) {
      console.error('Error signing data:', error);
      return null;
    }
  }
  
  /**
   * Verify signed data
   * 
   * @param signedData Signed data
   * @returns Whether the signature is valid
   */
  static async verifySignedData(signedData: SignedData): Promise<boolean> {
    try {
      const { data, signature, signer, signatureType } = signedData;
      
      // Get wallet address for DID
      const walletAddress = await CrossPlatformDIDMappingService.getWalletForDID(signer);
      
      if (!walletAddress) {
        return false;
      }
      
      // Prepare data for verification
      const dataToVerify = typeof data === 'string' ? data : JSON.stringify(data);
      
      // Verify signature based on signature type
      switch (signatureType) {
        case SignatureType.ETHEREUM_PERSONAL_SIGN:
          // Verify Ethereum personal signature
          const recoveredAddress = await recoverMessageAddress({
            message: dataToVerify,
            signature: signature as Hex,
          });
          return getAddress(recoveredAddress) === getAddress(walletAddress as Address);
          
        case SignatureType.ETHEREUM_SIGN_TYPED_DATA:
          // Implement EIP-712 typed data verification if needed
          console.warn('EIP-712 typed data verification not implemented yet');
          return false;
          
        case SignatureType.JWS:
          // Implement JWS verification if needed
          console.warn('JWS verification not implemented yet');
          return false;
          
        case SignatureType.ED25519:
          // Implement ED25519 verification if needed
          console.warn('ED25519 verification not implemented yet');
          return false;
          
        default:
          return false;
      }
    } catch (error) {
      console.error('Error verifying signed data:', error);
      return false;
    }
  }
  
  /**
   * Create a JWS (JSON Web Signature) from data
   * 
   * @param did DID string
   * @param payload Payload to sign
   * @returns JWS string
   */
  static async createJWS(did: string, payload: any): Promise<string | null> {
    try {
      // Get DID document
      const didResolution = await CrossPlatformDIDManagementService.resolveDID(did);
      
      if (!didResolution) {
        throw new Error(`Could not resolve DID: ${did}`);
      }
      
      // Get wallet address for DID
      const walletAddress = await CrossPlatformDIDMappingService.getWalletForDID(did);
      
      if (!walletAddress) {
        throw new Error(`No wallet address found for DID: ${did}`);
      }
      
      // Create JWS header
      const header = {
        alg: 'ES256K',
        typ: 'JWT',
        kid: `${did}#keys-1`
      };
      
      // Encode header and payload
      const encodedHeader = Buffer.from(JSON.stringify(header)).toString('base64url');
      const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
      
      // Create signing input
      const signingInput = `${encodedHeader}.${encodedPayload}`;
      
      // Sign data using platform-specific wallet signing
      let signature: string;
      
      if (walletSigning) {
        // Use platform-specific wallet signing
        signature = await walletSigning.signMessage(walletAddress, signingInput);
      } else {
        // Fallback to viem (only works if window.ethereum is available)
        if (typeof window !== 'undefined' && window.ethereum) {
          const walletClient = createWalletClient({
            account: walletAddress as Address,
            // @ts-ignore - window.ethereum is not typed
            transport: custom(window.ethereum),
          });
          signature = await walletClient.signMessage({ message: signingInput });
        } else {
          throw new Error('No wallet signing implementation available');
        }
      }
      
      // Encode signature
      const encodedSignature = Buffer.from(signature.slice(2), 'hex').toString('base64url');
      
      // Return JWS
      return `${encodedHeader}.${encodedPayload}.${encodedSignature}`;
    } catch (error) {
      console.error('Error creating JWS:', error);
      return null;
    }
  }
  
  /**
   * Verify a JWS (JSON Web Signature)
   * 
   * @param jws JWS string
   * @returns Verified payload or null if invalid
   */
  static async verifyJWS(jws: string): Promise<any | null> {
    try {
      // Split JWS into parts
      const [encodedHeader, encodedPayload, encodedSignature] = jws.split('.');
      
      // Decode header and payload
      const header = JSON.parse(Buffer.from(encodedHeader, 'base64url').toString());
      const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString());
      
      // Get DID from header
      const did = header.kid.split('#')[0];
      
      // Get wallet address for DID
      const walletAddress = await CrossPlatformDIDMappingService.getWalletForDID(did);
      
      if (!walletAddress) {
        return null;
      }
      
      // Create signing input
      const signingInput = `${encodedHeader}.${encodedPayload}`;
      
      // Convert base64url signature to hex
      const signature = '0x' + Buffer.from(encodedSignature, 'base64url').toString('hex');
      
      // Verify signature using viem
      const recoveredAddress = await recoverMessageAddress({
        message: signingInput,
        signature: signature as Hex,
      });

      if (getAddress(recoveredAddress) !== getAddress(walletAddress as Address)) {
        return null;
      }
      
      return payload;
    } catch (error) {
      console.error('Error verifying JWS:', error);
      return null;
    }
  }
}

export default CrossPlatformDataSigningServiceViemViem;
