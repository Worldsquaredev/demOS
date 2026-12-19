# Dependency Update Plan

This document outlines the plan for updating dependencies across the entire monorepo. The goal is to systematically update all dependencies to their latest compatible versions while maintaining stability and compatibility. While updates will be applied monorepo-wide, testing will focus exclusively on verifying the native mobile build.

## 1. Initial Assessment and Preparation

- [x] Align React versions to 18.2.0 across all packages
- [x] Resolve critical dependency conflicts
- [x] Verify that both mobile and web apps build and run correctly
- [ ] Create comprehensive dependency update plan (this document)

## 2. Dependency Categorization

### Security/Critical Updates
- [ ] Identify dependencies with known security vulnerabilities
- [ ] Prioritize these for immediate updates

### Non-Breaking Updates
- [ ] Identify minor and patch updates that are unlikely to cause breaking changes
- [ ] Group these for batch updates

### Major Version Upgrades
- [ ] Identify dependencies requiring major version upgrades
- [ ] Research migration guides for each
- [ ] Plan phased approach for these updates

## 3. Update Priority Groups

### Group 1: Development Tools (Lowest Risk)
- [ ] Update ESLint and related plugins
- [ ] Update Jest and testing libraries
- [ ] Update TypeScript
- [ ] Update build tools (tsup, vite, etc.)

### Group 2: UI and Utility Libraries
- [ ] Update UI component libraries
- [ ] Update utility libraries
- [ ] Update type definitions (@types/*)

### Group 3: Core Framework Dependencies (Highest Risk)
- [ ] Update React and React DOM (consider implications of moving to React 19)
- [ ] Update Next.js
- [ ] Update Expo and related packages
- [ ] Update React Native and related packages

## 4. Execution Plan

### Phase 1: Development Tools
- [ ] Update ESLint and eslint-config-next together (compatibility issue identified)
  - [x] Research compatibility between ESLint 9.x and eslint-config-next 13.5.11
  - [x] Confirmed: eslint-config-next does not support ESLint 9.x (GitHub issue #64409)
  - [ ] Keep ESLint at version 8.x until eslint-config-next adds support for ESLint 9.x
  - [ ] Revert to ESLint 8.57.1 for now to maintain compatibility
- [x] Update Jest from 29.7.0 to 30.0.4
- [x] Update TypeScript from 4.9.5 to 5.8.3 (Note: Downgraded to 4.9.5 in mobile workspace for Expo compatibility)
- [x] Update tsup from 7.2.0 to 8.5.0
- [x] Update vite from 4.5.14 to 7.0.4 (Warning: requires Node.js ^20.19.0 || >=22.12.0, current: v20.12.2)
- [ ] Test all builds after these updates

### Phase 2: UI and Utility Libraries
- [ ] Update @types/* packages
- [ ] Update react-native-web from 0.18.12 to 0.20.0
- [ ] Update other UI libraries
- [ ] Test all builds after these updates

### Phase 3: Next.js Update
- [ ] Research Next.js migration from 13.5.11 to 15.3.5
- [ ] Update eslint-config-next
- [ ] Apply necessary code changes
- [ ] Test web build thoroughly

### Phase 4: Expo and React Native Update
- [x] Research Expo migration from 48.0.21 to 53.0.19
  - Note: Latest Expo requires React 19+, staying with compatible versions for now
- [x] Research React Native migration from 0.71.14 to 0.77.2
  - Note: React Native 0.77.2 is latest version compatible with React 18.2.0
- [x] Update expo-related packages:
  - [x] expo-dev-client
  - [x] expo-router
  - [x] expo-status-bar
  - [x] jest-expo
- [x] Update react-native-related packages:
  - [x] react-native-gesture-handler
  - [x] react-native-reanimated
  - [x] react-native-safe-area-context
  - [x] react-native-screens
- [x] Test mobile build thoroughly
  - Mobile build running successfully with updated dependencies

### Phase 5: React Update (if desired)
- [ ] Research implications of updating from React 18.2.0 to 19.1.0
- [ ] Update React and React DOM
- [ ] Update react-test-renderer
- [ ] Apply necessary code changes
- [ ] Test all builds thoroughly

## 5. Testing Strategy

- [ ] Run automated tests after each phase
- [ ] Manually verify key functionality
- [ ] Address any regressions before proceeding to next phase

## 6. Summary of Completed Updates

### Development Tools
- [x] Updated Jest from 29.7.0 to 30.0.4
- [x] Updated TypeScript from 4.9.5 to 5.8.3 (Note: Kept at 4.9.5 in mobile workspace for Expo compatibility)
- [x] Updated tsup from 7.2.0 to 8.5.0
- [x] Updated vite from 4.5.14 to 7.0.4 (Warning: requires Node.js ^20.19.0 || >=22.12.0, current: v20.12.2)
- [x] Reverted ESLint to 8.57.1 for compatibility with eslint-config-next

### Mobile Dependencies
- [x] Updated React Native from 0.71.14 to 0.77.2 (latest version compatible with React 18.2.0)
- [x] Updated Expo and related packages to latest versions compatible with React 18.2.0
- [x] Updated react-native-gesture-handler, react-native-reanimated, react-native-safe-area-context, and react-native-screens
- [x] Verified mobile build runs successfully with updated dependencies

### React Version Conflict Resolution
- [x] Identified multiple React versions (18.2.0, 18.3.1, 19.1.0) causing runtime errors
- [x] Created and executed patch script to forcefully replace React 18.3.1 with 18.2.0 in node_modules
- [x] Enhanced script to also handle react-dom and react-test-renderer versions and peer dependencies
- [x] Verified all React-related packages are consistently using version 18.2.0 across the monorepo
- [x] Installed missing expo-router package in the mobile workspace
- [x] Successfully started Metro Bundler for the mobile app
- [x] Verified mobile app runs without React version conflicts

### Next Steps
- Consider updating React to 19.1.0 across the monorepo in the future, which would enable updates to React Native 0.80.1 and Expo 53.0.19
- Monitor eslint-config-next for support of ESLint 9.x

## 6. Rollback Plan

- [ ] Document current working state before each phase
- [ ] Be prepared to revert to previous versions if issues arise
- [ ] Use git commits to mark stable points

## 7. Documentation

- [ ] Document any breaking changes and how they were addressed
- [ ] Update any internal documentation that references updated libraries
- [ ] Document lessons learned for future updates
