/**
 * Shared type definitions for SOCRA application
 */

// User related types
export interface User {
  id: string;
  did?: string;
  walletAddress?: string;
  username?: string;
  email?: string;
  profileImage?: string;
  isVerified: boolean;
}

// Authentication related types
export interface AuthState {
  isAuthenticated: boolean;
  user: User | null;
  loading: boolean;
  error: string | null;
}

// P2P related types
export interface PeerInfo {
  id: string;
  multiaddrs: string[];
  connected: boolean;
  lastSeen?: Date;
}

// Data storage related types
export interface StorageAdapter {
  get(key: string): Promise<any>;
  set(key: string, value: any): Promise<void>;
  remove(key: string): Promise<void>;
  clear(): Promise<void>;
}
