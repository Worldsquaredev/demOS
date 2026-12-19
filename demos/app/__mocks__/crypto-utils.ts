/**
 * Mock implementation of CryptoUtilsViem for development/testing
 * This bypasses the actual crypto implementation to avoid runtime errors
 */

import { SignedObject } from '../../lib/hybrid/types';

export class CryptoUtilsViem {
  /**
   * Generate a mock CID (Content Identifier) for the given data
   */
  static async generateCID(data: unknown): Promise<string> {
    // Generate a deterministic mock CID based on the JSON string of the data
    const str = JSON.stringify(data);
    const hash = str.split('').reduce((a, b) => {
      a = ((a << 5) - a) + b.charCodeAt(0);
      return a & a;
    }, 0);
    return `mock-cid-${Math.abs(hash).toString(16)}`;
  }

  /**
   * Mock sign data function
   */
  static async signData<T>(
    data: T,
    privateKey?: string,
    address?: string
  ): Promise<string> {
    // Return a mock signature
    return `mock-signature-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
  }

  /**
   * Mock verify signature function - always returns true
   */
  static async verifySignature<T>(
    data: T,
    signature: string,
    publicKey: string
  ): Promise<boolean> {
    // Always verify as true for testing
    return true;
  }

  /**
   * Create a mock signed object
   */
  static async createSignedObject<T>(
    data: T,
    privateKey?: string,
    publicKey?: string,
    vectorClock: Record<string, number> = {},
    previousCid?: string,
    address?: string
  ): Promise<SignedObject<T>> {
    // Use a default publicKey if none provided
    const actualPublicKey = publicKey || 'mock-public-key';
    
    // Create the object with timestamp
    const timestamp = Date.now();
    const objectToSign = {
      data,
      publicKey: actualPublicKey,
      timestamp,
      vectorClock,
      previousCid,
    };

    // Generate a mock CID
    const cid = await this.generateCID(objectToSign);
    
    // Create the object with CID
    const objectWithCid = {
      ...objectToSign,
      cid
    };

    // Generate a mock signature
    const signature = await this.signData(objectWithCid, privateKey, address);

    // Return the signed object
    return {
      ...objectWithCid,
      signature,
      publicKey: actualPublicKey,
    };
  }

  /**
   * Mock verify signed object function - always returns true
   */
  static async verifySignedObject<T>(
    signedObject: SignedObject<T>
  ): Promise<boolean> {
    // Always verify as true for testing
    return true;
  }
}

export const cryptoUtils = new CryptoUtilsViem();
