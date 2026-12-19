# Native Mobile UI Testing Guide

This document provides instructions for running and testing the native mobile UI application built with Expo and React Native.

## Prerequisites

- [Node.js](https://nodejs.org/) (v20.12.2 or higher)
- Expo CLI is now included in the project dependencies (no global install needed)
- [Expo Go](https://expo.dev/client) app installed on your physical device (iOS or Android)
- Android Studio with emulator (for Android testing)
- Xcode with simulator (for iOS testing, macOS only)

## Current Dependency Versions

- React: 18.2.0
- React Native: 0.77.2
- Expo: Latest version compatible with React 18.2.0

## Running the Application

### 1. Start the Development Server

Navigate to the mobile package directory and start the Expo development server:

```bash
cd packages/mobile
npx expo start
```

This will start the Metro bundler and provide you with several options for running the app:

- Press `a` to run on an Android emulator
- Press `i` to run on an iOS simulator (macOS only)
- Press `w` to run in a web browser
- Scan the QR code with your device's camera to open in Expo Go

### 2. Using Physical Devices

The easiest way to test on a physical device is using the Expo Go app:

1. Install the Expo Go app from the App Store (iOS) or Google Play Store (Android)
2. Make sure your device is on the same Wi-Fi network as your development machine
3. Scan the QR code displayed in the terminal or browser with your device's camera
4. The app will open automatically in Expo Go

### 3. Using Emulators/Simulators

#### Android Emulator:
1. Start Android Studio
2. Open AVD Manager and launch your preferred emulator
3. In the terminal where Expo is running, press `a` to launch on Android

#### iOS Simulator (macOS only):
1. Make sure Xcode is installed
2. In the terminal where Expo is running, press `i` to launch on iOS

## Troubleshooting

### Common Issues and Solutions

#### Metro Bundler Issues

If you encounter issues with Metro bundler:

1. Clear Metro cache:
   ```bash
   npx expo start --clear
   ```

2. If that doesn't work, try deleting the node_modules folder and reinstalling dependencies:
   ```bash
   cd packages/mobile
   rm -rf node_modules
   npm install
   ```

#### Dependency Conflicts

If you encounter dependency conflicts:

1. Check that React version is 18.2.0 across the monorepo:
   ```bash
   npm ls react
   ```

2. Ensure React Native version is 0.77.2 in the mobile workspace:
   ```bash
   npm ls react-native --prefix packages/mobile
   ```

#### Expo CLI Not Found

If Expo CLI is not found:

1. Use npx to run Expo commands:
   ```bash
   npx expo start
   ```

2. If that doesn't work, install Expo CLI globally:
   ```bash
   npm install -g expo-cli
   ```

### Reporting Issues

If you encounter issues that aren't covered in this guide, please report them by creating an issue in the project repository with the following information:

1. Description of the issue
2. Steps to reproduce
3. Expected behavior
4. Actual behavior
5. Environment details (OS, Node.js version, npm version, etc.)

## Testing the UI

### Core Screens

Our native mobile UI includes the following screens, all accessible via the bottom tab navigation:

1. **Home Screen**: Displays a welcome message, streak card, daily actions, achievements, and upcoming events
2. **Events Screen**: Shows upcoming events with filtering options
3. **Polls Screen**: Displays active polls with voting functionality
4. **Documents Screen**: Provides access to documents with category filtering
5. **Profile Screen**: Shows user profile, streak, XP progress, achievements, and activity

### Testing Interactions

- **Navigation**: Test the bottom tab navigation by tapping on each icon
- **Scrolling**: All screens have scrollable content
- **Animations**: Observe tab indicator animations and progress bar animations
- **Touch Interactions**: Test touchable elements like buttons, cards, and tabs
- **Data Display**: Verify that mock data is displayed correctly on each screen

### Duolingo-Inspired Elements

The UI incorporates several Duolingo-inspired elements that should be tested:

- **Streak Counter**: Visible on the Home screen
- **XP Badges**: Present on various cards and activities
- **Progress Bars**: Animated and properly displaying progress
- **Achievement Cards**: Showing completion status and progress
- **Tab Navigation**: With animated indicators and clear active states

## Backend Mock System

The native mobile UI uses a comprehensive mock system for testing the hybrid decentralized architecture. This system allows you to test the UI without requiring a full backend setup.

### Available Mock Data

The mock system includes realistic data for:

- **Events**: Community events with details like location, date, and attendees
- **Polls**: Active and completed polls with options and results
- **Documents**: Various document types with metadata
- **Users**: User profiles with achievements and preferences
- **Achievements**: Available achievements with criteria and rewards

### Using Mock Data in Development

During development, the UI components automatically use mock data from:

```
packages/mobile/src/tests/mocks/mock-data/
```

### Testing Decentralized Network Behavior

For testing edge cases in the decentralized network:

1. The P2P Network Simulator allows testing of:
   - Network partitions
   - Node failures
   - Variable latency
   - Message propagation

2. MSW (Mock Service Worker) provides API request mocking for:
   - Success and error responses
   - Realistic API behavior
   - Controlled testing conditions

For detailed information on using the mock system, refer to the [Backend Mock System Guide](./backend-mock-system-guide.md).

## Troubleshooting

### Common Issues

1. **Metro bundler fails to start**:
   - Try clearing the cache: `expo start -c`
   - Delete node_modules and reinstall: `rm -rf node_modules && npm install`

2. **Haste module naming collision (Error 500)**:
   - This occurs due to duplicate `package.json` files in the monorepo structure
   - Solution: Temporarily rename conflicting package.json files:
     ```bash
     # Example: Rename the demos/package.json file
     Rename-Item -Path "path/to/demos/package.json" -NewName "package.json.bak"
     ```
   - After testing, restore the original filename

3. **Dependency version incompatibility**:
   - If you see warnings about incompatible dependency versions, install the Expo-compatible versions:
     ```bash
     npx expo install react-native-reanimated@~2.14.4 typescript@^4.9.4
     ```
   - This ensures compatibility with the Expo SDK version used in the project
   - If TypeScript version conflicts persist, check for duplicate TypeScript entries in package.json:
     - Look for TypeScript in both `dependencies` and `devDependencies` sections
     - Keep only the version in `dependencies` (^4.9.4) and remove from `devDependencies`
     - Run `npm install` to update the dependency tree

4. **Can't connect to development server from device**:
   - Ensure both device and computer are on the same network
   - Try using a tunnel connection: `expo start --tunnel`

5. **Slow performance in emulator**:
   - Reduce animations in the emulator settings
   - Increase resources allocated to the emulator

6. **UI rendering issues**:
   - Check for console errors in the Metro bundler output
   - Try reloading the app (shake device or press `r` in terminal)

7. **Mock data not appearing**:
   - Check console for API-related errors
   - Verify that mock services are properly imported
   - Try restarting the development server

## Testing with Jest

To run the test suite:

```bash
cd packages/mobile
npm test
```

This will run all tests, including:
- Component unit tests
- Integration tests with mock API
- P2P network simulation tests

## Next Steps

- Replace mock data with real API connections when backend is ready
- Implement authentication flow
- Add more comprehensive end-to-end tests
- Optimize performance for production release

## Resources

- [Expo Documentation](https://docs.expo.dev/)
- [React Native Documentation](https://reactnative.dev/docs/getting-started)
- [React Navigation Documentation](https://reactnavigation.org/docs/getting-started)
- [MSW Documentation](https://mswjs.io/docs/)
- [Testing Library Docs](https://testing-library.com/docs/react-native-testing-library/intro/)
