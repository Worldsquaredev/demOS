# Wallet Authentication Cross-Platform Considerations

## Overview

This document outlines the considerations and implementation details for supporting wallet authentication across different platforms in the SOCRA project. The wallet authentication flow has been implemented for the web platform and needs to be extended to mobile and desktop platforms.

## Web Platform (Current Implementation)

### Components

- **WalletAuthButton**: React component for connecting wallet and signing in with Ethereum
- **WalletConnectButton**: React component for connecting to Ethereum wallets
- **WalletDIDMappingService**: Service for mapping wallet addresses to DIDs
- **Wallet Auth Provider**: NextAuth provider for wallet authentication

### Technologies

- **SIWE (Sign-In with Ethereum)**: For secure wallet-based authentication
- **WalletConnect v2**: For connecting to mobile wallets from web browsers
- **wagmi/web3modal**: For wallet connection UI and hooks
- **NextAuth**: For session management and authentication flow

## Mobile Platform (Future Implementation)

### Native Mobile Apps

#### React Native Implementation

1. **Dependencies**:
   - `@walletconnect/react-native-compat`
   - `@walletconnect/modal-react-native`
   - `@walletconnect/ethereum-provider`
   - `siwe` (compatible with React Native)

2. **Components to Port**:
   - Create `WalletAuthButton` for React Native
   - Create `WalletConnectButton` for React Native
   - Port `WalletDIDMappingService` (should be platform-agnostic)

3. **Authentication Flow**:
   - Use React Native's AsyncStorage for session management
   - Implement custom auth provider similar to NextAuth's wallet provider
   - Use the same SIWE message format for consistency

4. **UI Considerations**:
   - Optimize button sizes for touch interactions
   - Provide haptic feedback for wallet connection events
   - Design for smaller screens and mobile layouts

5. **Deep Linking**:
   - Implement deep linking to open mobile wallet apps
   - Handle return to app after wallet interaction
   - Support universal links for better user experience

### Progressive Web App (PWA)

1. **Considerations**:
   - Current web implementation should work in mobile browsers
   - Optimize UI for mobile viewports
   - Test with iOS Safari and Android Chrome

2. **Limitations**:
   - Some wallet connections may not work as well in mobile browsers
   - Deep linking to wallet apps may be less reliable
   - Performance may be slower than native apps

## Desktop Platform (Future Implementation)

### Tauri/Electron Implementation

1. **Dependencies**:
   - Same web dependencies can be used
   - Additional Tauri/Electron specific packages for native integration

2. **Components to Port**:
   - Web components should work with minimal changes
   - May need to adapt for desktop-specific window management

3. **Authentication Flow**:
   - Use secure storage for session persistence
   - Implement custom auth provider or adapt NextAuth
   - Use the same SIWE message format for consistency

4. **UI Considerations**:
   - Optimize for larger screens and desktop layouts
   - Support keyboard shortcuts and navigation
   - Consider system tray integration for wallet status

5. **Native Integration**:
   - Integrate with system notifications
   - Support local wallet applications via IPC
   - Handle deep linking to desktop wallet applications

## Shared Code and Services

### Platform-Agnostic Components

1. **WalletDIDMappingService**:
   - Core logic should be platform-agnostic
   - Storage layer may need platform-specific implementations

2. **SIWE Message Creation and Verification**:
   - Message format and verification logic should be consistent
   - May need platform-specific implementations for signing

3. **User Profile Management**:
   - Core data structures should be consistent
   - Storage and retrieval may vary by platform

## Testing Strategy

1. **Unit Tests**:
   - Test core logic independently of platform
   - Use mocks for platform-specific dependencies

2. **Integration Tests**:
   - Test full authentication flow on each platform
   - Verify DID mapping works consistently

3. **Cross-Platform Tests**:
   - Verify that a user can authenticate on multiple platforms
   - Test session persistence and synchronization

## Implementation Roadmap

1. **Phase 1**: Complete web platform implementation (Current)
2. **Phase 2**: Implement mobile support
   - React Native components
   - Mobile-specific UI optimizations
   - Deep linking support
3. **Phase 3**: Implement desktop support
   - Tauri/Electron integration
   - Desktop-specific UI optimizations
   - Local wallet integration
4. **Phase 4**: Cross-platform synchronization
   - Ensure consistent user experience
   - Implement session sharing if needed
   - Test and optimize for all platforms

## Conclusion

By following this cross-platform strategy, the SOCRA project can provide a consistent wallet authentication experience across web, mobile, and desktop platforms while optimizing for the specific capabilities and constraints of each platform.
