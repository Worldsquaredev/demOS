// This file provides a compatibility layer for code that was using Prisma
// It redirects all database operations to HybridStorage
// Using mock implementation to avoid TypeScript compilation issues
import hybridStorage, { SignedObject } from './hybrid-storage';
import { resolveHead } from '../../lib/core/records/heads';

// Define ProfileData interface locally to avoid importing from problematic module
interface ProfileData {
  type: 'profile';
  id: string;
  did: string;
  name: string;
  /** The member's bio (top level, as phones write it and the engine checks it). */
  bio?: string;
  metadata?: {
    email?: string;
    image?: string;
    role?: string;
    passwordHash?: string;
    emailVerified?: string;
    deleted?: boolean;
    [key: string]: any;
  };
  createdAt: number;
  updatedAt: number;
}

// Create a Prisma-like interface using HybridStorage
class PrismaCompatClient {
  // User model operations
  user = {
    findUnique: async ({ where }: { where: { id?: string; email?: string } }) => {
      try {
        if (where.id) {
          const profiles = await hybridStorage.query<ProfileData>('profile', { id: where.id });
          const latest = this._latestProfile(profiles);
          return latest ? this._adaptProfileToUser(latest) : null;
        }

        // Email is not in ProfileData, so we need to search in metadata
        if (where.email) {
          const profiles = await hybridStorage.query<ProfileData>('profile', {});
          const matching = profiles.filter(p =>
            p.data.metadata && p.data.metadata.email === where.email
          );
          const latest = this._latestProfile(matching);
          return latest ? this._adaptProfileToUser(latest) : null;
        }

        return null;
      } catch (error) {
        console.error('Error in PrismaCompatClient.user.findUnique:', error);
        return null;
      }
    },
    
    findMany: async (params: any = {}) => {
      try {
        // Convert Prisma query format to HybridStorage query format
        const queryParams = this._convertPrismaQueryParams(params.where || {});
        const profiles = await hybridStorage.query<ProfileData>('profile', queryParams);
        
        // Map the profiles to the expected user format (latest version per id)
        const byId = new Map<string, SignedObject<ProfileData>>();
        for (const p of profiles) {
          const prev = byId.get(p.data.id);
          if (!prev || (p.data.updatedAt ?? 0) >= (prev.data.updatedAt ?? 0)) {
            byId.set(p.data.id, p);
          }
        }
        return Array.from(byId.values()).map(profile => this._adaptProfileToUser(profile));
      } catch (error) {
        console.error('Error in PrismaCompatClient.user.findMany:', error);
        return [];
      }
    },
    
    create: async ({ data }: { data: any }) => {
      try {
        const id: string = data.id || crypto.randomUUID();
        // Account-bound profiles carry authorship so peers can verify
        // them against the account's sigchain.
        const isAccount = id.startsWith('did:demos:');
        // Create a profile with the user data — never email or password
        // material: device accounts have neither.
        const profileData: ProfileData = {
          type: 'profile',
          id,
          ...(isAccount ? { authorId: id } : {}),
          did: data.did || id,
          name: data.name || '',
          ...(typeof data.bio === 'string' ? { bio: data.bio } : {}),
          metadata: {
            image: data.image,
            bio: data.bio,
            role: data.role,
          },
          createdAt: Date.now(),
          updatedAt: Date.now()
        };

        // Store the profile (signed by the unlocked device inside store()).
        const signed = (await hybridStorage.store(
          profileData as unknown as Record<string, unknown>,
          undefined,
          undefined,
          {} // Empty vector clock for new object
        )) as unknown as SignedObject<ProfileData>;

        // Return in the format expected by the application
        return this._adaptProfileToUser(signed);
      } catch (error) {
        console.error('Error in PrismaCompatClient.user.create:', error);
        throw error;
      }
    },
    
    update: async ({ where, data }: { where: { id?: string; email?: string }; data: any }) => {
      try {
        // Find the existing profile (by id or by metadata.email)
        let profiles: SignedObject<ProfileData>[];
        if (where.id) {
          profiles = await hybridStorage.query<ProfileData>('profile', { id: where.id });
        } else if (where.email) {
          const all = await hybridStorage.query<ProfileData>('profile', {});
          profiles = all.filter(p => p.data.metadata?.email === where.email);
        } else {
          throw new Error('user.update requires where.id or where.email');
        }
        const existingProfile = this._latestProfile(profiles);
        if (!existingProfile) {
          throw new Error(`User ${where.id ?? where.email} not found`);
        }

        // Update the profile data
        const updatedData: ProfileData = {
          ...existingProfile.data,
          ...(existingProfile.data.id?.startsWith('did:demos:')
            ? { authorId: existingProfile.data.id }
            : {}),
          name: data.name || existingProfile.data.name,
          ...((data.bio ?? existingProfile.data.bio ?? existingProfile.data.metadata?.bio) !== undefined
            ? { bio: data.bio ?? existingProfile.data.bio ?? existingProfile.data.metadata?.bio }
            : {}),
          // Update metadata if it exists
          metadata: {
            ...existingProfile.data.metadata,
            email: data.email || (existingProfile.data.metadata?.email),
            image: data.image || (existingProfile.data.metadata?.image),
            bio: data.bio ?? (existingProfile.data.metadata?.bio),
            role: data.role || (existingProfile.data.metadata?.role),
          },
          updatedAt: Date.now()
        };
        
        const signed = (await hybridStorage.store(
          updatedData as unknown as Record<string, unknown>,
          undefined,
          undefined,
          {}, // New vector clock
          existingProfile.cid // Link to previous version
        )) as unknown as SignedObject<ProfileData>;

        // Return in the format expected by the application
        return this._adaptProfileToUser(signed);
      } catch (error) {
        console.error('Error in PrismaCompatClient.user.update:', error);
        throw error;
      }
    },
    
    delete: async ({ where }: { where: { id: string } }) => {
      // In a decentralized system, we don't truly delete
      // Instead, we mark as deleted or archive
      try {
        const profiles = await hybridStorage.query<ProfileData>('profile', { id: where.id });
        const existingProfile = this._latestProfile(profiles);
        if (!existingProfile) {
          throw new Error(`User with id ${where.id} not found`);
        }

        const deletedData: ProfileData = {
          ...existingProfile.data,
          metadata: {
            ...existingProfile.data.metadata,
            deleted: true
          },
          updatedAt: Date.now()
        };
        
        // Generate a simple key for demo purposes
        const privateKey = await this._generateSimpleKey();
        const publicKey = existingProfile.publicKey; // Keep the same public key
        
        const signed = (await hybridStorage.store(
          deletedData as unknown as Record<string, unknown>,
          privateKey,
          publicKey,
          {}, // New vector clock
          existingProfile.cid // Link to previous version
        )) as unknown as SignedObject<ProfileData>;

        // Return in the format expected by the application
        return this._adaptProfileToUser(signed);
      } catch (error) {
        console.error('Error in PrismaCompatClient.user.delete:', error);
        throw error;
      }
    }
  };
  
  // Activity model — records user activity entries as SignedObjects
  activity = {
    create: async ({ data }: { data: any }) => {
      const activityData = {
        type: 'activity',
        id: crypto.randomUUID(),
        userId: data.userId,
        activityType: data.type,
        points: data.points,
        metadata: data.metadata
      };
      const signed = await hybridStorage.store(activityData as unknown as Record<string, unknown>);
      return { cid: signed.cid, ...activityData };
    }
  };

  // Token models — deletion targets tokens stored by lib/tokens.ts
  passwordResetToken = this._tokenModel('passwordResetToken');
  verificationToken = this._tokenModel('verificationToken');

  private _tokenModel(type: 'passwordResetToken' | 'verificationToken') {
    return {
      delete: async ({ where }: { where: { id?: string; token?: string } }) => {
        const key = where.token ?? where.id;
        const results = await hybridStorage.query<{ token: string }>(type, { token: key });
        if (results.length === 0) {
          throw new Error(`${type} ${key} not found`);
        }
        for (const obj of results) {
          await hybridStorage.delete(obj.cid);
        }
        return { id: key };
      }
    };
  }

  // Helper methods
  /** The current version of a profile: the same head every device
   *  resolves (resolveHead: chain tips, then timestamp). Comparing
   *  `updatedAt` broke when a phone's version (ISO text) met a desktop's
   *  (milliseconds): a desktop edit then built on an older version and
   *  dropped the phone's bio (owner, 2026-12-19). */
  private _latestProfile(profiles: SignedObject<ProfileData>[]) {
    return resolveHead(profiles as any).head as SignedObject<ProfileData> | undefined;
  }

  private _adaptProfileToUser(profile: SignedObject<ProfileData>) {
    // Convert from HybridStorage profile format to the format expected by the application
    return {
      id: profile.data.id,
      name: profile.data.name,
      email: profile.data.metadata?.email,
      image: profile.data.metadata?.image,
      bio: profile.data.bio ?? profile.data.metadata?.bio,
      role: profile.data.metadata?.role,
      password: profile.data.metadata?.passwordHash,
      emailVerified: profile.data.metadata?.emailVerified
        ? new Date(profile.data.metadata.emailVerified)
        : null,
      did: profile.data.did,
      createdAt: new Date(profile.data.createdAt),
      updatedAt: new Date(profile.data.updatedAt)
    };
  }
  
  private _convertPrismaQueryParams(prismaParams: any) {
    // Convert Prisma query parameters to HybridStorage query parameters
    const hybridParams: Record<string, unknown> = {};
    
    // Map common fields
    if (prismaParams.id) hybridParams.id = prismaParams.id;
    if (prismaParams.name) hybridParams.name = prismaParams.name;
    
    // For demo purposes, we're not implementing complex query conversion
    // In a real implementation, we would handle all the Prisma query operators
    
    return hybridParams;
  }
  
  private async _generateSimpleKey(): Promise<string> {
    // This is a simplified key generation for demo purposes
    // In a real implementation, we would use proper cryptographic key generation
    const array = new Uint8Array(32);
    crypto.getRandomValues(array);
    return Array.from(array).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  
  // Add other models as needed following the same pattern
  // This is a compatibility layer, so we only implement what's actually used
}

// Export a singleton instance to mimic Prisma's behavior
export const prisma = new PrismaCompatClient();

// Also export as default for modules using default import
export default prisma;
