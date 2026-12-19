# Mobile Wallet Authentication Implementation

## Overview

This document provides an overview of the mobile wallet authentication implementation for the SOCRA platform. The implementation enables wallet-based authentication on React Native mobile platforms, with cross-platform compatibility with the existing web implementation.

## Components and Services

### 1. Mobile Wallet Connection Components

#### MobileWalletConnectButton
- Located at: `demos/app/components/auth/mobile/MobileWalletConnectButton.tsx`
- Provides basic wallet connection UI using WalletConnect v2 SDK for React Native
- Handles connection state, connect/disconnect actions, and displays wallet address
- Serves as the foundation for the authentication button

#### MobileWalletAuthButton
- Located at: `demos/app/components/auth/mobile/MobileWalletAuthButton.tsx`
- Extends MobileWalletConnectButton to include authentication using SIWE
- Implements wallet message signing, backend verification via API, and session token storage
- Manages authentication state and sign-out functionality

### 2. Session Management

#### SessionManager
- Located at: `demos/app/lib/auth/mobile/session-manager.ts`
- Uses AsyncStorage for secure token storage and session persistence on mobile
- Provides methods to get, update, extend, and clear sessions
- Handles authentication token, expiry, wallet address, and user data

#### AuthProvider
- Located at: `demos/app/lib/auth/mobile/auth-context.tsx`
- React context provider for mobile authentication
- Manages authentication state, wallet connection, and session persistence
- Provides hooks for connecting wallet, authenticating, and signing out
- Integrates WalletConnectModal UI component

### 3. Cross-Platform Services

#### CrossPlatformDIDMappingService
- Located at: `demos/app/lib/wallet/cross-platform-did-mapping.ts`
- Provides wallet-to-DID mapping functionality that works across platforms
- Compatible with the original WalletDIDMappingService API
- Uses platform detection and dynamic imports to handle different environments

#### MobileStorage
- Located at: `demos/app/lib/mobile-storage.ts`
- AsyncStorage-based implementation for React Native
- Mimics the API of the web's hybrid-storage for seamless integration
- Handles CRUD operations for wallet-to-DID mappings on mobile

### 4. Shared Authentication Hooks

#### useWalletAuth
- Located at: `demos/app/lib/auth/shared/use-wallet-auth.ts`
- Provides a unified interface for wallet authentication across platforms
- Dynamically imports platform-specific implementations
- Handles wallet connection, authentication, and signing

#### WebAuth Module
- Located at: `demos/app/lib/auth/web/web-auth.ts`
- Complements the shared hook with web-specific implementation
- Uses wagmi, web3modal, and NextAuth for web wallet authentication

### 5. Testing

#### WalletAuthTester
- Located at: `demos/app/components/auth/mobile/WalletAuthTester.tsx`
- Tests the mobile wallet authentication flow with multiple wallet apps
- Verifies wallet connection, authentication, DID mapping, and session persistence
- Provides visual feedback on test results

## Authentication Flow

1. **Wallet Connection**:
   - User initiates wallet connection through MobileWalletConnectButton
   - WalletConnect Modal displays available wallet apps
   - User selects a wallet app and approves the connection
   - Connection state is stored and managed by AuthProvider

2. **Authentication**:
   - Connected user initiates authentication through MobileWalletAuthButton
   - SIWE message is generated with the user's wallet address
   - User signs the message using their wallet
   - Signature is verified by the backend API
   - Authentication token is issued and stored using SessionManager
   - Authentication state is managed by AuthProvider

3. **Session Management**:
   - Session token is stored securely using AsyncStorage
   - Session is automatically restored on app restart
   - Session expiry is checked and handled
   - User can sign out to clear the session

4. **DID Mapping**:
   - Wallet address is mapped to a DID using CrossPlatformDIDMappingService
   - DID is used for identity verification and data signing
   - Mapping is stored using MobileStorage

## Dependencies

- `@walletconnect/modal-react-native`: WalletConnect v2 SDK for React Native
- `siwe`: Sign-In with Ethereum library
- `ethers.js`: Ethereum interactions library
- `@react-native-async-storage/async-storage`: Secure storage for React Native
- `uuid`: For generating unique identifiers

## Integration Guide

### Adding Wallet Authentication to a Mobile Screen

```tsx
import { MobileWalletAuthButton } from '../components/auth/mobile/MobileWalletAuthButton';
import { useAuth } from '../lib/auth/mobile/auth-context';

const MyScreen = () => {
  const auth = useAuth();
  
  return (
    <View>
      {auth.isAuthenticated ? (
        <Text>Welcome, {auth.address}</Text>
      ) : (
        <MobileWalletAuthButton />
      )}
    </View>
  );
};
```

### Using the Shared Hook in Cross-Platform Components

```tsx
import { useWalletAuth } from '../lib/auth/shared/use-wallet-auth';

const CrossPlatformComponent = () => {
  const [state, actions] = useWalletAuth();
  
  return (
    <View>
      {state.isAuthenticated ? (
        <Button title="Sign Out" onPress={actions.disconnect} />
      ) : (
        <Button title="Connect Wallet" onPress={actions.connect} />
      )}
    </View>
  );
};
```

## Testing

To test the mobile wallet authentication implementation:

1. Ensure you have the following wallet apps installed on your device:
   - MetaMask Mobile
   - Rainbow
   - Trust Wallet
   - Coinbase Wallet

2. Use the WalletAuthTester component to run tests with each wallet app:
   - Test wallet connection
   - Test authentication
   - Test DID mapping
   - Test session persistence

## Future Improvements

1. **Deep Linking**: Enhance deep linking support for better wallet app integration
2. **Error Handling**: Improve error handling and recovery mechanisms
3. **UI/UX**: Refine the wallet connection and authentication UI for better user experience
4. **Security**: Add additional security measures for sensitive operations
5. **Performance**: Optimize wallet connection and authentication performance

## Related Documentation

- [Wallet Authentication Overview](./wallet-authentication.md)
- [Mobile Wallet Authentication Research](./wallet-auth-mobile-research.md)
- [Cross-Platform Wallet Authentication](./wallet-auth-cross-platform.md)
