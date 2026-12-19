import { StorageAdapter } from './StorageAdapter';
import { EncryptedStorageAdapter } from './EncryptedStorageAdapter';
import { MigrationManager } from './migrations/MigrationManager';
import { Migration } from './migrations/types';

/**
 * Options for creating a storage instance
 */
export interface CreateStorageOptions {
  /**
   * The underlying storage adapter to use
   */
  adapter: StorageAdapter;
  
  /**
   * Encryption key or password (optional)
   * If provided, an encrypted storage adapter will be used
   */
  encryptionKey?: CryptoKey | string;
  
  /**
   * Salt for key derivation (required if encryptionKey is a password)
   */
  encryptionSalt?: string;
  
  /**
   * Whether to enable encryption (default: true if encryptionKey is provided)
   */
  encryptionEnabled?: boolean;
  
  /**
   * Migrations to apply
   */
  migrations?: Migration[];
  
  /**
   * Current schema version (default: 0)
   */
  version?: number;
  
  /**
   * Whether to enable debug logging
   */
  debug?: boolean;
}

/**
 * Create a storage instance with optional encryption and migrations
 */
export async function createStorage(options: CreateStorageOptions): Promise<{
  storage: StorageAdapter;
  migrate: () => Promise<void>;
  isEncrypted: boolean;
}> {
  const {
    adapter,
    encryptionKey,
    encryptionSalt = 'default-salt',
    encryptionEnabled = encryptionKey !== undefined,
    migrations = [],
    version = 0,
    debug = false
  } = options;

  let storage = adapter;
  let isEncrypted = false;

  // Wrap with encrypted storage if enabled
  if (encryptionEnabled && encryptionKey) {
    if (debug) console.log('Creating encrypted storage adapter');
    const encryptedStorage = new EncryptedStorageAdapter({
      storage: adapter,
      key: encryptionKey,
      salt: encryptionSalt,
    });
    
    // Initialize the encryption key
    if (typeof encryptionKey === 'string') {
      await encryptedStorage.setKey(encryptionKey);
    } else {
      await encryptedStorage.importKey(await exportKey(encryptionKey));
    }
    
    storage = encryptedStorage;
    isEncrypted = true;
  }

  // Set up migrations if provided
  if (migrations.length > 0) {
    const migrationManager = new MigrationManager(storage);
    
    // Add migrations
    migrations.forEach(migration => {
      migrationManager.addMigration(migration);
    });
    
    // Run migrations
    const migrate = async () => {
      try {
        if (debug) console.log('Checking for pending migrations...');
        const needsMigration = await migrationManager.needsMigration(version);
        
        if (needsMigration) {
          if (debug) console.log('Running migrations...');
          const result = await migrationManager.migrate({
            targetVersion: version,
            onProgress: (progress) => {
              if (debug) {
                console.log(
                  `Migrating from v${progress.fromVersion} to v${progress.toVersion}: ` +
                  `${progress.description} (${progress.currentStep}/${progress.totalSteps})`
                );
              }
            },
          });
          
          if (result.success) {
            if (debug) {
              console.log(
                `Migration successful: v${result.fromVersion} -> v${result.toVersion}, ` +
                `${result.migratedItems} items migrated`
              );
            }
          } else {
            console.error('Migration failed:', result.error);
            throw result.error || new Error('Migration failed');
          }
        } else if (debug) {
          console.log('No migrations needed');
        }
      } catch (error) {
        console.error('Error during migration:', error);
        throw error;
      }
    };
    
    return { storage, migrate, isEncrypted };
  }
  
  // No migrations to run
  return {
    storage,
    migrate: async () => { /* no-op */ },
    isEncrypted,
  };
}

// Helper function to export a CryptoKey to a format that can be stored
async function exportKey(key: CryptoKey): Promise<JsonWebKey> {
  return window.crypto.subtle.exportKey('jwk', key);
}
