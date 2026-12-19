/**
 * Migration function that transforms data from one version to another
 */
export type MigrationFunction = (data: any) => Promise<any>;

/**
 * Migration definition
 */
export interface Migration {
  /**
   * The version this migration upgrades to
   */
  version: number;
  
  /**
   * A description of what the migration does
   */
  description: string;
  
  /**
   * The migration function that transforms the data
   */
  migrate: MigrationFunction;
  
  /**
   * Optional function to rollback the migration
   */
  rollback?: MigrationFunction;
}

/**
 * Migration result
 */
export interface MigrationResult {
  /**
   * Whether the migration was successful
   */
  success: boolean;
  
  /**
   * The previous version before migration
   */
  fromVersion: number;
  
  /**
   * The new version after migration
   */
  toVersion: number;
  
  /**
   * Any error that occurred during migration
   */
  error?: Error;
  
  /**
   * Number of items migrated
   */
  migratedItems?: number;
}

/**
 * Migration options
 */
export interface MigrationOptions {
  /**
   * Current version of the data
   */
  currentVersion: number;
  
  /**
   * Target version to migrate to (defaults to latest)
   */
  targetVersion?: number;
  
  /**
   * Whether to run migrations in a transaction (all or nothing)
   */
  useTransaction?: boolean;
  
  /**
   * Whether to validate data after migration
   */
  validateAfterMigration?: boolean;
  
  /**
   * Callback for migration progress
   */
  onProgress?: (progress: MigrationProgress) => void;
}

/**
 * Migration progress information
 */
export interface MigrationProgress {
  /**
   * Current version being migrated from
   */
  fromVersion: number;
  
  /**
   * Target version being migrated to
   */
  toVersion: number;
  
  /**
   * Current migration step (1-based)
   */
  currentStep: number;
  
  /**
   * Total number of steps
   */
  totalSteps: number;
  
  /**
   * Description of the current migration
   */
  description: string;
  
  /**
   * Number of items processed so far
   */
  itemsProcessed: number;
  
  /**
   * Total number of items to process (if known)
   */
  totalItems?: number;
}
