// Local replacements for @prisma/client types (prisma is being removed).
export type ActivityType =
  | 'VIEWED_PROPOSAL'
  | 'SIGNED_PROPOSAL'
  | 'CREATED_PROPOSAL'
  | 'COMMENTED_ON_PROPOSAL'
  | 'FIRST_COMMENT_ON_PROPOSAL'
  | 'EDITED_PROPOSAL'
  | 'SHARED_PROPOSAL'
  | 'DAILY_VISIT'
  | 'COMPLETED_GOAL'
  | 'ACHIEVED_STREAK'
  | 'INVITED_FRIEND'
  | 'VERIFIED_IDENTITY'
  | 'COMPLETED_PROFILE'
  | 'COMMENTED'
  | 'EARNED_BADGE'
  | 'LEVEL_UP';

export interface Badge {
  id: string;
  name: string;
  description: string;
  imageUrl?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface UserBadge {
  id: string;
  userId: string;
  badgeId: string;
  earnedAt?: Date;
  pinned?: boolean;
}

interface PrismaUserGoal {
  id: string;
  userId: string;
  title: string;
  description?: string | null;
  target: number;
  current?: number;
  targetDate?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface UserStats {
  id: string;
  userId: string;
  xp: number;
  level: number;
  currentStreak: number;
  longestStreak: number;
  lastActivityAt: Date | null;
  badgesEarned: number;
  activitiesCount: number;
  goalsCompleted: number;
  achievementsUnlocked: number;
  rank: number | null;
  leaderboardPosition: number | null;
  nextLevelXp: number;
  progressToNextLevel: number;
  recentBadges?: Array<{
    id: string;
    name: string;
    description: string;
    imageUrl?: string;
    earnedAt: Date;
  }>;
  recentActivities?: Array<{
    id: string;
    type: ActivityType;
    description: string;
    xpEarned: number;
    createdAt: Date;
  }>;
}

export interface ActivityLog {
  id: string;
  userId: string;
  type: ActivityType;
  description: string;
  xpEarned: number;
  metadata: Record<string, any>;
  createdAt: Date;
  updatedAt: Date;
  badge?: {
    id: string;
    name: string;
    imageUrl?: string;
  };
}

export interface BadgeWithUserInfo extends Badge {
  earned: boolean;
  earnedAt?: Date;
  pinned?: boolean;
}

export interface UserBadgeWithBadge extends UserBadge {
  badge: Badge;
}

export interface UserGoal extends PrismaUserGoal {
  progress: number;
  completed: boolean;
  completionPercentage: number;
}

export interface LeaderboardUser {
  id: string;
  name: string | null;
  image: string | null;
  xp: number;
  level: number;
  rank: number;
  badgesCount: number;
  isCurrentUser: boolean;
}

export interface LeaderboardResponse {
  leaderboard: LeaderboardUser[];
  userRank: number | null;
  totalUsers: number;
}

export interface XpAwardRequest {
  amount: number;
  source: string;
  metadata?: Record<string, any>;
}

export interface ActivityLogRequest {
  type: ActivityType;
  description?: string;
  metadata?: Record<string, any>;
}

export interface BadgeAwardRequest {
  badgeId: string;
  userId: string;
}

export interface GoalCreateRequest {
  title: string;
  description?: string;
  target: number;
  current?: number;
  targetDate?: Date | null;
}

export interface GoalUpdateRequest {
  progress?: number;
  completed?: boolean;
  title?: string;
  description?: string | null;
  target?: number;
  targetDate?: Date | null;
}

export interface UserProfile {
  id: string;
  name: string | null;
  email: string | null;
  image: string | null;
  stats: {
    level: number;
    xp: number;
    rank: number | null;
    badgesCount: number;
    streak: number;
  };
  recentBadges: Array<{
    id: string;
    name: string;
    description: string;
    imageUrl?: string;
    earnedAt: Date;
  }>;
  recentActivities: Array<{
    id: string;
    type: string;
    description: string;
    xpEarned: number;
    createdAt: Date;
  }>;
}
