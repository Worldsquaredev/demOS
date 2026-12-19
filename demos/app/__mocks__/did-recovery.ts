/**
 * Mock implementation of DIDRecoveryService for development/testing
 * This bypasses the actual service implementation to avoid runtime errors
 */

// Recovery method enum
export enum RecoveryMethod {
  BACKUP_PHRASE = 'backup_phrase',
  WALLET = 'wallet',
  EMAIL = 'email'
}

export class DIDRecoveryService {
  /**
   * Set up recovery methods for a DID
   */
  static async setupRecovery(
    did: string,
    methods: { type: RecoveryMethod; data: any }[]
  ): Promise<boolean> {
    // Mock implementation - always return success
    console.log(`[MOCK] Setting up recovery for ${did} with methods:`, methods);
    return true;
  }
  
  /**
   * Generate a backup phrase for recovery
   */
  static generateBackupPhrase(): string {
    // Return a mock backup phrase
    return 'test apple banana cherry dog elephant forest green house igloo jungle';
  }
  
  /**
   * Recover DID using wallet verification
   */
  static async recoverWithWallet(did: string, walletAddress: string): Promise<boolean> {
    // Mock implementation - always return success
    console.log(`[MOCK] Recovering ${did} with wallet ${walletAddress}`);
    return true;
  }
  
  /**
   * Recover DID using backup phrase
   */
  static async recoverWithBackupPhrase(did: string, backupPhrase: string): Promise<boolean> {
    // Mock implementation - always return success for the mock phrase
    const mockPhrase = 'test apple banana cherry dog elephant forest green house igloo jungle';
    return backupPhrase === mockPhrase;
  }
}
