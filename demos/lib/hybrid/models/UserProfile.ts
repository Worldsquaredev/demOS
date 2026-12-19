import { z } from 'zod';
import { CRDTMetadata, Author, Signed, CRDTRecord, ConflictResolution } from './types';
import { LWWRegister } from './crdt/LWWRegister';
import { LWWMap } from './crdt/LWWMap';
import { CRDT } from './crdt/CRDT';

// Zod schema for validation
export const UserProfileSchema = z.object({
  id: z.string(), // DID or public key
  username: z.string().min(3).max(50).regex(/^[a-z0-9_-]+$/i),
  displayName: z.string().min(1).max(100).optional(),
  bio: z.string().max(500).optional(),
  avatar: z.string().url().optional(),
  banner: z.string().url().optional(),
  location: z.string().max(100).optional(),
  website: z.string().url().optional(),
  socialLinks: z.record(z.string().url()).default({}),
  preferences: z.object({
    notifications: z.object({
      email: z.boolean().default(true),
      push: z.boolean().default(true),
      frequency: z.enum(['immediate', 'hourly', 'daily', 'weekly']).default('immediate')
    }).default({}),
    privacy: z.object({
      showEmail: z.boolean().default(false),
      showLocation: z.boolean().default(false),
      showActivity: z.boolean().default(true)
    }).default({}),
    theme: z.enum(['light', 'dark', 'system']).default('system'),
    language: z.string().default('en')
  }).default({}),
  stats: z.object({
    proposals: z.number().int().min(0).default(0),
    votes: z.number().int().min(0).default(0),
    polls: z.number().int().min(0).default(0),
    followers: z.number().int().min(0).default(0),
    following: z.number().int().min(0).default(0)
  }).default({}),
  // CRDT metadata
  metadata: z.object({
    cid: z.string(),
    author: z.string(),
    timestamp: z.number(),
    parents: z.array(z.string()),
    type: z.literal('user'),
    version: z.number()
  })
});

export type UserProfile = z.infer<typeof UserProfileSchema>;

export class UserProfileCRDT extends CRDT<UserProfile> {
  private register: LWWRegister<UserProfile>;
  private following: LWWMap<string, boolean>; // userId -> isFollowing
  private blocked: LWWMap<string, boolean>; // userId -> isBlocked
  private preferences: LWWMap<string, any>; // preferenceKey -> value

  constructor(initialState?: UserProfile) {
    super('user');
    this.register = new LWWRegister<UserProfile>();
    this.following = new LWWMap<string, boolean>();
    this.blocked = new LWWMap<string, boolean>();
    this.preferences = new LWWMap<string, any>();
    
    if (initialState) {
      this.register.set(initialState, initialState.metadata);
      
      // Initialize following/blocked from state if provided
      if ('following' in initialState) {
        Object.keys(initialState.following || {}).forEach(userId => {
          this.following.set(userId, true, initialState.metadata);
        });
      }
      
      if ('blocked' in initialState) {
        Object.keys(initialState.blocked || {}).forEach(userId => {
          this.blocked.set(userId, true, initialState.metadata);
        });
      }
      
      // Initialize preferences
      if (initialState.preferences) {
        this.updatePreferences(initialState.preferences, initialState.metadata);
      }
    }
  }

  get value(): UserProfile | null {
    const profile = this.register.value;
    if (!profile) return null;

    // Build the current state by combining register with CRDT maps
    return {
      ...profile,
      following: Object.fromEntries(
        Array.from(this.following.entries())
          .filter(([_, isFollowing]) => isFollowing)
          .map(([userId]) => [userId, true])
      ),
      blocked: Object.fromEntries(
        Array.from(this.blocked.entries())
          .filter(([_, isBlocked]) => isBlocked)
          .map(([userId]) => [userId, true])
      ),
      preferences: {
        ...profile.preferences,
        ...Object.fromEntries(this.preferences.entries())
      }
    };
  }

  update(update: Partial<Omit<UserProfile, 'following' | 'blocked' | 'preferences'>>, metadata: Omit<CRDTMetadata, 'type'>): UserProfile {
    const current = this.register.value;
    if (!current) throw new Error('No profile to update');

    const updatedProfile: UserProfile = {
      ...current,
      ...update,
      metadata: {
        ...current.metadata,
        ...metadata,
        timestamp: Date.now(),
        parents: [current.metadata.cid],
        type: 'user' as const,
        version: current.metadata.version + 1
      }
    };

    this.register.set(updatedProfile, updatedProfile.metadata);
    return updatedProfile;
  }

  updatePreferences(preferences: Partial<UserProfile['preferences']>, metadata: Omit<CRDTMetadata, 'type'>): void {
    // Flatten nested preferences for CRDT
    const flattenPreferences = (prefs: any, prefix = ''): [string, any][] => {
      return Object.entries(prefs).flatMap(([key, value]) => {
        const fullKey = prefix ? `${prefix}.${key}` : key;
        if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
          return flattenPreferences(value as any, fullKey);
        }
        return [[fullKey, value]];
      });
    };

    flattenPreferences(preferences).forEach(([key, value]) => {
      this.preferences.set(key, value, metadata);
    });
  }

  follow(userId: string, metadata: Omit<CRDTMetadata, 'type'>): void {
    if (this.blocked.get(userId)) {
      throw new Error('Cannot follow a blocked user');
    }
    this.following.set(userId, true, metadata);
  }

  unfollow(userId: string, metadata: Omit<CRDTMetadata, 'type'>): void {
    this.following.delete(userId, metadata);
  }

  block(userId: string, metadata: Omit<CRDTMetadata, 'type'>): void {
    // Unfollow if following
    if (this.following.get(userId)) {
      this.following.delete(userId, metadata);
    }
    this.blocked.set(userId, true, metadata);
  }

  unblock(userId: string, metadata: Omit<CRDTMetadata, 'type'>): void {
    this.blocked.delete(userId, metadata);
  }

  isFollowing(userId: string): boolean {
    return this.following.get(userId) || false;
  }

  isBlocked(userId: string): boolean {
    return this.blocked.get(userId) || false;
  }

  getPreference<T = any>(key: string): T | undefined {
    return this.preferences.get(key);
  }

  merge(other: UserProfileCRDT): ConflictResolution<UserProfile> | null {
    // Merge registers
    this.register.merge(other.register);
    
    // Merge CRDT maps
    this.following.merge(other.following);
    this.blocked.merge(other.blocked);
    this.preferences.merge(other.preferences);
    
    return null;
  }

  toJSON() {
    const profile = this.value;
    if (!profile) return null;
    
    // Reconstruct nested preferences
    const preferences: Record<string, any> = {};
    this.preferences.entries().forEach(([key, value]) => {
      const keys = key.split('.');
      let current = preferences;
      
      for (let i = 0; i < keys.length - 1; i++) {
        const k = keys[i];
        if (!(k in current)) {
          current[k] = {};
        }
        current = current[k];
      }
      
      current[keys[keys.length - 1]] = value;
    });
    
    return {
      ...profile,
      following: Object.fromEntries(
        Array.from(this.following.entries())
          .filter(([_, isFollowing]) => isFollowing)
      ),
      blocked: Object.fromEntries(
        Array.from(this.blocked.entries())
          .filter(([_, isBlocked]) => isBlocked)
      ),
      preferences: {
        ...profile.preferences,
        ...preferences
      }
    };
  }

  static fromJSON(json: any): UserProfileCRDT {
    const profile = UserProfileSchema.parse(json);
    const crdt = new UserProfileCRDT(profile);
    
    // Reconstruct following/blocked
    if (json.following) {
      Object.keys(json.following).forEach(userId => {
        crdt.following.set(userId, true, profile.metadata);
      });
    }
    
    if (json.blocked) {
      Object.keys(json.blocked).forEach(userId => {
        crdt.blocked.set(userId, true, profile.metadata);
      });
    }
    
    // Reconstruct preferences
    if (json.preferences) {
      crdt.updatePreferences(json.preferences, profile.metadata);
    }
    
    return crdt;
  }
}
