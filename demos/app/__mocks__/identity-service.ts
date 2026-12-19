/**
 * Mock implementation of IdentityService for development/testing
 * This bypasses the actual service implementation to avoid runtime errors
 */

// Mock user profile type
interface UserProfile {
  did: string;
  name?: string;
  email?: string;
  avatar?: string;
  bio?: string;
  verified?: boolean;
  verifiedAt?: number;
  verificationId?: string;
  createdAt: number;
  updatedAt: number;
}

// Mock profiles storage
const mockProfiles: Map<string, UserProfile> = new Map();

// Add a sample profile
mockProfiles.set('did:demo:test123', {
  did: 'did:demo:test123',
  name: 'Test User',
  email: 'test@example.com',
  verified: false,
  createdAt: Date.now() - 86400000, // 1 day ago
  updatedAt: Date.now() - 86400000
});

export class IdentityService {
  /**
   * Get DID from session
   */
  static async getDIDFromSession(session: any): Promise<string | null> {
    // Mock implementation - return a test DID
    return 'did:demo:test123';
  }
  
  /**
   * Verify DID ownership
   */
  static async verifyDIDOwnership(session: any, targetDid: string): Promise<boolean> {
    // Mock implementation - return true for test DID
    return targetDid === 'did:demo:test123';
  }
  /**
   * Get user profile by DID
   */
  static async getUserProfile(did: string): Promise<UserProfile | null> {
    return mockProfiles.get(did) || null;
  }
  
  /**
   * Update user profile
   */
  static async updateUserProfile(did: string, profile: UserProfile): Promise<UserProfile> {
    mockProfiles.set(did, {
      ...profile,
      updatedAt: Date.now()
    });
    
    return mockProfiles.get(did)!;
  }
  
  /**
   * Create user profile
   */
  static async createUserProfile(profile: UserProfile): Promise<UserProfile> {
    mockProfiles.set(profile.did, {
      ...profile,
      createdAt: Date.now(),
      updatedAt: Date.now()
    });
    
    return mockProfiles.get(profile.did)!;
  }
  
  /**
   * Delete user profile
   */
  static async deleteUserProfile(did: string): Promise<boolean> {
    return mockProfiles.delete(did);
  }
  
  /**
   * Check if DID exists
   */
  static async didExists(did: string): Promise<boolean> {
    return mockProfiles.has(did);
  }
}
