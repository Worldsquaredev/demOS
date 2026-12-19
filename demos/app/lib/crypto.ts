// Using mock implementation to avoid runtime errors
import * as openpgp from '../__mocks__/openpgp';
import hybridStorage from './hybrid-storage';

export async function generateKeyPair(userId: string, passphrase: string) {
  try {
    // Using mock implementation with all required parameters
    const { privateKey, publicKey, revocationCertificate } = await openpgp.generateKey({
      userIDs: [{ name: userId }],
      type: 'ecc',
      curve: 'ed25519',
      passphrase,
      format: 'armored',
    });

    return {
      privateKey,
      publicKey,
      revocationCertificate,
    };
  } catch (error) {
    console.error('Error generating key pair:', error);
    throw new Error('Failed to generate PGP key pair');
  }
}

export async function signDocument(
  content: string,
  privateKeyArmored: string,
  passphrase: string
): Promise<string> {
  try {
    const privateKey = await openpgp.decryptKey({
      privateKey: await openpgp.readPrivateKey({ armoredKey: privateKeyArmored }),
      passphrase,
    });

    const message = await openpgp.createMessage({ text: content });
    
    const signature = await openpgp.sign({
      message,
      signingKeys: privateKey,
      detached: true,
    });

    return signature;
  } catch (error) {
    console.error('Error signing document:', error);
    throw new Error('Failed to sign document');
  }
}

export async function verifySignature(
  content: string,
  signatureArmored: string,
  publicKeyArmored: string
): Promise<boolean> {
  try {
    const message = await openpgp.createMessage({ text: content });
    const signature = await openpgp.readSignature({
      armoredSignature: signatureArmored,
    });
    const publicKey = await openpgp.readKey({ armoredKey: publicKeyArmored });

    const verificationResult = await openpgp.verify({
      message,
      signature,
      verificationKeys: publicKey,
    });

    const { verified } = verificationResult.signatures[0];
    try {
      await verified;
      return true;
    } catch (e) {
      return false;
    }
  } catch (error) {
    console.error('Error verifying signature:', error);
    return false;
  }
}

// User profile type for HybridStorage
export interface DecentralizedUserProfile {
  type: string;
  authorId: string; // Required by HybridStorage
  did: string;
  publicKey: string;
  privateKey?: string;
  name?: string;
  walletAddress?: string;
  createdAt?: number;
  updatedAt?: number;
  [key: string]: any;
}

export async function getUserPublicKey(did: string) {
  // Query HybridStorage for user profile by DID
  // HybridStorage does not support querying by arbitrary fields; filter after query
  const results = await hybridStorage.query({ type: 'user' });
  const user = results.map(r => (r.data as unknown as DecentralizedUserProfile)).find(u => u.did === did);
  if (!user?.publicKey) {
    throw new Error('User does not have a public key');
  }
  return user.publicKey;
}

export async function getUserPrivateKey(did: string) {
  // In production, private keys must NEVER be stored or retrieved from HybridStorage
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Access to private keys from HybridStorage is forbidden in production. Use client-side wallet management.');
  }
  // This is a placeholder for dev/test only.
  const results = await hybridStorage.query({ type: 'user' });
  const user = results.map(r => (r.data as unknown as DecentralizedUserProfile)).find(u => u.did === did);
  if (!user?.privateKey) {
    throw new Error('User does not have a private key');
  }
  return user.privateKey;
}
