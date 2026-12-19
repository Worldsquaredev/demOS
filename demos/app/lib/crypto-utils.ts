/**
 * Environment-aware Crypto Utilities
 * 
 * This module selects the appropriate crypto utilities implementation based on the
 * current environment (development, test, production).
 * 
 * It provides encryption, decryption, signing, and verification functions for secure storage.
 */

// Import the real viem-based implementation
import CryptoUtilsViemViem from './hybrid/crypto-utils.viem';

// Determine the current environment
const isTest = process.env.NODE_ENV === 'test' || process.env.VITEST;
const isDev = process.env.NODE_ENV === 'development' || process.env.NEXT_PUBLIC_VERCEL_ENV === 'development';

// Select the appropriate implementation based on environment
let CryptoUtils;

if (isTest) {
  // Use mock implementation for tests
  const { CryptoUtilsViem: MockCryptoUtils } = require('../__mocks__/crypto-utils');
  CryptoUtils = MockCryptoUtils;
  console.log('[CryptoUtils] Using mock implementation for tests');
} else {
  // Use real viem-based implementation for development and production
  CryptoUtils = CryptoUtilsViemViem;
  console.log('[CryptoUtils] Using viem-based implementation');
}

/**
 * Encrypt data using AES-GCM
 * 
 * @param data Data to encrypt
 * @param passphrase Passphrase to derive encryption key
 * @returns Encrypted data as base64 string
 */
export async function encrypt(data: string, passphrase: string): Promise<string> {
  // Node 20+ and browsers expose the same Web Crypto implementation.
  if (!globalThis.crypto?.subtle) {
    throw new Error('Web Crypto API is not available');
  }

  // Convert passphrase to key using PBKDF2
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const passphraseKey = await deriveKey(passphrase, salt);
  
  // Generate initialization vector
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  
  // Encrypt the data
  const dataBuffer = new TextEncoder().encode(data);
  const encryptedBuffer = await globalThis.crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv
    },
    passphraseKey,
    dataBuffer
  );
  
  // Combine salt, iv, and encrypted data
  const result = new Uint8Array(salt.length + iv.length + encryptedBuffer.byteLength);
  result.set(salt, 0);
  result.set(iv, salt.length);
  result.set(new Uint8Array(encryptedBuffer), salt.length + iv.length);
  
  // Convert to base64
  // Avoid spreading multi-megabyte documents onto the JS argument stack.
  let binary = '';
  for (let offset = 0; offset < result.length; offset += 8192) {
    binary += String.fromCharCode(...result.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}

/**
 * Decrypt data using AES-GCM
 * 
 * @param encryptedData Encrypted data as base64 string
 * @param passphrase Passphrase to derive decryption key
 * @returns Decrypted data
 */
export async function decrypt(encryptedData: string, passphrase: string): Promise<string> {
  // Node 20+ and browsers expose the same Web Crypto implementation.
  if (!globalThis.crypto?.subtle) {
    throw new Error('Web Crypto API is not available');
  }

  // Convert base64 to array buffer
  const encryptedBuffer = Uint8Array.from(atob(encryptedData), c => c.charCodeAt(0));
  
  // Extract salt, iv, and encrypted data
  const salt = encryptedBuffer.slice(0, 16);
  const iv = encryptedBuffer.slice(16, 28);
  const data = encryptedBuffer.slice(28);
  
  // Derive key from passphrase and salt
  const passphraseKey = await deriveKey(passphrase, salt);
  
  // Decrypt the data
  try {
    const decryptedBuffer = await globalThis.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv
      },
      passphraseKey,
      data
    );
    
    return new TextDecoder().decode(decryptedBuffer);
  } catch (error) {
    throw new Error('Decryption failed. Invalid passphrase or corrupted data.');
  }
}

/**
 * Derive an encryption key from a passphrase using PBKDF2
 * 
 * @param passphrase Passphrase to derive key from
 * @param salt Salt for key derivation
 * @returns CryptoKey
 */
async function deriveKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  // Convert passphrase to key material
  const encoder = new TextEncoder();
  const passphraseData = encoder.encode(passphrase);
  
  // Import key material
  const baseKey = await globalThis.crypto.subtle.importKey(
    'raw',
    passphraseData,
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  
  // Derive the actual encryption key
  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: 100000,
      hash: 'SHA-256'
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Server-side fallback encryption (less secure, for development only)
 * 
 * @param data Data to encrypt
 * @param passphrase Passphrase
 * @returns Encrypted data
 */
export function serverEncrypt(data: string, passphrase: string): string {
  console.warn('Using insecure server-side encryption - FOR DEVELOPMENT ONLY');
  
  // Simple XOR encryption (NOT SECURE - for development only)
  const result = [];
  for (let i = 0; i < data.length; i++) {
    const charCode = data.charCodeAt(i) ^ passphrase.charCodeAt(i % passphrase.length);
    result.push(String.fromCharCode(charCode));
  }
  
  return btoa(result.join(''));
}

/**
 * Server-side fallback decryption (less secure, for development only)
 * 
 * @param encryptedData Encrypted data
 * @param passphrase Passphrase
 * @returns Decrypted data
 */
export function serverDecrypt(encryptedData: string, passphrase: string): string {
  console.warn('Using insecure server-side decryption - FOR DEVELOPMENT ONLY');
  
  // Simple XOR decryption (NOT SECURE - for development only)
  const data = atob(encryptedData);
  const result = [];
  
  for (let i = 0; i < data.length; i++) {
    const charCode = data.charCodeAt(i) ^ passphrase.charCodeAt(i % passphrase.length);
    result.push(String.fromCharCode(charCode));
  }
  
  return result.join('');
}
