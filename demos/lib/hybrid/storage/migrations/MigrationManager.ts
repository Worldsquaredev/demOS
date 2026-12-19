import { StorageAdapter } from '../StorageAdapter';
import { Migration, MigrationFunction, MigrationOptions, MigrationProgress, MigrationResult } from './types';

export class MigrationManager {
  private migrations: Migration[] = [];
  private storage: StorageAdapter;
  private readonly VERSION_KEY = '__storage_version__';
  private isMigrating = false;

  constructor(storage: StorageAdapter) {
    this.storage = storage;
  }

  /**
   * Add a migration to the manager
   */
  addMigration(migration: Migration): void {
    if (this.migrations.some(m => m.version === migration.version)) {
      throw new Error(`Migration for version ${migration.version} already exists`);
    }
    
    this.migrations.push(migration);
    
    // Keep migrations sorted by version
    this.migrations.sort((a, b) => a.version - b.version);
  }

  /**
   * Get the current storage version
   */
  async getCurrentVersion(): Promise<number> {
    const version = await this.storage.getItem<number>(this.VERSION_KEY);
    return version ?? 0;
  }

  /**
   * Set the current storage version
   */
  private async setCurrentVersion(version: number): Promise<void> {
    await this.storage.setItem(this.VERSION_KEY, version);
  }

  /**
   * Get all migrations that need to be applied
   */
  private getPendingMigrations(currentVersion: number, targetVersion?: number): Migration[] {
    const target = targetVersion ?? this.getLatestVersion();
    
    if (currentVersion > target) {
      throw new Error(`Current version (${currentVersion}) is greater than target version (${target})`);
    }
    
    return this.migrations
      .filter(m => m.version > currentVersion && m.version <= target);
  }

  /**
   * Get the latest version number from available migrations
   */
  private getLatestVersion(): number {
    if (this.migrations.length === 0) return 0;
    return Math.max(...this.migrations.map(m => m.version));
  }

  /**
   * Check if any migrations need to be applied
   */
  async needsMigration(targetVersion?: number): Promise<boolean> {
    const currentVersion = await this.getCurrentVersion();
    const pending = this.getPendingMigrations(currentVersion, targetVersion);
    return pending.length > 0;
  }

  /**
   * Run all pending migrations
   */
  async migrate(options?: Partial<MigrationOptions>): Promise<MigrationResult> {
    if (this.isMigrating) {
      throw new Error('Migration already in progress');
    }

    this.isMigrating = true;
    
    try {
      const currentVersion = await this.getCurrentVersion();
      const targetVersion = options?.targetVersion ?? this.getLatestVersion();
      const pendingMigrations = this.getPendingMigrations(currentVersion, targetVersion);
      
      if (pendingMigrations.length === 0) {
        return {
          success: true,
          fromVersion: currentVersion,
          toVersion: targetVersion,
          migratedItems: 0
        };
      }

      const result: MigrationResult = {
        success: true,
        fromVersion: currentVersion,
        toVersion: targetVersion,
        migratedItems: 0
      };

      // Execute each migration in sequence
      for (let i = 0; i < pendingMigrations.length; i++) {
        const migration = pendingMigrations[i];
        const migrationResult = await this.executeMigration(migration, options);
        
        if (!migrationResult.success) {
          result.success = false;
          result.error = migrationResult.error;
          result.toVersion = migrationResult.fromVersion; // Rollback to previous version
          
          // Attempt to rollback if possible
          if (migration.rollback) {
            try {
              await this.rollbackMigration(migration, options);
            } catch (rollbackError) {
              console.error('Rollback failed:', rollbackError);
              result.error = new Error(
                `Migration failed and rollback also failed: ${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}`
              );
            }
          }
          
          break;
        }
        
        // Update the current version after each successful migration
        await this.setCurrentVersion(migration.version);
        result.migratedItems = (result.migratedItems || 0) + (migrationResult.migratedItems || 0);
      }

      return result;
    } finally {
      this.isMigrating = false;
    }
  }

  /**
   * Execute a single migration
   */
  private async executeMigration(
    migration: Migration,
    options?: Partial<MigrationOptions>
  ): Promise<MigrationResult> {
    const currentVersion = await this.getCurrentVersion();
    const result: MigrationResult = {
      success: false,
      fromVersion: currentVersion,
      toVersion: migration.version,
      migratedItems: 0
    };

    try {
      // Notify progress
      this.notifyProgress({
        fromVersion: currentVersion,
        toVersion: migration.version,
        currentStep: 1,
        totalSteps: 1,
        description: migration.description,
        itemsProcessed: 0
      }, options);

      // Execute the migration
      await migration.migrate(this.storage);
      
      result.success = true;
      return result;
    } catch (error) {
      console.error(`Migration to version ${migration.version} failed:`, error);
      result.error = error instanceof Error ? error : new Error(String(error));
      return result;
    }
  }

  /**
   * Rollback a migration
   */
  private async rollbackMigration(
    migration: Migration,
    options?: Partial<MigrationOptions>
  ): Promise<void> {
    if (!migration.rollback) {
      throw new Error(`No rollback function available for version ${migration.version}`);
    }

    try {
      await migration.rollback(this.storage);
    } catch (error) {
      console.error(`Rollback for version ${migration.version} failed:`, error);
      throw error;
    }
  }

  /**
   * Notify progress if a callback is provided
   */
  private notifyProgress(
    progress: Omit<MigrationProgress, 'totalItems'>,
    options?: Partial<MigrationOptions>
  ): void {
    if (options?.onProgress) {
      options.onProgress(progress as MigrationProgress);
    }
  }

  /**
   * Create a data transformer function that can be used to migrate data
   */
  static createTransformer<T, R>(
    transform: (data: T) => R | Promise<R>
  ): MigrationFunction {
    return async (storage: StorageAdapter) => {
      const keys = await storage.getAllKeys();
      let migrated = 0;
      
      for (const key of keys) {
        try {
          const data = await storage.getItem<T>(key);
          if (data === null || data === undefined) continue;
          
          const transformed = await transform(data);
          await storage.setItem(key, transformed);
          migrated++;
        } catch (error) {
          console.error(`Error migrating data with key ${key}:`, error);
          throw error;
        }
      }
      
      return { migrated };
    };
  }
}
