# Wallet Authentication Mobile Migration Research

## Overview

This document summarizes research findings for migrating the existing web-based wallet authentication to React Native for the SOCRA project's mobile platform.

## Existing Web Implementation

The current web implementation consists of two main components:

1. **WalletAuthButton** (`app/components/auth/wallet-auth-button.tsx`):
   - Uses `@web3modal/wagmi/react` for wallet connection UI
   - Uses `wagmi` hooks for account management and message signing
   - Implements SIWE (Sign-In with Ethereum) for authentication
   - Integrates with NextAuth for session management

2. **WalletConnectButton** (`app/components/auth/wallet-connect-button.tsx`):
   - Provides a more flexible implementation with fallbacks
   - Supports both Web3Modal and direct MetaMask integration
   - Handles wallet connection, message signing, and authentication
   - Integrates with NextAuth for session management

## React Native Libraries

### Primary Libraries

1. **@walletconnect/modal-react-native**
   - Official WalletConnect v2 SDK for React Native
   - Provides a modal UI for connecting to wallets
   - Supports multiple wallet providers
   - Requires React Native specific dependencies:
     - `@react-native-async-storage/async-storage`
     - `react-native-get-random-values`
     - `react-native-modal`
     - `react-native-svg`

2. **siwe** (Sign-In with Ethereum)
   - Compatible with React Native
   - Used for creating and verifying signed messages
   - Same library used in the web implementation

3. **ethers.js** or **viem**
   - For Ethereum interactions in React Native
   - Both are compatible with React Native
   - Current web implementation uses wagmi (which uses viem under the hood)

### Reference Implementations

1. **callstack/web3-react-native-siwe**
   - Complete example of SIWE implementation in React Native
   - Includes both mobile app and backend components
   - Uses WalletConnect v2 for wallet connections
   - Demonstrates the full authentication flow

2. **WalletConnect/react-native-examples**
   - Official examples from WalletConnect
   - Includes both wallet and dApp examples
   - Demonstrates WalletConnect v2 integration

## Implementation Strategy

### 1. Component Structure

Create the following React Native components:

1. **MobileWalletConnectButton**
   - Primary UI component for connecting to wallets
   - Uses `@walletconnect/modal-react-native` for wallet selection UI
   - Handles connection state and displays appropriate UI

2. **MobileWalletAuthButton**
   - Extends functionality to include authentication
   - Implements SIWE message signing and verification
   - Integrates with authentication system

### 2. Authentication Flow

1. **Connect Wallet**
   - Use `@walletconnect/modal-react-native` to display wallet options
   - Handle connection callbacks and state management

2. **Sign Message**
   - Create SIWE message with appropriate parameters
   - Request signature from connected wallet

3. **Verify Signature**
   - Send signed message to backend for verification
   - Receive authentication token or session information

4. **Session Management**
   - Store authentication token securely
   - Handle session persistence and expiration

### 3. DID Mapping Integration

1. **Port WalletDIDMappingService**
   - Ensure compatibility with React Native
   - Use platform-agnostic storage mechanisms

2. **Cross-Platform Considerations**
   - Create shared types and interfaces
   - Implement platform-specific storage adapters

## Technical Challenges

1. **Session Management**
   - NextAuth is not available for React Native
   - Need to implement custom session management
   - Consider using `@react-native-async-storage/async-storage` for token storage

2. **Deep Linking**
   - Handle wallet app deep linking for better UX
   - Implement proper return to app after wallet interaction

3. **Error Handling**
   - Mobile network conditions may be less reliable
   - Implement robust error handling and retry mechanisms

4. **UI/UX Considerations**
   - Adapt web UI components to mobile form factors
   - Optimize for touch interactions
   - Consider mobile-specific UI patterns

## Next Steps

1. **Set up development environment**
   - Configure React Native project with necessary dependencies
   - Set up WalletConnect project ID for testing

2. **Implement MobileWalletConnectButton**
   - Create basic wallet connection functionality
   - Test with multiple wallet apps

3. **Implement MobileWalletAuthButton**
   - Add SIWE message signing and verification
   - Integrate with authentication system

4. **Port WalletDIDMappingService**
   - Ensure cross-platform compatibility
   - Test DID mapping functionality

5. **Create shared authentication hooks/logic**
   - Implement platform-agnostic authentication flow
   - Create shared types and interfaces

## Resources

- [WalletConnect Modal React Native Documentation](https://docs.walletconnect.com/2.0/reactnative/walletconnectmodal/about)
- [SIWE Documentation](https://docs.login.xyz/)
- [React Native SIWE Example](https://github.com/callstack/web3-react-native-siwe)
- [WalletConnect React Native Examples](https://github.com/WalletConnect/react-native-examples)
