// Core interfaces and types
export * from './types';
export * from './StorageAdapter';

// Storage adapters
export * from './LocalStorageAdapter';
export * from './SessionStorageAdapter';
export * from './indexedDBAdapter';
export * from './EncryptedStorageAdapter';

// Migration system
export * from './migrations/types';
export * from './migrations/MigrationManager';

// Factory function
export * from './createStorage';

// Re-export common adapters for convenience
export { default as LocalStorageAdapter } from './LocalStorageAdapter';
export { default as SessionStorageAdapter } from './SessionStorageAdapter';
export { default as IndexedDBAdapter } from './indexedDBAdapter';
