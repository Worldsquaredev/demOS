# Wallet Authentication Test Cases

This document outlines test wallets and test cases for cross-platform wallet authentication in SOCRA.

## Test Wallets

### Development Test Wallets
For development and testing purposes, you can use the following test wallets:

1. **MetaMask Test Wallet**
   - Network: Goerli Testnet
   - Setup: Install MetaMask browser extension or mobile app
   - Funding: Use [Goerli Faucet](https://goerlifaucet.com/) to get test ETH

2. **WalletConnect Test**
   - Compatible wallets: MetaMask, Trust Wallet, Rainbow, etc.
   - Test with both mobile and desktop wallet apps

3. **Coinbase Wallet Test**
   - Network: Goerli Testnet
   - Setup: Install Coinbase Wallet browser extension or mobile app

### Test Environment Setup
1. Create a `.env` file based on the `.env.example` template
2. Obtain a WalletConnect Project ID from [WalletConnect Cloud](https://cloud.walletconnect.com/)
3. Set the `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` in your `.env` file
4. Configure supported chains in `NEXT_PUBLIC_SUPPORTED_CHAINS`

## Test Cases

### Web Platform (Browser)

1. **Connection Test**
   - Connect wallet using WalletAuthButton
   - Verify wallet address is displayed correctly
   - Verify connection state is maintained on page refresh

2. **Authentication Test**
   - Connect wallet and authenticate using SIWE
   - Verify authentication state is maintained on page refresh
   - Verify authentication expiry and renewal

3. **Disconnection Test**
   - Connect and authenticate wallet
   - Disconnect wallet
   - Verify wallet state is reset correctly

4. **Error Handling Test**
   - Reject connection request in wallet
   - Verify appropriate error message is displayed
   - Reject signature request in wallet
   - Verify appropriate error message is displayed

### Mobile Platform (React Native)

1. **Deep Linking Test**
   - Initiate wallet connection from mobile app
   - Verify deep linking to wallet app works correctly
   - Return to app after connection and verify state

2. **WalletConnect Modal Test**
   - Open WalletConnect modal
   - Select wallet from list
   - Verify connection process completes correctly

3. **Session Management Test**
   - Connect and authenticate wallet
   - Close and reopen app
   - Verify session is maintained correctly

4. **Network Change Test**
   - Connect wallet on one network
   - Change network in wallet app
   - Verify app handles network change correctly

### Desktop Platform (Tauri)

1. **Keyboard Shortcut Test**
   - Press Ctrl+W to cycle through wallet actions
   - Verify correct action is triggered at each step

2. **Notification Test**
   - Connect wallet and verify success notification
   - Disconnect wallet and verify notification
   - Trigger error and verify error notification

3. **Deep Linking Test (if enabled)**
   - Select wallet app from dropdown
   - Verify deep linking to external wallet app
   - Return to desktop app and verify connection state

4. **Local Storage Test**
   - Connect and authenticate wallet
   - Close and reopen desktop app
   - Verify authentication state is preserved

## Cross-Platform Tests

1. **DID Mapping Test**
   - Connect same wallet address on different platforms
   - Verify DID mapping is consistent across platforms

2. **Authentication Persistence Test**
   - Authenticate on one platform
   - Access app from another platform with same wallet
   - Verify authentication state is recognized

3. **Chain Support Test**
   - Test connection and authentication on all supported chains
   - Verify chain-specific functionality works correctly

## Reporting Issues

When reporting issues with wallet authentication, please include:
1. Platform (Web/Mobile/Desktop)
2. Wallet app and version
3. Network/chain used
4. Steps to reproduce
5. Expected vs. actual behavior
6. Any error messages or logs
