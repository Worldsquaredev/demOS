# SOCRA Master Plan

## Core Architecture Principles
- **Hybrid Decentralized Architecture**: No centralized servers for core functionality
- **Local-First**: Data stored locally with P2P synchronization
- **Decentralized Real-Time Collaboration**: All collaborative features must use P2P communication, local storage, and CRDTs for conflict resolution
- **Offline Support**: Full functionality without constant connectivity
- **Bridge Nodes**: Optional community-run nodes for data availability and relay
- **Cryptographic Identity**: Wallet-based authentication and data signing
- **Data Integrity**: All user-generated content cryptographically signed and verified
- **Mobile-First**: Prioritizing phones, then laptops and desktops
- **Native Experience**: True native UI components on all platforms
- **AI Assistance**: Embedded AI agent named "Socra" to assist users via text-only interactions, with full user control over its presence

## Phase 1: Foundation & Rebranding (Weeks 1-4)

### 1. Rename Application to SOCRA
- [x] Update all code references to new name
- [x] Create new logo and branding assets
- [x] Update repository names and configurations
- [x] Modify UI components with new branding
- [x] Update documentation with new name

### 2. Establish Core Architecture
- [x] Set up monorepo structure
  - [x] Shared code directory
  - [x] Platform-specific implementations
  - [x] Shared TypeScript types and interfaces
- [x] Configure React Native + React Native Web
  - [x] Set up Expo for mobile development
  - [x] Configure Metro bundler
- [x] Configure Tauri for desktop builds
- [x] Create shared component library

### 3. Identity & Authentication System
- [x] Migrate existing wallet-based authentication
  - [x] Audit and document current wallet authentication implementation
  - [x] Web platform migration
    - [x] Install SIWE, @web3modal/wagmi, next-auth, and dependencies
    - [x] Port WalletAuthButton and WalletConnectButton components (update branding)
    - [x] Ensure WalletConnect v2 support in components
    - [x] Port WalletDIDMappingService and update branding
    - [x] Configure NextAuth with custom wallet provider (SIWE)
    - [x] Integrate wallet auth flow with existing auth
  - [x] Mobile platform migration
    - [x] Research React Native wallet connection libraries (WalletConnect RN SDK, ethers.js)
    - [x] Implement MobileWalletConnectButton and mobile wallet UI
    - [x] Ensure wallet-to-DID mapping works cross-platform
    - [x] Create shared authentication hooks/logic
  - [x] Desktop platform migration
    - [x] Adapt web wallet auth for Tauri/desktop (web3 support)
    - [x] Implement desktop wallet connection and deep linking
    - [x] Add desktop-specific wallet features (local key storage, notifications)
    - [x] Rewrite DesktopWalletAuthButton component with proper TypeScript support
  - [x] Cross-platform considerations
    - [x] Set up WalletConnect project ID and chain env vars (.env.example template)
    - [x] Create test wallets and test cases for all platforms
    - [x] Document wallet auth flows and update user documentation
- [x] Enhance local DID system
  - [x] Adapt NextAuth JWT strategy for React Native
  - [x] Migrate local DID management system
  - [x] Preserve data signing capabilities
  - [x] Create cross-platform DID management service
  - [x] Implement cross-platform data signing service
  - [x] Create test suite for DID system validation

### 4. Implement Core Data Layer
- [x] Complete HybridStorage implementation
  - [x] Audit current HybridStorage mock implementation
  - [x] Design and implement real HybridStorage with local-first and decentralized adapters
  - [x] Design and implement storage adapters (local, P2P/blockchain-like)
  - [x] Integrate HybridStorage with wallet auth and DID system
  - [x] Implement robust test suite for HybridStorage
  - [x] Create HybridStorage test page for interactive testing
  - [x] Create comprehensive documentation for HybridStorage usage and integration
  - [x] Ensure HybridStorage supports real-time collaborative features via P2P
- [x] Integrate with WatermelonDB/RxDB for enhanced local-first data persistence
- [x] Implement CRDT-based data synchronization
  - [x] Ensure all collaborative features use CRDTs for conflict resolution
  - [x] Apply to proposal editing, voting, and other multi-user features
- [x] Create data migration utilities from current structure
- [x] Set up schema versioning system
- [x] Implement offline action queueing
  - [x] Create queue for offline actions
  - [x] Add prioritization for sync operations
  - [x] Implement conflict resolution
  - [x] Add progress indicators for sync operations

## Phase 2: Mobile-First Implementation (Weeks 5-12)

### 5. Optimize P2P Layer for Mobile and Real-Time Collaboration
- [x] Implement js-libp2p-mobile with native modules
- [x] Enhance peer discovery for mobile
  - [x] Optimize mDNS configuration for mobile devices
  - [x] Optimize bootstrap peer list usage
  - [x] Adapt DHT functionality for mobile
- [x] Optimize P2P for real-time collaboration
  - [x] Implement topic-based pub/sub for collaborative editing
  - [x] Add efficient binary serialization for cursor and content updates
  - [x] Optimize network usage for collaborative editing sessions
  - [x] Implement configurable discovery intervals
- [x] Optimize connection management for mobile
  - [x] Tune connection manager settings for battery preservation
  - [x] Implement logic for maintaining healthy connection count
  - [x] Enhance peer scoring and selection for connections
- [x] Implement reliable messaging
  - [x] Add acknowledgment system
  - [x] Implement retry logic
  - [x] Add timeout handling
  - [x] Implement message deduplication
- [x] Add direct WebRTC for local network communication
- [x] Create P2P protocol adapters
- [x] Implement battery and data usage optimizations
  - [x] Add connection throttling when on battery
  - [x] Implement data usage tracking
  - [x] Add user-configurable limits

### 6. Implement Mobile UI Foundation
- [x] Create responsive, touch-first UI components
- [x] Implement bottom navigation pattern
- [x] Add gesture support for common interactions
- [x] Ensure accessibility compliance
- [x] Create adaptive layouts for different screen sizes

### 7. Optimize Blockchain Integration
- [x] Migrate to viem completely (replacing ethers.js)
- [x] Implement WalletConnect v2 support
- [x] Add state channels for reduced on-chain activity
- [x] Implement lightweight client mode for mobile
- [x] Create offline transaction queue

## Phase 3: Core Features & Optimization (Weeks 13-20)

### 8. Implement SOCRA AI Agent (SocraTeach)
- [ ] Design AI agent architecture
  - [ ] Define agent capabilities and limitations
  - [ ] Select appropriate LLM technology/provider
  - [ ] Design context management system
  - [ ] Create agent personality and text communication style guidelines
- [ ] Implement core agent functionality
  - [ ] Develop tutorial and onboarding assistance
  - [ ] Create proposal drafting capabilities
  - [ ] Implement poll creation assistance
  - [ ] Add election setup guidance
- [ ] Develop educational content generation
  - [ ] Create topic summarization system
  - [ ] Implement contextual bullet point generation
  - [ ] Develop balanced perspective presentation (especially important when data is unclear AND opposing perspectives both make valid points)
- [ ] Implement agent integration points
  - [ ] Add agent to proposal creation workflow
  - [ ] Integrate with poll creation interface
  - [ ] Add to election setup process
  - [ ] Implement contextual help throughout app
- [ ] Create agent boundaries and safeguards
  - [ ] Implement clear delineation between assistance and facilitation
  - [ ] Add transparency about AI-generated content
  - [ ] Create comprehensive user settings for controlling agent involvement
    - [ ] Configure when agent should appear (specific screens/actions)
    - [ ] Set frequency of suggestions (minimal, moderate, frequent)
    - [ ] Allow complete disabling of agent features
    - [ ] Create custom triggers for agent assistance
  - [ ] Implement text-only popup interface
    - [ ] Design non-intrusive popup UI components
    - [ ] Create dismissible and expandable text boxes
    - [ ] Implement history/conversation view for extended interactions
  - [ ] Implement ethical guidelines and bias mitigation

### 9. Implement Enhanced Democratic Features
- [ ] Add liquid democracy functionality
  - [ ] Delegation system
  - [ ] Topic-based expertise
- [ ] Implement quadratic voting
- [ ] Add deliberative polling mechanisms
- [ ] Create conviction voting system
- [ ] Implement transparent vote tallying

### 10. Implement Proposal System
- [x] Implement comprehensive proposal creation
  - [x] Create basic text editor for proposals
  - [x] Implement full-featured rich text editor (formatting, embedding, etc.)
  - [x] Add media attachment support and management
  - [x] Implement basic categorization
  - [x] Implement comprehensive tagging system
  - [x] Add draft saving functionality
- [x] Add proposal versioning and lifecycle
  - [x] Implement proposal versioning
  - [x] Create proposal lifecycle states
  - [x] Add state transition validation
  - [x] Enhance version comparison with side-by-side or diff view
  - [x] Implement real-time collaborative editing using P2P service
    - [x] Integrate with existing P2PService for decentralized communication
    - [x] Use CRDTs for conflict-free collaborative editing
    - [x] Implement section locking with P2P coordination
    - [x] Add presence indicators and cursor tracking via P2P topics
  - [x] Improve version history UI and functionality
- [x] Enhance collaboration features
  - [x] Add basic collaboration with roles
  - [x] Implement real-time co-editing
  - [x] Add presence indicators
  - [x] Implement commenting system

### 11. Implement Voting & Election Systems
- [x] Enhance voting mechanisms
  - [x] Support multiple voting methods
  - [x] Add secure vote storage and counting
  - [x] Implement vote verification
  - [x] Add real-time results display
- [x] Complete election creation and management
  - [x] Migrate multi-step form for creating elections
  - [x] Enhance candidate management
  - [x] Add election scheduling and reminders
  - [x] Implement results tabulation and display

### 12. Resource & Performance Optimization
- [ ] Implement compression for network traffic
- [ ] Add delta updates for data synchronization
- [ ] Create LRU caching for blockchain data
- [ ] Implement virtualized lists for performance
- [ ] Add background sync optimization

### 13. Enhanced Gamification System
- [ ] Migrate existing XP Service implementation
  - [ ] Implement XP awarding for all activity types
  - [ ] Create streak tracking (daily, weekly, monthly, quarterly)
  - [ ] Add streak bonus calculations
  - [ ] Implement streak freeze functionality
- [ ] Add location-based challenges
- [ ] Implement collaborative achievements
- [ ] Create impact visualization features
- [ ] Add democratic skills progression system
- [ ] Implement community recognition mechanisms

## Phase 4: Advanced Features & Platform Expansion (Weeks 21-30)

### 14. Bridge Node Implementation
- [ ] Implement bridge node functionality
  - [ ] Create bridge node configuration
  - [ ] Implement relay capabilities (circuit relay in libp2p)
  - [ ] Configure NAT traversal and external address discovery
  - [ ] Add passive data caching
  - [ ] Create bridge node discovery mechanism
- [ ] Implement bridge node management
  - [ ] Create registry of known bridge nodes
  - [ ] Implement automatic discovery of bridge nodes
  - [ ] Add bridge node connection prioritization in peer manager
  - [ ] Create UI for users to manually specify bridge nodes
  - [ ] Add bridge node health monitoring
  - [ ] Implement bridge node reputation system
- [ ] Develop bridge node deployment tools
  - [ ] Develop CLI tool for running a bridge node
  - [ ] Create Docker container for easy deployment
  - [ ] Add CLI for bridge node operation
  - [ ] Implement automated updates
  - [ ] Create bridge node operator documentation

### 15. Security & Privacy Enhancements
- [ ] Implement zero-knowledge proofs for privacy
- [ ] Add decentralized identity system
- [ ] Utilize secure enclaves where available
- [ ] Implement homomorphic encryption for private analytics
- [ ] Add privacy-preserving voting mechanisms

### 16. Community Building Tools
- [ ] Add local discovery features
- [ ] Implement translation and localization
- [ ] Create reputation systems
- [ ] Add knowledge sharing tools
- [ ] Implement community moderation tools

### 17. Desktop & Web Integration
- [ ] Finalize Tauri desktop implementation
- [ ] Optimize for larger screens
- [ ] Add keyboard shortcuts and desktop-specific features
- [ ] Ensure web version compatibility
- [ ] Create progressive enhancement strategy

## Phase 5: Ecosystem & Launch (Weeks 31-36)

### 18. Extension & Integration System
- [ ] Create API for extensions
- [ ] Implement plugin architecture
- [ ] Add data portability features
- [ ] Create documentation for third-party developers
- [ ] Build example extensions

### 19. Testing & Quality Assurance
- [ ] Implement error monitoring and diagnostics
  - [ ] Create image error monitoring utility
  - [ ] Implement error tracking dashboard
  - [ ] Add global error handling
- [ ] Implement comprehensive unit tests
  - [ ] Tests for UI components
  - [ ] Complete tests for P2P components
  - [ ] Create tests for data storage and retrieval
  - [ ] Implement tests for authentication and identity
  - [ ] Add tests for proposal and voting logic
- [ ] Develop integration tests
  - [ ] Create tests for P2P network communication
  - [ ] Add tests for data synchronization
  - [ ] Implement tests for end-to-end user flows
- [ ] Implement automated performance testing
- [ ] Test on diverse device spectrum
- [ ] Simulate poor network conditions
- [ ] Monitor real-world performance metrics
- [ ] Create comprehensive test suite

### 20. Launch Strategy
- [ ] Release mobile MVP (Android & iOS)
- [ ] Follow with desktop release
- [ ] Launch web version
- [ ] Implement analytics and feedback systems
- [ ] Create user onboarding experience

## Continuous Improvement

### 23. Performance Monitoring
- [ ] Implement performance tracking
- [ ] Create battery usage dashboard
- [ ] Monitor network efficiency
- [ ] Track and optimize storage usage

### 24. Community Feedback Loop
- [ ] Create feedback mechanisms in app
- [ ] Set up community forums
- [ ] Implement feature voting system
- [ ] Establish regular community calls

## Release Milestones

### Alpha Release (Foundation)
1. Core P2P layer functional for mobile
2. Basic identity and authentication system
3. Local storage and offline action queueing
4. Essential proposal, voting, and election features
5. Basic testing coverage
6. Initial documentation

### Beta Release (Complete Platform)
1. Enhanced P2P with bridge node support
2. Bridge node discovery and management
3. Complete identity verification system
4. Robust offline support with synchronization
5. Full-featured proposal, voting, and election systems
6. UI/UX refinements
7. Comprehensive testing coverage
8. Performance optimizations
9. Complete documentation
10. Multi-platform deployment (mobile first, then desktop/web)

## Development Timeline
- **Alpha Release**: 6-8 weeks (focus on completing core mobile functionality)
- **Beta Release**: 10-12 weeks after Alpha (enhancement and refinement)

---

*Note: This document is the definitive source of direction for the SOCRA project. Tasks should be checked off as they are completed, and the document should be updated regularly to reflect progress and changing priorities.*
