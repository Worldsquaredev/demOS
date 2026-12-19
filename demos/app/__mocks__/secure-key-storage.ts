/**
 * Mock implementation of secureKeyStorage for development/testing
 * This bypasses the actual implementation to avoid runtime errors
 */

// Mock storage
const mockKeyStorage: Map<string, string> = new Map();

export const secureKeyStorage = {
  /**
   * Store a key securely
   */
  storeKey: async (keyId: string, keyData: string): Promise<boolean> => {
    mockKeyStorage.set(keyId, keyData);
    return true;
  },
  
  /**
   * Retrieve a key
   */
  getKey: async (keyId: string): Promise<string | null> => {
    return mockKeyStorage.get(keyId) || null;
  },
  
  /**
   * Check if a key exists
   */
  hasKey: async (keyId: string): Promise<boolean> => {
    return mockKeyStorage.has(keyId);
  },
  
  /**
   * Delete a key
   */
  deleteKey: async (keyId: string): Promise<boolean> => {
    return mockKeyStorage.delete(keyId);
  },
  
  /**
   * List all stored key IDs
   */
  listKeys: async (): Promise<string[]> => {
    return Array.from(mockKeyStorage.keys());
  }
};
