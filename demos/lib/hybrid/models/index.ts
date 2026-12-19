// Core data models with CRDT support for DEMOS
// Implements CRDT-based data structures for decentralized consistency

export * from './Proposal';
export * from './Vote';
export * from './Poll';
export * from './UserProfile';
export * from './types';

// Export CRDT implementations
export * from './crdt/CRDT';
export * from './crdt/LWWRegister';
export * from './crdt/LWWMap';

// Export schemas
export * from './schemas';

// Re-export types for convenience
export type {
  Author,
  Attachment,
  CRDTMetadata,
  SocialLinks,
  NotificationPreferences,
  PrivacyPreferences,
  UserStats,
  VotingPeriod,
  Tag,
  ProposalStatus,
  VoteChoice,
  PollVisibility,
  PollStatus,
  UserProfile
} from './schemas/common';
