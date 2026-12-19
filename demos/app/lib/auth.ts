import { NextAuthOptions } from 'next-auth';
import CredentialsProvider from 'next-auth/providers/credentials';
import { prisma } from './prisma';
import * as keystore from './device/keystore';

export const authOptions: NextAuthOptions = {
  providers: [
    // Device PIN unlock — the account's device key lives on this machine;
    // signing in means unlocking it for this process.
    CredentialsProvider({
      id: 'device',
      name: 'Device PIN',
      credentials: {
        pin: { label: 'PIN', type: 'password' },
      },
      async authorize(credentials) {
        if (!credentials?.pin) return null;
        try {
          const { accountId, displayName } = await keystore.unlock(credentials.pin);
          return { id: accountId, name: displayName || null };
        } catch (error) {
          if (error instanceof keystore.UnlockStateSaveError) {
            console.error('[device unlock state]', error.cause);
            throw new Error(error.message);
          }
          // Wrong PIN or lockout — the unlock page distinguishes them via
          // /api/device/status.
          return null;
        }
      },
    }),
  ],
  session: {
    strategy: 'jwt',
  },
  callbacks: {
    async session({ session, token }) {
      const unlocked = keystore.getUnlocked();
      // The session is only valid while this process holds the device key
      // that belongs to the token's account.
      if (!token?.id || !unlocked || unlocked.accountId !== token.id) {
        (session as { user?: unknown }).user = undefined;
        return session;
      }
      (session.user as any).id = token.id;
      session.user.name = token.name ?? unlocked.displayName;
      // Device accounts are self-signed: the user controls their own
      // profile record, so a `role` field there must never grant
      // privileges. Admin-only endpoints are unreachable by design.
      (session.user as any).role = null;
      (session.user as any).isAdmin = false;
      return session;
    },
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.name = user.name ?? token.name;
        token.role = (user as any).role ?? token.role;
      }
      // Refresh the name from the profile record — but never a role
      // (self-authored profile data can't grant privileges).
      const profile = token.id
        ? await prisma.user
            .findUnique({ where: { id: token.id as string } })
            .catch(() => null)
        : null;
      if (profile) {
        token.name = profile.name ?? token.name;
      }
      return token;
    },
  },
  events: {
    // Signing out locks the device key.
    async signOut() {
      keystore.lock();
    },
  },
  pages: {
    signIn: '/login',
    error: '/login',
  },
  debug: process.env.NODE_ENV === 'development',
  secret: process.env.NEXTAUTH_SECRET,
};
