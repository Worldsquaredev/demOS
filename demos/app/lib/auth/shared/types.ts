/**
 * Shared authentication types for cross-platform compatibility
 * These types are used across web, mobile, and desktop platforms
 */

// Authentication status
export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

// User object
export interface AuthUser {
  id: string;        // User ID (DID)
  address: string;   // Wallet address
  name?: string;     // Display name
  did: string;       // Decentralized Identifier
  image?: string;    // Profile image
}

// Authentication state
export interface AuthState {
  status: AuthStatus;
  user: AuthUser | null;
  token: string | null;
  expiry: number | null;
}

// Authentication actions
export interface AuthActions {
  connect: (provider?: string) => Promise<string | null>;
  authenticate: (address: string) => Promise<boolean>;
  disconnect: () => Promise<void>;
  refresh: () => Promise<AuthState>;
}

// Wallet authentication state and actions tuple
export type WalletAuthHook = [AuthState, AuthActions];

// Wallet connection status
export type WalletConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'authenticating' | 'authenticated';

// Wallet connection state
export interface WalletConnectionState {
  status: WalletConnectionStatus;
  address: string | null;
  chainId: number | null;
  isConnected: boolean;
  isAuthenticated: boolean;
}

// Wallet connection actions
export interface WalletConnectionActions {
  connect: (provider?: string) => Promise<string | null>;
  disconnect: () => Promise<void>;
  authenticate: (address: string) => Promise<boolean>;
}

// Wallet authentication options
export interface WalletAuthOptions {
  onConnect?: (address: string) => void;
  onAuthenticate?: (address: string) => void;
  onDisconnect?: () => void;
  onError?: (error: Error) => void;
}

// DID Document (simplified)
export interface DIDDocument {
  id: string;                    // DID
  controller: string[];          // List of DIDs that control this DID
  verificationMethod: any[];     // List of verification methods
  authentication: string[];      // List of verification methods for authentication
  assertionMethod: string[];     // List of verification methods for assertions
  keyAgreement: string[];        // List of verification methods for key agreement
  capabilityInvocation: string[]; // List of verification methods for capability invocation
  capabilityDelegation: string[]; // List of verification methods for capability delegation
  service: any[];                // List of services
}

// DID Resolution Result
export interface DIDResolutionResult {
  didDocument: DIDDocument;
  didResolutionMetadata: any;
  didDocumentMetadata: any;
}
