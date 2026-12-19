import { NextAuthOptions } from 'next-auth';

export const authOptions: NextAuthOptions = {
  // TODO: Migrate authentication adapter to decentralized storage (HybridStorage or alternative)
  // adapter: PrismaAdapter(prisma),
  providers: [
    // Wallet-based authentication (Ethereum/MetaMask)
    {
      id: 'ethereum',
      name: 'Ethereum',
      type: 'credentials',
      credentials: {
        address: { label: 'Wallet Address', type: 'text' },
        signature: { label: 'Signature', type: 'text' },
        nonce: { label: 'Nonce', type: 'text' }
      },
      async authorize(credentials) {
        // TODO: Implement decentralized wallet-based authentication logic
        throw new Error('This function requires decentralization. Prisma usage is no longer supported.');
      }
    },
    // Add other providers here
  ],
  session: {
    strategy: 'jwt',
  },
  callbacks: {
    async session({ session, token, user }) {
      // Send properties to the client, like an access_token from a provider
      if (session.user) {
        session.user.id = token.sub || '';
      }
      return session;
    },
  },
  pages: {
    signIn: '/login',
    error: '/auth/error',
  },
};
