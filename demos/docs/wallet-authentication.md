# Wallet Authentication Documentation

## Overview

The SOCRA platform supports wallet-based authentication using Sign-In with Ethereum (SIWE) and WalletConnect. This document provides an overview of the wallet authentication flow, components, and integration points.

## Architecture

### Components

1. **WalletAuthButton**: A React component that provides a button for connecting a wallet and signing in with Ethereum.
2. **WalletConnectButton**: A React component that provides a button for connecting to Ethereum wallets and authenticating with the SOCRA platform.
3. **WalletDIDMappingService**: A service that handles the mapping between wallet addresses and DIDs (Decentralized Identifiers).
4. **Wallet Auth Provider**: A NextAuth provider that handles wallet authentication using SIWE.

### Flow

1. User clicks on the wallet authentication button
2. User connects their wallet (MetaMask, WalletConnect, etc.)
3. User signs a SIWE message to prove ownership of the wallet
4. The signature is verified on the server
5. The wallet address is mapped to a DID using the WalletDIDMappingService
6. A user profile is created or retrieved from HybridStorage
7. The user is authenticated and a session is created

## Integration

### NextAuth Configuration

The wallet authentication provider is integrated with NextAuth in `app/lib/auth.ts`:

```typescript
import { createWalletAuthProvider } from './wallet/auth-provider';
import { WalletDIDMappingService } from './wallet/did-mapping';

export const authOptions: NextAuthOptions = {
  // ... other options
  providers: [
    createWalletAuthProvider({
      getDIDFromAddress: WalletDIDMappingService.getDIDForWallet
    }),
    // ... other providers
  ],
  // ... other options
};
```

### Components Usage

#### WalletAuthButton

```tsx
import { WalletAuthButton } from '@/components/auth/wallet-auth-button';

export default function LoginPage() {
  return (
    <div>
      <h1>Login</h1>
      <WalletAuthButton />
    </div>
  );
}
```

#### WalletConnectButton

```tsx
import { WalletConnectButton } from '@/components/auth/wallet-connect-button';

export default function LoginPage() {
  return (
    <div>
      <h1>Login</h1>
      <WalletConnectButton 
        onSuccess={(address) => console.log(`Connected to ${address}`)}
        onError={(error) => console.error(error)}
      />
    </div>
  );
}
```

## DID Mapping

The WalletDIDMappingService provides the following functionality:

- Creating DIDs for wallet addresses
- Getting DIDs for wallet addresses
- Verifying wallet ownership
- Listing wallet addresses for a DID
- Removing wallet-to-DID mappings
- Updating user profiles

## Testing

A test page is available at `/test-wallet-auth` to test the wallet authentication flow. This page provides UI to connect a wallet, sign a message, and authenticate.

## Environment Variables

The following environment variables are required for wallet authentication:

- `NEXTAUTH_SECRET`: Secret used for JWT encryption
- `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID`: WalletConnect project ID (for WalletConnect v2)

## Cross-Platform Considerations

- The wallet authentication flow is designed to work across web, mobile, and desktop platforms.
- For mobile, the WalletConnect React Native SDK should be used.
- For desktop, the web wallet authentication flow can be adapted for Tauri/desktop.

## Security Considerations

- The SIWE message is signed by the user's wallet to prove ownership.
- The signature is verified on the server before authentication.
- The wallet address is mapped to a DID, which is used as the user ID.
- The user profile is stored in HybridStorage with the DID as the key.

## Future Enhancements

- Add support for more wallet types
- Enhance DID recovery mechanisms
- Implement document-based identity verification
- Add support for zero-knowledge proofs for privacy
