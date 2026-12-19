/**
 * Shared constants for SOCRA application
 */

// Application metadata
export const APP_NAME = 'SOCRA';
export const APP_VERSION = '0.1.0';
export const APP_DESCRIPTION = 'A decentralized governance platform';
export const APP_URL = 'https://socra.xyz';

// P2P configuration
export const P2P_PROTOCOL_VERSION = '1.0.0';
export const P2P_DEFAULT_BOOTSTRAP_PEERS = [
  // Add default bootstrap peers here
];

// Storage keys
export const STORAGE_KEYS = {
  AUTH_TOKEN: 'socra:auth:token',
  USER_PROFILE: 'socra:user:profile',
  SETTINGS: 'socra:settings',
  PEERS: 'socra:peers',
};

// Environment detection
export const IS_BROWSER = typeof window !== 'undefined';
export const IS_SERVER = !IS_BROWSER;
export const IS_DEVELOPMENT = process.env.NODE_ENV === 'development';
export const IS_PRODUCTION = process.env.NODE_ENV === 'production';
