import * as openpgp from 'openpgp';
import { createHash } from 'crypto';

interface SignatureResult {
  signature: string;
  publicKey: string;
  fingerprint: string;
  keyId: string;
  timestamp: string;
};

export async function signDocument(
  content: string,
  privateKeyArmored: string,
  passphrase: string
): Promise<SignatureResult> {
  try {
    // Read the private key
    const privateKey = await openpgp.readPrivateKey({
      armoredKey: privateKeyArmored
    });
    
    // Decrypt the private key if needed
    const decryptedKey = privateKey.isDecrypted() 
      ? privateKey 
      : await openpgp.decryptKey({
          privateKey,
          passphrase,
        });

    // Get the public key
    const publicKey = decryptedKey.toPublic().armor();
    const fingerprint = decryptedKey.getFingerprint().toUpperCase();
    const keyId = decryptedKey.getKeyID().toHex().toUpperCase();

    // Sign the message
    const message = await openpgp.createMessage({ text: content });
    const signature = await openpgp.sign({
      message,
      signingKeys: decryptedKey,
      format: 'armored',
    });

    return {
      signature: signature.toString(),
      publicKey,
      fingerprint,
      keyId,
      timestamp: new Date().toISOString(),
    };
  } catch (error) {
    console.error('Error signing document:', error);
    throw new Error('Failed to sign document');
  }
}

export interface VerifySignatureResult {
  verified: boolean;
  keyId: string;
  createdAt: Date | null;
  userIds: string[];
  error?: string;
}

export async function verifySignature(
  content: string,
  signature: string,
  publicKeyArmored: string
): Promise<VerifySignatureResult> {
  try {
    // Read the public key
    const publicKey = await openpgp.readKey({ armoredKey: publicKeyArmored });
    
    // Create message and signature objects
    const message = await openpgp.createMessage({ text: content });
    const signatureObj = await openpgp.readSignature({
      armoredSignature: signature,
    });

    // Verify the signature
    const verificationResult = await openpgp.verify({
      message,
      signature: signatureObj,
      verificationKeys: publicKey,
    });

    const signaturePacket = verificationResult.signatures[0];
    const verified = await signaturePacket.verified;

    // Get creation time safely
    let createdAt: Date | null = null;
    try {
      const creationTime = publicKey.getCreationTime();
      if (creationTime instanceof Promise) {
        const time = await creationTime;
        createdAt = time ? new Date(time) : null;
      } else if (creationTime) {
        createdAt = new Date(creationTime);
      }
    } catch (e) {
      console.warn('Error getting key creation time:', e);
    }

    return {
      verified: !!verified,
      keyId: publicKey.getKeyID().toHex().toUpperCase(),
      createdAt,
      userIds: publicKey.getUserIDs(),
    };
  } catch (error) {
    console.error('Error verifying signature:', error);
    return {
      verified: false,
      keyId: '',
      createdAt: null,
      userIds: [],
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

export function generateDocumentHash(content: string): string {
  const hash = createHash('sha256');
  hash.update(content);
  return hash.digest('hex');
}
