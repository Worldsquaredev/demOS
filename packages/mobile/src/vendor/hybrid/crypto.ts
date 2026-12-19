import { CID } from 'multiformats/cid';
import { sha256 } from '@noble/hashes/sha256';
import { create as createMultihashDigest } from 'multiformats/hashes/digest';
import * as json from 'multiformats/codecs/json';
import { SignedObject } from './types';
import { signWithWallet } from './walletSign';
import { recoverMessageAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { cryptoCache } from '../core/records/crypto-cache';

const verifySignedObjectCache = cryptoCache<boolean>();

export class CryptoUtilsViem {
  /**
   * Generate a CID (Content Identifier) for the given data
   */
  static async generateCID(data: unknown): Promise<string> {
    const bytes = json.encode(data);
    const hash = createMultihashDigest(0x12, sha256(bytes));
    const cid = CID.create(1, 0x55, hash); // 0x55 is the raw codec
    return cid.toString();
  }

  /**
   * Sign data with the user's private key
   * @param data The data to sign
   * @param privateKey The private key to sign with
   * @returns A promise that resolves to a signature string
   */
  /**
   * Sign data with the user's private key or via MetaMask/WalletConnect
   * @param data The data to sign
   * @param privateKey The private key to sign with (optional if using wallet)
   * @param address The wallet address to use for signing (optional)
   * @returns A promise that resolves to a signature string
   */
  static async signData<T>(
    data: T,
    privateKey?: string,
    address?: string
  ): Promise<string> {
    const dataStr = JSON.stringify(data);
    // Prefer wallet-based signing if no privateKey is provided
    if (!privateKey) {
      // Use MetaMask/WalletConnect
      return await signWithWallet(dataStr, address);
    }
    // Real secp256k1 signature (EIP-191 personal_sign) so peers can
    // recover the signer address and check it against `publicKey`.
    // Previously this was a SHA-256 digest — a checksum, not a signature.
    const account = privateKeyToAccount(privateKey as `0x${string}`);
    return account.signMessage({ message: dataStr });
  }

  /**
   * Verify a signature
   * @param data The data that was signed
   * @param signature The signature to verify
   * @param publicKey The public key of the signer
   * @returns A promise that resolves to a boolean indicating if the signature is valid
   */
  static async verifySignature<T>(
    data: T,
    signature: string,
    publicKey: string
  ): Promise<boolean> {
    if (typeof signature !== 'string' || signature.length === 0) return false;
    try {
      // Recover the signer address from the EIP-191 signature and compare
      // it with the claimed publicKey (wallet address). Rejects unsigned,
      // tampered, and wrongly-attributed objects — all of which passed the
      // old non-empty-string check.
      const recovered = await recoverMessageAddress({
        message: JSON.stringify(data),
        signature: signature as `0x${string}`,
      });
      return recovered.toLowerCase() === publicKey.toLowerCase();
    } catch {
      return false;
    }
  }

  /**
   * Create a signed object with the provided data
   */
  /**
   * Create a signed object with the provided data, using wallet-based signing if no privateKey is provided
   */
  static async createSignedObject<T>(
    data: T,
    privateKey?: string,
    publicKey?: string,
    vectorClock: Record<string, number> = {},
    previousCid?: string,
    address?: string
  ): Promise<SignedObject<T>> {
    // Ensure publicKey is always provided (wallet address or local pubkey)
    if (!publicKey || typeof publicKey !== 'string' || publicKey.length === 0) {
      throw new Error('publicKey (wallet address or pubkey) must be provided for signing');
    }
    // Create the object to sign (exclude the signature itself)
    const timestamp = Date.now();
    const objectToSign = {
      data,
      publicKey,
      timestamp,
      vectorClock,
      previousCid,
    };

    // Generate a CID for the data
    const cid = await this.generateCID(objectToSign);
    
    // Add the CID to the object to sign
    const objectWithCid = {
      ...objectToSign,
      cid
    };

    // Sign the object (wallet or local)
    const signature = await this.signData(objectWithCid, privateKey, address);

    return {
      ...objectWithCid,
      signature,
      publicKey, // always a string now
    };
  }

  /**
   * Verify a signed object
   */
  static async verifySignedObject<T>(
    signedObject: SignedObject<T>
  ): Promise<boolean> {
    const { signature, publicKey } = signedObject;

    // secp256k1 recovery dominates this check; retryable verdicts call it
    // again every pass. Keyed by a hash of every byte the verdict reads,
    // so a forged same-cid/different-signature object still misses.
    const cacheKey = bytesToHex(sha256(utf8ToBytes(JSON.stringify({
      data: signedObject.data,
      publicKey,
      timestamp: signedObject.timestamp,
      vectorClock: signedObject.vectorClock ?? {},
      previousCid: signedObject.previousCid,
      cid: signedObject.cid,
      signature,
    }))));
    const cached = verifySignedObjectCache.get(cacheKey);
    if (cached !== undefined) return cached;
    const verified = await CryptoUtilsViem.verifySignedObjectInner(signedObject, publicKey, signature);
    verifySignedObjectCache.set(cacheKey, verified);
    return verified;
  }

  private static async verifySignedObjectInner<T>(
    signedObject: SignedObject<T>, publicKey: string, signature: string,
  ): Promise<boolean> {

    // Reconstruct the exact preimage that was signed in
    // createSignedObject: {...objectToSign, cid} — same keys, same order.
    const objectWithCid = {
      data: signedObject.data,
      publicKey,
      timestamp: signedObject.timestamp,
      vectorClock: signedObject.vectorClock ?? {},
      previousCid: signedObject.previousCid,
      cid: signedObject.cid,
    };

    // Verify the signature
    const isSignatureValid = await this.verifySignature(
      objectWithCid,
      signature,
      publicKey
    );

    if (!isSignatureValid) {
      return false;
    }

    // Verify the CID matches the signed envelope — the same preimage
    // createSignedObject/storeData hash: {data, publicKey, timestamp,
    // vectorClock, previousCid}. (Previously this hashed only `data`,
    // which never matched a cid produced by createSignedObject.)
    const expectedCid = await this.generateCID({
      data: signedObject.data,
      publicKey,
      timestamp: signedObject.timestamp,
      vectorClock: signedObject.vectorClock ?? {},
      previousCid: signedObject.previousCid,
    });
    if (signedObject.cid !== expectedCid) {
      console.warn('CID verification failed', {
        expected: expectedCid,
        actual: signedObject.cid,
      });
      return false;
    }

    return true;
  }
}

export const cryptoUtils = new CryptoUtilsViem();
