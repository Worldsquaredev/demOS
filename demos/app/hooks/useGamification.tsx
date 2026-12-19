'use client';

import { useGamification as useGamificationContext } from '@/contexts/GamificationContext';

// Types
export type ActivityType = 'LOGIN' | 'VOTE' | 'CREATE_POLL' | 'COMMENT' | 'DAILY_LOGIN';

export interface UserStats {
  id: string;
  userId: string;
  xp: number;
  level: number;
  streakCount: number;
  lastActivityDate: string;
  leaderboardOptIn?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ActivityLog {
  id: string;
  userId: string;
  type: ActivityType;
  xpEarned: number;
  createdAt: string;
}

export interface Badge {
  id: string;
  name: string;
  description: string;
  imageUrl: string;
  category: string;
  tier: number;
}

export interface UserBadge {
  id: string;
  userId: string;
  badgeId: string;
  createdAt: string;
  isPinned: boolean;
}

export interface UserBadgeWithBadge extends UserBadge {
  badge: Badge;
}

export interface UserGoal {
  id: string;
  userId: string;
  title: string;
  description: string;
  type: string;
  target: number;
  progress: number;
  completed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LeaderboardUser {
  id: string;
  name: string;
  xp: number;
  level: number;
  rank: number;
  image?: string;
}

export interface GamificationContextType {
  stats: UserStats | null;
  activities: ActivityLog[];
  badges: Badge[];
  userBadges: UserBadgeWithBadge[];
  goals: UserGoal[];
  leaderboard: LeaderboardUser[];
  userRank: number;
  loading: boolean;
  loadingActivities: boolean;
  loadingBadges: boolean;
  loadingGoals: boolean;
  loadingLeaderboard: boolean;
  error: Error | null;
  fetchStats: () => Promise<void>;
  fetchActivities: () => Promise<void>;
  fetchBadges: () => Promise<void>;
  fetchGoals: () => Promise<void>;
  fetchLeaderboard: () => Promise<void>;
  awardXp: (request: XpAwardRequest) => Promise<void>;
  logActivity: (activity: ActivityLogRequest) => Promise<void>;
  awardBadge: (badgeId: string) => Promise<void>;
  createGoal: (goal: GoalCreateRequest) => Promise<void>;
  updateGoal: (goalId: string, progress: number) => Promise<void>;
}

interface XpAwardRequest {
  amount: number;
  activityType: ActivityType;
}

interface ActivityLogRequest {
  type: ActivityType;
  xpEarned?: number;
}

interface GoalCreateRequest {
  title: string;
  description: string;
  type: string;
  target: number;
}

/**
 * Thin re-export of the GamificationContext hook for components that
 * import from '@/hooks/useGamification'.
 */
export function useGamification() {
  return useGamificationContext();
}

/**
 * Specialized hooks for specific gamification features
 * These hooks use the main useGamification hook internally
 */

// Hook for user stats (level, XP, etc.)
export function useUserStats() {
  const { stats, loading, error, toggleLeaderboardParticipation } = useGamification();
  return { stats, loading, error, toggleLeaderboardParticipation };
}

// Hook for activities
export function useActivities() {
  const { activities, loadingActivities, error } = useGamification();
  return { activities, loading: loadingActivities, error };
}

// Hook for badges
export function useBadges() {
  const { badges, userBadges, loadingBadges, error, toggleBadgePin } = useGamification();
  return { badges, userBadges, loading: loadingBadges, error, toggleBadgePin };
}

// Hook for goals
export function useGoals() {
  const { goals, loadingGoals, error, createGoal, updateGoal, updateGoalProgress, deleteGoal } = useGamification();
  return { goals, loading: loadingGoals, error, createGoal, updateGoal, updateGoalProgress, deleteGoal };
}

// Hook for leaderboard
export function useLeaderboard() {
  const { leaderboard, userRank, loadingLeaderboard, error } = useGamification();
  return { leaderboard, userRank, loading: loadingLeaderboard, error };
}
