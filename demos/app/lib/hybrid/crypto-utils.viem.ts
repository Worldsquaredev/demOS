/**
 * Crypto Utilities for HybridStorage (viem implementation)
 * 
 * This module provides cryptographic utilities for signing and verifying data
 * in the HybridStorage system, with integration to the wallet authentication
 * and DID system.
 * 
 * This is the viem-based implementation that replaces the // Migrated from ethers.js to viem: js version.
 */

import {
  recoverMessageAddress,
  type Address,
  type Hex,
  getAddress
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { v4 as uuidv4 } from 'uuid';
import { SignedObject } from './types';

/**
 * Crypto Utilities using viem
 */
export class CryptoUtilsViemViem {
  /**
   * Create a signed object
   * @param data Data to sign
   * @param privateKey Private key for signing
   * @param publicKey Public key of the signer
   * @returns Signed object
   */
  static async createSignedObject<T>(
    data: T,
    privateKey: string,
    publicKey: string
  ): Promise<SignedObject<T>> {
    try {
      // Create the object to sign
      const timestamp = Date.now();
      const dataToSign = JSON.stringify({ data, timestamp });
      
      // Sign the data
      let signature: string;
      
      if (privateKey.startsWith('0x')) {
        // Ethereum wallet signing using viem
        const account = privateKeyToAccount(privateKey as Hex);
        signature = await account.signMessage({ message: dataToSign });
      } else {
        // Fallback to mock signing for testing
        signature = `mock-signature-${uuidv4()}`;
      }
      
      // Create the signed object
      return {
        data,
        timestamp,
        signature,
        publicKey,
        cid: `cid-${timestamp}-${uuidv4()}`
      };
    } catch (error) {
      console.error('Error creating signed object:', error);
      throw new Error(`Failed to create signed object: ${error}`);
    }
  }

  /**
   * Verify a signed object
   * @param signedObject Signed object to verify
   * @returns Whether the signature is valid
   */
  static async verifySignedObject<T>(signedObject: SignedObject<T>): Promise<boolean> {
    try {
      const { data, timestamp, signature, publicKey } = signedObject;
      
      // Skip verification for mock signatures
      if (signature.startsWith('mock-signature-')) {
        return true;
      }
      
      // Reconstruct the data that was signed
      const dataToVerify = JSON.stringify({ data, timestamp });
      
      // Verify the signature
      if (publicKey.startsWith('0x')) {
        // Ethereum signature verification using viem
        try {
          const recoveredAddress = await recoverMessageAddress({
            message: dataToVerify,
            signature: signature as Hex,
          });
          
          // Compare addresses (case-insensitive)
          return getAddress(recoveredAddress) === getAddress(publicKey as Address);
        } catch (error) {
          console.error('Error recovering address:', error);
          return false;
        }
      } else if (publicKey.startsWith('did:')) {
        // DID-based verification
        // In a real implementation, this would resolve the DID document
        // and use the appropriate verification method
        return true; // Placeholder for DID verification
      }
      
      return false;
    } catch (error) {
      console.error('Error verifying signed object:', error);
      return false;
    }
  }

  /**
   * Encrypt data
   * @param data Data to encrypt
   * @param encryptionKey Encryption key
   * @returns Encrypted data
   */
  static async encryptData(data: any, encryptionKey: string): Promise<string> {
    // In a real implementation, this would use a proper encryption algorithm
    // For now, we'll just return a mock encrypted string
    const jsonData = JSON.stringify(data);
    return `encrypted:${encryptionKey.slice(0, 8)}:${jsonData}`;
  }

  /**
   * Decrypt data
   * @param encryptedData Encrypted data
   * @param encryptionKey Encryption key
   * @returns Decrypted data
   */
  static async decryptData(encryptedData: string, encryptionKey: string): Promise<any> {
    // In a real implementation, this would use a proper decryption algorithm
    // For now, we'll just parse the mock encrypted string
    if (encryptedData.startsWith('encrypted:')) {
      const parts = encryptedData.split(':');
      if (parts.length >= 3) {
        const keyPrefix = parts[1];
        const jsonData = parts.slice(2).join(':');
        
        if (encryptionKey.startsWith(keyPrefix)) {
          return JSON.parse(jsonData);
        }
      }
    }
    
    throw new Error('Failed to decrypt data: Invalid encryption key or format');
  }

  /**
   * Generate a random encryption key
   * @returns Random encryption key
   */
  static generateEncryptionKey(): string {
    // In a real implementation, this would generate a proper encryption key
    // For now, we'll just return a random UUID
    return `key-${uuidv4()}`;
  }

  // Placeholder hash/proof APIs were removed. Record integrity uses the
  // canonical CID and signature utilities in demos/lib/hybrid/crypto.ts.
}

export default CryptoUtilsViemViem;
