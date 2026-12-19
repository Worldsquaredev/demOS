/**
 * DID Verification shared types and helpers
 * Pure module — safe to import from client code (no storage dependencies).
 * The server-side service in did-verification.ts re-exports these.
 */

/**
 * Verification method types
 */
export enum VerificationMethod {
  WALLET_SIGNATURE = 'wallet_signature',
  CHALLENGE_RESPONSE = 'challenge_response',
  CREDENTIAL = 'credential'
}

/**
 * Verification status
 */
export enum VerificationStatus {
  PENDING = 'pending',
  VERIFIED = 'verified',
  REJECTED = 'rejected',
  EXPIRED = 'expired'
}

/**
 * Verification request interface
 */
export interface VerificationRequest {
  type: 'verification-request';
  authorId: string; // DID of the verifier
  targetDid: string; // DID to verify
  method: VerificationMethod;
  challenge?: string; // Challenge for challenge-response verification
  credential?: any; // Credential for credential verification
  status: VerificationStatus;
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
}

/**
 * Verification response interface
 */
export interface VerificationResponse {
  type: 'verification-response';
  authorId: string; // DID of the responder
  requestId: string; // ID of the verification request
  response: any; // Response data (e.g., signature)
  createdAt: number;
}

/**
 * Verification credential interface
 */
export interface VerificationCredential {
  type: 'verification-credential';
  authorId: string; // DID of the issuer
  subjectDid: string; // DID of the subject
  claims: {
    [key: string]: any; // Claims about the subject
  };
  issuedAt: number;
  expiresAt: number;
  signature: string; // Signature of the issuer
}

/**
 * Generate a random challenge for challenge-response verification
 *
 * @returns Random challenge string
 */
export function generateVerificationChallenge(): string {
  const randomBytes = new Uint8Array(32);
  if (typeof window !== 'undefined' && window.crypto) {
    window.crypto.getRandomValues(randomBytes);
  } else {
    for (let i = 0; i < randomBytes.length; i++) {
      randomBytes[i] = Math.floor(Math.random() * 256);
    }
  }

  return Array.from(randomBytes)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}
