/**
 * This file provides type compatibility for code that was previously importing from @prisma/client
 * It defines all the types and enums that were previously imported from Prisma
 */

// User model
export interface User {
  id: string;
  name?: string | null;
  email?: string | null;
  emailVerified?: Date | null;
  image?: string | null;
  did?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

// Proposal related types
export interface Proposal {
  id: string;
  title: string;
  description?: string | null;
  authorId: string;
  status: ProposalStatus;
  createdAt: Date;
  updatedAt: Date;
}

export enum ProposalStatus {
  DRAFT = 'DRAFT',
  PUBLISHED = 'PUBLISHED',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED'
}

// Poll related types
export interface Poll {
  id: string;
  title: string;
  description?: string | null;
  type: PollType;
  status: PollStatus;
  createdAt: Date;
  updatedAt: Date;
  createdById: string;
  startDate?: Date | null;
  endDate?: Date | null;
}

export interface PollOption {
  id: string;
  pollId: string;
  text: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface PollVote {
  id: string;
  pollId: string;
  optionId: string;
  userId: string;
  createdAt: Date;
}

export enum PollType {
  SINGLE_CHOICE = 'SINGLE_CHOICE',
  MULTIPLE_CHOICE = 'MULTIPLE_CHOICE',
  RANKED_CHOICE = 'RANKED_CHOICE'
}

export enum PollStatus {
  DRAFT = 'DRAFT',
  ACTIVE = 'ACTIVE',
  CLOSED = 'CLOSED'
}

// Identity verification types
export enum VerificationStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED'
}

export enum DocumentType {
  PASSPORT = 'PASSPORT',
  DRIVERS_LICENSE = 'DRIVERS_LICENSE',
  ID_CARD = 'ID_CARD',
  OTHER = 'OTHER'
}

// Gamification related types
export enum ActivityType {
  PROPOSAL_CREATED = 'PROPOSAL_CREATED',
  PROPOSAL_COMMENTED = 'PROPOSAL_COMMENTED',
  POLL_CREATED = 'POLL_CREATED',
  POLL_VOTED = 'POLL_VOTED',
  DAILY_LOGIN = 'DAILY_LOGIN',
  PROFILE_COMPLETED = 'PROFILE_COMPLETED',
  IDENTITY_VERIFIED = 'IDENTITY_VERIFIED'
}

export interface Badge {
  id: string;
  name: string;
  description: string;
  type: BadgeType;
  tier: BadgeTier;
  imageUrl?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface UserBadge {
  id: string;
  userId: string;
  badgeId: string;
  earnedAt: Date;
}

export enum BadgeType {
  PARTICIPATION = 'PARTICIPATION',
  ACHIEVEMENT = 'ACHIEVEMENT',
  SPECIAL = 'SPECIAL'
}

export enum BadgeTier {
  BRONZE = 'BRONZE',
  SILVER = 'SILVER',
  GOLD = 'GOLD',
  PLATINUM = 'PLATINUM'
}

export interface UserGoal {
  id: string;
  userId: string;
  goalId: string;
  progress: number;
  completed: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type PrismaUserGoal = UserGoal;

// Role types
export enum UserRole {
  USER = 'USER',
  ADMIN = 'ADMIN',
  MODERATOR = 'MODERATOR'
}

// Initiative type
export interface Initiative {
  id: string;
  title: string;
  description: string;
  createdAt: Date;
  updatedAt: Date;
}

// PrismaClient mock for compatibility
export class PrismaClient {
  constructor() {
    console.warn('PrismaClient is deprecated. Using HybridStorage instead.');
  }
}
