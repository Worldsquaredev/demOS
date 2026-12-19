/**
 * Hybrid Storage Module Index
 * 
 * This file exports the main components of the hybrid storage system
 * for use throughout the application.
 */

export * from './types';
export * from './crypto-utils';
export { default as HybridStorage } from './hybrid-storage';

// Create a singleton instance for convenience
import HybridStorage from './hybrid-storage';
import LocalStorageAdapter from './adapters/local-storage-adapter';

// Export a singleton instance with default adapter
export const hybridStorage = new HybridStorage([new LocalStorageAdapter()]);
