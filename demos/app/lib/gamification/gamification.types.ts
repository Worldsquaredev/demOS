// Define ActivityType enum to match Prisma schema
export enum ActivityType {
  // Proposal related
  VIEWED_PROPOSAL = 'VIEWED_PROPOSAL',
  SIGNED_PROPOSAL = 'SIGNED_PROPOSAL',
  SELF_SIGNED_PROPOSAL = 'SELF_SIGNED_PROPOSAL',
  CREATED_PROPOSAL = 'CREATED_PROPOSAL',
  COMMENTED_ON_PROPOSAL = 'COMMENTED_ON_PROPOSAL',
  FIRST_COMMENT_ON_PROPOSAL = 'FIRST_COMMENT_ON_PROPOSAL',
  EDITED_PROPOSAL = 'EDITED_PROPOSAL',
  SHARED_PROPOSAL = 'SHARED_PROPOSAL',
  
  // Poll related
  VIEWED_POLL = 'VIEWED_POLL',
  VOTED_IN_POLL = 'VOTED_IN_POLL',
  CREATED_POLL = 'CREATED_POLL',
  COMMENTED_ON_POLL = 'COMMENTED_ON_POLL',
  SHARED_POLL = 'SHARED_POLL',
  POLL_REACHED_PARTICIPATION = 'POLL_REACHED_PARTICIPATION',
  
  // Election related
  VIEWED_ELECTION = 'VIEWED_ELECTION',
  VOTED_IN_ELECTION = 'VOTED_IN_ELECTION',
  CREATED_ELECTION = 'CREATED_ELECTION',
  NOMINATED_CANDIDATE = 'NOMINATED_CANDIDATE',
  CAMPAIGNED_FOR_CANDIDATE = 'CAMPAIGNED_FOR_CANDIDATE',
  ELECTION_WINNER = 'ELECTION_WINNER',
  PARTICIPATED_IN_ELECTION = 'PARTICIPATED_IN_ELECTION',
  
  // User engagement
  DAILY_VISIT = 'DAILY_VISIT',
  COMPLETED_GOAL = 'COMPLETED_GOAL',
  ACHIEVED_STREAK = 'ACHIEVED_STREAK',
  INVITED_FRIEND = 'INVITED_FRIEND',
  VERIFIED_IDENTITY = 'VERIFIED_IDENTITY',
  COMPLETED_PROFILE = 'COMPLETED_PROFILE',
  
  // General
  COMMENTED = 'COMMENTED',
  EARNED_BADGE = 'EARNED_BADGE',
  LEVEL_UP = 'LEVEL_UP',
  
  // Engagement levels
  MIN_VIEW = 'MIN_VIEW',
  MEDIUM_VIEW = 'MEDIUM_VIEW',
  DEEP_VIEW = 'DEEP_VIEW',
  
  // Special activities
  DETAILED_POLL_COMMENT = 'DETAILED_POLL_COMMENT',
  ELECTION_WITH_MULTIPLE_CANDIDATES = 'ELECTION_WITH_MULTIPLE_CANDIDATES',
  ELECTION_WITH_CUSTOM_TERMS = 'ELECTION_WITH_CUSTOM_TERMS',
  POLL_WITH_MULTIPLE_OPTIONS = 'POLL_WITH_MULTIPLE_OPTIONS',
  POLL_WITH_CUSTOM_OPTIONS = 'POLL_WITH_CUSTOM_OPTIONS',
  RANKED_CHOICE_VOTE = 'RANKED_CHOICE_VOTE',
  SIMPLE_VOTE = 'SIMPLE_VOTE'
}

// Base interface for items with impact score
export interface ImpactScored {
  impactScore: number;
  impactScoreUpdatedAt: Date | null;
  views: Array<{
    id: string;
    userId: string;
    duration: number | null;
    completed: boolean;
    viewedAt: Date;
  }>;
  votes: Array<{
    id: string;
    userId: string;
    createdAt: Date;
    updatedAt: Date;
  }>;
  comments: Array<{
    id: string;
    userId: string;
    content: string;
    createdAt: Date;
    updatedAt: Date;
  }>;
}

// Define any additional types needed for gamification
export interface Proposal extends ImpactScored {
  id: string;
  title: string;
  content: string;
  authorId: string;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED' | 'DELETED';
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date | null;
  signatures: Array<{
    id: string;
    userId: string;
    signedAt: Date;
  }>;
}

export interface Poll extends ImpactScored {
  id: string;
  title: string;
  description: string | null;
  authorId: string;
  status: 'DRAFT' | 'ACTIVE' | 'CLOSED' | 'ARCHIVED';
  visibility: 'PUBLIC' | 'PRIVATE' | 'RESTRICTED';
  allowMultipleChoices: boolean;
  allowCustomOptions: boolean;
  showResults: 'ALWAYS' | 'AFTER_VOTE' | 'AFTER_CLOSE' | 'NEVER';
  endDate: Date | null;
  createdAt: Date;
  updatedAt: Date;
  options: Array<{
    id: string;
    text: string;
    description: string | null;
    imageUrl: string | null;
    voteCount: number;
  }>;
  userVotes: Array<{
    id: string;
    userId: string;
    optionId: string;
    rankedChoice?: number[];
    createdAt: Date;
  }>;
  participationGoal: number | null;
  currentParticipation: number;
}

export interface Election extends ImpactScored {
  id: string;
  title: string;
  description: string | null;
  authorId: string;
  status: 'DRAFT' | 'NOMINATION' | 'VOTING' | 'COUNTING' | 'COMPLETED' | 'CANCELLED';
  type: 'FIRST_PAST_THE_POST' | 'RANKED_CHOICE' | 'MAJORITY' | 'PROPORTIONAL';
  visibility: 'PUBLIC' | 'PRIVATE' | 'RESTRICTED';
  requiresCandidateApproval: boolean;
  allowWriteIns: boolean;
  startDate: Date | null;
  endDate: Date | null;
  nominationDeadline: Date | null;
  createdAt: Date;
  updatedAt: Date;
  candidates: Array<{
    id: string;
    userId: string;
    bio: string | null;
    status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';
    voteCount: number;
    isIncumbent: boolean;
  }>;
  userVotes: Array<{
    id: string;
    userId: string;
    candidateId: string | null;
    writeInName: string | null;
    rankedChoice: string[];
    isWriteIn: boolean;
    createdAt: Date;
  }>;
  voterEligibility: Array<{
    id: string;
    userId: string;
    eligible: boolean;
    reason: string | null;
  }>;
}

export interface User {
  id: string;
  username: string;
  email: string;
  avatarUrl: string | null;
  bio: string | null;
  reputation: number;
  level: number;
  xp: number;
  xpToNextLevel: number;
  badges: Array<{
    id: string;
    type: string;
    tier: 'BRONZE' | 'SILVER' | 'GOLD' | 'PLATINUM' | 'DIAMOND';
    awardedAt: Date;
  }>;
  achievements: Array<{
    id: string;
    type: string;
    title: string;
    description: string;
    achievedAt: Date;
  }>;
  activityFeed: Array<{
    id: string;
    type: string;
    title: string;
    description: string;
    referenceId: string | null;
    referenceType: 'PROPOSAL' | 'POLL' | 'ELECTION' | 'COMMENT' | 'VOTE' | null;
    createdAt: Date;
    metadata: Record<string, unknown> | null;
  }>;
}

// Types for impact score calculations
export interface ImpactScoreResult<T = any> {
  score: number;
  metrics: {
    totalViews: number;
    completedViews: number;
    totalViewDuration: number;
    totalEngagements: number;
    uniqueEngagers: number;
    ageInDays: number;
    recencyFactor: number;
    contentQuality: number;
    engagementRate: number;
  };
  metadata?: T;
}

// Types for view engagement tracking
export interface ViewEngagement {
  id: string;
  userId: string;
  duration: number | null;
  completed: boolean;
  createdAt: Date;
  updatedAt: Date;
}

// Types for voting
export interface Vote {
  id: string;
  userId: string;
  createdAt: Date;
  updatedAt: Date;
  metadata?: Record<string, unknown>;
}

// Types for comments
export interface Comment {
  id: string;
  userId: string;
  content: string;
  createdAt: Date;
  updatedAt: Date;
  metadata?: Record<string, unknown>;
}

// Types for gamification events
export interface GamificationEvent {
  type: string;
  userId: string;
  targetId: string;
  targetType: 'PROPOSAL' | 'POLL' | 'ELECTION' | 'COMMENT' | 'VOTE' | 'USER';
  points: number;
  metadata?: Record<string, unknown>;
  timestamp: Date;
}
