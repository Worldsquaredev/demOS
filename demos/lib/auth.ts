import { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { hybridStorage } from "./hybrid";
import { SignedObject, ProfileData } from "./hybrid/types";
import { cryptoUtils } from "./hybrid/crypto";

// Custom adapter for NextAuth using HybridStorage
const HybridStorageAdapter = {
  async getUserByEmail(email: string) {
    // Query profiles by email
    const profiles = await hybridStorage.query<ProfileData>('profile', { email });
    return profiles.length > 0 ? profiles[0] : null;
  },
  
  async getUserByAccount({ provider, providerAccountId }: { provider: string, providerAccountId: string }) {
    // Query profiles by provider account ID
    const profiles = await hybridStorage.query<ProfileData>('profile', { 
      [`accounts.${provider}`]: providerAccountId 
    });
    return profiles.length > 0 ? profiles[0] : null;
  },
  
  async createUser(user: any) {
    // Generate keys for the user
    const { privateKey, publicKey } = await cryptoUtils.generateKeyPair();
    
    // Create a profile with the user data
    const profileData: ProfileData = {
      id: crypto.randomUUID(),
      did: publicKey, // Use public key as DID
      name: user.name || '',
      email: user.email,
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    
    // Store the profile
    const cid = await hybridStorage.store(
      profileData,
      privateKey,
      publicKey,
      {}, // Empty vector clock for new object
    );
    
    // Return the user with the CID
    return { ...profileData, cid };
  }
};

export const authOptions: NextAuthOptions = {
  // Using custom adapter implementation with HybridStorage
  // adapter: HybridStorageAdapter, // Uncomment when fully implemented
  session: {
    strategy: "jwt",
  },
  pages: {
    signIn: "/login",
    signOut: "/logout",
    error: "/error",
  },
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          return null;
        }
        
        try {
          // Find user by email
          const profiles = await hybridStorage.query<ProfileData>('profile', { 
            email: credentials.email 
          });
          
          if (profiles.length === 0) {
            return null;
          }
          
          const userProfile = profiles[0];
          
          // In a real implementation, verify password hash
          // For now, we'll use a simplified approach for demo purposes
          const isValidPassword = await cryptoUtils.verifySignedObject(userProfile);
          
          if (!isValidPassword) {
            return null;
          }
          
          // Return the user data
          return {
            id: userProfile.data.id,
            name: userProfile.data.name,
            email: userProfile.data.email,
            image: userProfile.data.avatar,
          };
        } catch (error) {
          console.error("Authentication error:", error);
          return null;
        }
      },
    }),
  ],
  callbacks: {
    async session({ session, token }) {
      if (token) {
        session.user.id = token.id;
        session.user.name = token.name;
        session.user.email = token.email;
        session.user.image = token.picture;
      }
      return session;
    },
    async jwt({ token, user }) {
      if (user) {
        // First time JWT callback is called, user object is available
        token.id = user.id;
        token.name = user.name;
        token.email = user.email;
        token.picture = user.image;
      }
      
      // On subsequent calls, try to refresh user data if needed
      try {
        if (token.email) {
          const profiles = await hybridStorage.query<ProfileData>('profile', { 
            email: token.email 
          });
          
          if (profiles.length > 0) {
            const profile = profiles[0].data;
            token.name = profile.name;
            token.picture = profile.avatar;
          }
        }
      } catch (error) {
        console.error("Error refreshing user data:", error);
      }
      
      return token;
    },
  },
  secret: process.env.NEXTAUTH_SECRET,
  debug: process.env.NODE_ENV === "development",
} as NextAuthOptions;
