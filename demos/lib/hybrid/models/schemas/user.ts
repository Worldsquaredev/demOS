import { z } from 'zod';
import { 
  CRDTMetadataSchema, 
  NotificationPreferencesSchema, 
  PrivacyPreferencesSchema, 
  SocialLinksSchema,
  UserStatsSchema,
  type CRDTMetadata,
  type NotificationPreferences,
  type PrivacyPreferences,
  type SocialLinks,
  type UserStats
} from './common';

export const UserProfileSchema = z.object({
  id: z.string(), // DID or public key
  username: z.string().min(3).max(50).regex(/^[a-z0-9_-]+$/i),
  displayName: z.string().min(1).max(100).optional(),
  bio: z.string().max(500).optional(),
  avatar: z.string().url().optional(),
  banner: z.string().url().optional(),
  location: z.string().max(100).optional(),
  website: z.string().url().optional(),
  socialLinks: SocialLinksSchema,
  preferences: z.object({
    notifications: NotificationPreferencesSchema,
    privacy: PrivacyPreferencesSchema,
    theme: z.enum(['light', 'dark', 'system']).default('system'),
    language: z.string().default('en')
  }).default({}),
  stats: UserStatsSchema,
  // CRDT metadata
  metadata: CRDTMetadataSchema,
  // Following/blocked users (stored separately in CRDT)
  following: z.record(z.boolean()).default({}),
  blocked: z.record(z.boolean()).default({}),
  // Timestamps
  createdAt: z.number(),
  updatedAt: z.number()
});

export type UserProfile = z.infer<typeof UserProfileSchema>;

// Helper functions for working with user profiles
import { CryptoUtilsViem } from '../../crypto';

export const createUserProfile = (
  id: string,
  username: string,
  data: Partial<Omit<UserProfile, 'id' | 'username' | 'metadata' | 'stats' | 'createdAt' | 'updatedAt'>> = {}
): Omit<UserProfile, 'metadata'> => {
  const now = Date.now();
  return {
    id,
    username,
    displayName: data.displayName || username,
    bio: data.bio,
    avatar: data.avatar,
    banner: data.banner,
    location: data.location,
    website: data.website,
    socialLinks: data.socialLinks || {},
    preferences: {
      notifications: data.preferences?.notifications ?? { push: false, email: false, frequency: 'immediate' },
      privacy: data.preferences?.privacy ?? { showEmail: false, showLocation: false, showActivity: false },
      theme: data.preferences?.theme ?? 'system',
      language: data.preferences?.language ?? 'en'
    },
    stats: {
      proposals: 0,
      votes: 0,
      polls: 0,
      followers: 0,
      following: 0
    },
    following: {},
    blocked: {},
    createdAt: now,
    updatedAt: now
  };
};

// Wallet-based signing helper
export const createSignedUserProfile = async (
  id: string,
  username: string,
  publicKey: string,
  address?: string,
  data: Partial<Omit<UserProfile, 'id' | 'username' | 'metadata' | 'stats' | 'createdAt' | 'updatedAt'>> = {},
  vectorClock: Record<string, number> = {},
  previousCid?: string
) => {
  const now = Date.now();
  const profile = {
    id,
    username,
    displayName: data.displayName || username,
    bio: data.bio,
    avatar: data.avatar,
    banner: data.banner,
    location: data.location,
    website: data.website,
    socialLinks: data.socialLinks || {},
    preferences: {
      notifications: data.preferences?.notifications ?? { push: false, email: false, frequency: 'immediate' },
      privacy: data.preferences?.privacy ?? { showEmail: false, showLocation: false, showActivity: false },
      theme: data.preferences?.theme ?? 'system',
      language: data.preferences?.language ?? 'en'
    },
    stats: {
      proposals: 0,
      votes: 0,
      polls: 0,
      followers: 0,
      following: 0
    },
    following: {},
    blocked: {},
    createdAt: now,
    updatedAt: now
  };
  return await CryptoUtilsViem.createSignedObject(profile, undefined, publicKey, vectorClock, previousCid, address);
};

export const updateUserProfile = (
  existing: UserProfile,
  updates: Partial<Omit<UserProfile, 'id' | 'metadata' | 'createdAt'>>
): Omit<UserProfile, 'metadata'> => {
  return {
    ...existing,
    ...updates,
    updatedAt: Date.now(),
    // Ensure these objects are always defined
    preferences: {
      ...existing.preferences,
      ...updates.preferences,
      notifications: {
        ...existing.preferences.notifications,
        ...updates.preferences?.notifications
      },
      privacy: {
        ...existing.preferences.privacy,
        ...updates.preferences?.privacy
      }
    },
    socialLinks: {
      ...existing.socialLinks,
      ...updates.socialLinks
    },
    stats: {
      ...existing.stats,
      ...updates.stats
    },
    following: {
      ...existing.following,
      ...updates.following
    },
    blocked: {
      ...existing.blocked,
      ...updates.blocked
    }
  };
};

// Validation functions
export const validateUserProfile = (data: unknown): { success: boolean; data?: UserProfile; error?: string } => {
  try {
    const result = UserProfileSchema.safeParse(data);
    if (!result.success) {
      return { 
        success: false, 
        error: result.error.errors.map(e => `${e.path.join('.')}: ${e.message}`).join(', ') 
      };
    }
    
    // Additional validation for username format
    if (!/^[a-z0-9_-]+$/i.test(result.data.username)) {
      return { 
        success: false, 
        error: 'Username can only contain letters, numbers, underscores, and hyphens' 
      };
    }
    
    return { success: true, data: result.data };
  } catch (error) {
    return { 
      success: false, 
      error: error instanceof Error ? error.message : 'Unknown error validating user profile' 
    };
  }
};

// Helper to check if a user can follow another user
export const canFollowUser = (
  followerId: string,
  targetId: string,
  targetProfile: Pick<UserProfile, 'blocked'>,
  currentFollowing: Record<string, boolean>
): { canFollow: boolean; reason?: string } => {
  if (followerId === targetId) {
    return { canFollow: false, reason: 'Cannot follow yourself' };
  }
  
  if (targetProfile.blocked?.[followerId]) {
    return { canFollow: false, reason: 'You have been blocked by this user' };
  }
  
  if (currentFollowing[targetId]) {
    return { canFollow: false, reason: 'Already following this user' };
  }
  
  return { canFollow: true };
};

// Helper to check if a user can block another user
export const canBlockUser = (
  blockerId: string,
  targetId: string,
  currentBlocked: Record<string, boolean>
): { canBlock: boolean; reason?: string } => {
  if (blockerId === targetId) {
    return { canBlock: false, reason: 'Cannot block yourself' };
  }
  
  if (currentBlocked[targetId]) {
    return { canBlock: false, reason: 'User is already blocked' };
  }
  
  return { canBlock: true };
};
