'use client';

import React, { createContext, useContext, useEffect, useCallback, useState, ReactNode } from 'react';
import { useSession } from 'next-auth/react';
import { toast } from 'sonner';
import { LevelUpModal } from '@/components/gamification/LevelUpModal';

// Define ActivityType as a string union type for better compatibility
export type ActivityType = 'VOTE' | 'COMMENT' | 'CREATE_POLL' | 'SHARE' | 'COMPLETED_GOAL' | 'DAILY_LOGIN' | 'DAILY_VISIT' | 'CREATED_PROPOSAL' | 'SIGNED_PROPOSAL' | 'COMMENTED';

// Define our types here to ensure consistency
export interface UserStats {
  id: string;
  userId: string;
  xp: number;
  level: number;
  streakCount: number;
  lastActivityDate: string;
  createdAt: string;
  updatedAt: string;
  // Extended properties needed by components
  leaderboardOptIn?: boolean;
  activitiesCount?: number;
  xpToNextLevel?: number;
  levelTitle?: string;
  progressToNextLevel?: number;
  totalXp?: number;
  currentStreak?: number;
  longestStreak?: number;
  activitiesCompleted?: number;
  badgesEarned?: number;
  goalsCompleted?: number;
  lastActive?: string;
  joinedAt?: string;
  username?: string;
  recentBadges?: Array<{
    id: string;
    name: string;
    description: string;
    imageUrl?: string;
    earnedAt: Date;
  }>;
}

export interface ActivityLog {
  id: string;
  userId: string;
  type: ActivityType;
  xpEarned: number;
  createdAt: string;
  metadata?: Record<string, any>;
  // Optional fields present on API-returned activities
  activityType?: string;
  description?: string;
  badge?: { name: string };
}

export interface Badge {
  id: string;
  name: string;
  description: string;
  imageUrl: string; // Using imageUrl consistently
  category: string;
  tier: number;
  xpReward?: number;
  requirements?: string;
}

export interface UserBadgeWithBadge {
  id: string;
  userId: string;
  badgeId: string;
  createdAt: string;
  isPinned: boolean;
  badge: Badge;
  earnedAt?: string;
}

export interface UserGoal {
  id: string;
  userId: string;
  title: string;
  description: string;
  type: string;
  target: number; // Using target consistently
  progress: number; // Using progress consistently
  completed: boolean;
  createdAt: string;
  updatedAt: string;
  xpReward?: number;
  completedAt?: string;
  deadline?: string;
}

export interface LeaderboardUser {
  id: string;
  name: string; // Using name consistently
  xp: number;
  level: number;
  rank: number;
  avatar?: string;
  image?: string; // Used by leaderboard component
  userId?: string; // For backward compatibility
  username?: string; // For backward compatibility
  totalXp?: number; // For backward compatibility
}

// Mutations return no result when there is no authenticated user.
type MutationResult = { success: boolean } | undefined;

// Define the context type with all required properties and methods
export interface GamificationContextType {
  // Core gamification functions
  addXP: (activityType: ActivityType, metadata?: Record<string, any>) => Promise<void>;
  showLevelUp: (level: number, levelTitle: string, rewards?: any) => void;
  showAchievement: (badge: { name: string; description: string; image?: string }) => void;

  // User stats
  stats: UserStats | null;
  loadingStats: boolean;
  refreshStats: () => Promise<void>;
  toggleLeaderboardParticipation: (optIn: boolean) => Promise<void>;

  // Activities
  activities: ActivityLog[];
  loadingActivities: boolean;
  refreshActivities: () => Promise<void>;
  logActivity: (activity: { type: ActivityType; xpEarned?: number }) => Promise<MutationResult>;

  // Badges
  badges: Badge[];
  userBadges: UserBadgeWithBadge[];
  loadingBadges: boolean;
  refreshBadges: () => Promise<void>;
  awardBadge: (badgeId: string) => Promise<{ success: boolean; alreadyAwarded?: boolean } | undefined>;
  toggleBadgePin: (userBadgeId: string) => Promise<MutationResult>;
  getBadgeTier: (badge: Badge) => string;

  // Goals
  goals: UserGoal[];
  loadingGoals: boolean;
  refreshGoals: () => Promise<void>;
  createGoal: (title: string, target: number, type: string) => Promise<{ success: boolean; goal?: UserGoal } | undefined>;
  updateGoal: (goalId: string, updates: Partial<UserGoal>) => Promise<MutationResult>;
  deleteGoal: (goalId: string) => Promise<MutationResult>;
  updateGoalProgress: (goalId: string, progress: number) => Promise<MutationResult>;

  // Leaderboard
  leaderboard: LeaderboardUser[];
  userRank: number | null;
  loadingLeaderboard: boolean;
  refreshLeaderboard: () => Promise<void>;

  // Utility functions
  formatNumber: (num: number) => string;
  getLevelTitle: (level: number) => string;
  getLevelProgress: () => { current: number; total: number; percentage: number };
  updateStreak: () => Promise<MutationResult>;
  getCurrentStreak: () => number;
  
  // General loading state
  loading: boolean;
  error: Error | null;
  
  // Refresh all data
  refreshAll: () => Promise<void>;
}

const GamificationContext = createContext<GamificationContextType | undefined>(undefined);

export function GamificationProvider({ children }: { children: React.ReactNode }) {
  const { data: session } = useSession();
  
  // We'll implement our own addXP function instead of using the imported one
  
  // Initialize state for all the data properties components expect
  const [stats, setStats] = React.useState<UserStats | null>(null);
  const [activities, setActivities] = React.useState<ActivityLog[]>([]);
  const [badges, setBadges] = React.useState<Badge[]>([]);
  const [userBadges, setUserBadges] = React.useState<UserBadgeWithBadge[]>([]);
  const [goals, setGoals] = React.useState<UserGoal[]>([]);
  const [leaderboard, setLeaderboard] = React.useState<LeaderboardUser[]>([]);
  const [userRank, setUserRank] = React.useState<number>(0);
  
  // Loading states
  const [loading, setLoading] = React.useState<boolean>(true);
  const [loadingActivities, setLoadingActivities] = React.useState<boolean>(true);
  const [loadingBadges, setLoadingBadges] = React.useState<boolean>(true);
  const [loadingGoals, setLoadingGoals] = React.useState<boolean>(true);
  const [loadingLeaderboard, setLoadingLeaderboard] = React.useState<boolean>(true);
  const [error, setError] = React.useState<Error | null>(null);
  
  const [levelUpData, setLevelUpData] = React.useState<{
    isOpen: boolean;
    level: number;
    levelTitle: string;
    rewards?: any;
  }>({
    isOpen: false,
    level: 0,
    levelTitle: '',
  });

  // Show level up modal
  const showLevelUp = useCallback((level: number, levelTitle: string, rewards?: any) => {
    setLevelUpData({
      isOpen: true,
      level,
      levelTitle,
      rewards,
    });
    
    // Play level up sound
    if (typeof window !== 'undefined') {
      const audio = new Audio('/sounds/level-up.mp3');
      audio.volume = 0.5;
      audio.play().catch(() => {});
    }
  }, []);

  // Show achievement toast
  const showAchievement = useCallback((badge: { name: string; description: string; image?: string }) => {
    toast.success(
      <div className="flex items-start gap-3">
        <div className="flex-shrink-0 h-10 w-10 rounded-full bg-gradient-to-br from-yellow-100 to-yellow-300 flex items-center justify-center">
          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-yellow-700">
            <path d="M15 3c.5 3.5 1.5 6 4 8 3 2.5 3 5.5 1 8"></path>
            <path d="M9 18c-2.5-2.5-3-5-2-8 -1.5-3-4-5-5-5"></path>
            <path d="M12 3c-1.5 3-1 5.5-1 8"></path>
            <path d="M15 21c3.5-0.5 6-1.5 8-4 2.5-3 2.5-5.5 0-9"></path>
            <path d="M6 15c-2.5 2.5-3 5-2 8 1.5 3 4 5 5 5"></path>
            <path d="M12 15c0 3 0.5 5.5 3 8"></path>
            <circle cx="12" cy="12" r="1"></circle>
          </svg>
        </div>
        <div>
          <p className="font-medium">Achievement Unlocked!</p>
          <p className="text-sm text-muted-foreground">{badge.name}</p>
        </div>
      </div>,
      {
        duration: 5000,
        position: 'top-center',
      }
    );
    
    // Play achievement sound
    if (typeof window !== 'undefined') {
      const audio = new Audio('/sounds/achievement.mp3');
      audio.volume = 0.5;
      audio.play().catch(() => {});
    }
  }, []);

  // Add XP for an activity
  const addXP = useCallback(async (activityType: ActivityType, metadata?: Record<string, any>): Promise<void> => {
    if (!session?.user?.id) return;
    
    try {
      // Mock XP calculation based on activity type
      const xpValues: Record<ActivityType, number> = {
        'VOTE': 5,
        'COMMENT': 10,
        'CREATE_POLL': 15,
        'SHARE': 10,
        'COMPLETED_GOAL': 25,
        'DAILY_LOGIN': 10,
        'DAILY_VISIT': 5,
        'CREATED_PROPOSAL': 20,
        'SIGNED_PROPOSAL': 10,
        'COMMENTED': 10
      };
      
      const xpEarned = xpValues[activityType] || 5;
      
      // TODO: Replace with actual API call
      await new Promise(resolve => setTimeout(resolve, 300));
      
      // Log the activity
      const newActivity = {
        id: `activity-${Date.now()}`,
        userId: session.user.id,
        type: activityType,
        xpEarned,
        createdAt: new Date().toISOString()
      };
      
      setActivities(prev => [newActivity as ActivityLog, ...prev]);
      
      // Update stats
      setStats(prev => {
        if (!prev) return null;
        
        const newXp = prev.xp + xpEarned;
        const currentLevel = prev.level;
        const xpForNextLevel = (currentLevel + 1) * 100;
        
        // Check for level up
        if (newXp >= xpForNextLevel) {
          const newLevel = currentLevel + 1;
          const levelTitle = getLevelTitle(newLevel);
          
          // Show level up modal
          showLevelUp(newLevel, levelTitle, { xp: xpEarned });
          
          return {
            ...prev,
            level: newLevel,
            xp: newXp
          };
        }
        
        return {
          ...prev,
          xp: newXp
        };
      });
    } catch (error) {
      console.error('Error adding XP:', error);
      // Don't show error to user for XP-related issues
    }
  }, [session?.user?.id, showLevelUp]);

  // Helper function to get level title
  const getLevelTitle = (level: number): string => {
    const titles: Record<number, string> = {
      0: 'New Citizen',
      5: 'Active Citizen',
      10: 'Engaged Citizen',
      15: 'Community Leader',
      20: 'Civic Champion',
      25: 'Democracy Advocate',
      30: 'Policy Influencer',
      35: 'Governance Expert',
      40: 'Civic Visionary',
      45: 'Democracy Luminary',
      50: 'Master Civic Leader',
    };

    // Find the highest level title that's less than or equal to the user's level
    const levels = Object.keys(titles)
      .map(Number)
      .sort((a, b) => b - a);
    
    for (const lvl of levels) {
      if (level >= lvl) {
        return titles[lvl];
      }
    }
    
    return 'New Citizen';
  };

  // Utility functions
  const formatNumber = (num: number): string => num.toLocaleString();
  
  const getBadgeTier = (badge: Badge): string => {
    const tiers = ['Bronze', 'Silver', 'Gold', 'Platinum'];
    return tiers[badge.tier - 1] || 'Unknown';
  };
  
  // Fetch user stats
  const fetchStats = useCallback(async () => {
    if (!session?.user?.id) return;
    
    setLoading(true);
    try {
      // TODO: Replace with actual API call
      // const response = await fetch(`/api/gamification/stats?userId=${session.user.id}`);
      // const data = await response.json();
      // setStats(data);
      
      // For now, use mock data
      await new Promise(resolve => setTimeout(resolve, 500));
      setStats({
        id: session.user.id,
        userId: session.user.id,
        xp: 1250,
        level: 5,
        streakCount: 3,
        lastActivityDate: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
    } catch (error) {
      console.error('Error fetching stats:', error);
      setError(error instanceof Error ? error : new Error('Failed to fetch stats'));
    } finally {
      setLoading(false);
    }
  }, [session?.user?.id]);
  
  // Fetch activities
  const fetchActivities = useCallback(async () => {
    if (!session?.user?.id) return;
    
    setLoadingActivities(true);
    try {
      // TODO: Replace with actual API call
      // For now, use mock data
      await new Promise(resolve => setTimeout(resolve, 500));
      setActivities([
        {
          id: 'activity-1',
          userId: session.user.id,
          type: 'VOTE',
          xpEarned: 10,
          createdAt: new Date(Date.now() - 3600000).toISOString() // 1 hour ago
        },
        {
          id: 'activity-2',
          userId: session.user.id,
          type: 'COMMENT',
          xpEarned: 15,
          createdAt: new Date(Date.now() - 86400000).toISOString() // 1 day ago
        }
      ]);
    } catch (error) {
      console.error('Error fetching activities:', error);
      setError(error instanceof Error ? error : new Error('Failed to fetch activities'));
    } finally {
      setLoadingActivities(false);
    }
  }, [session?.user?.id]);
  
  // Fetch badges
  const fetchBadges = useCallback(async () => {
    if (!session?.user?.id) return;
    
    setLoadingBadges(true);
    try {
      // TODO: Replace with actual API call
      // For now, use mock data
      await new Promise(resolve => setTimeout(resolve, 500));
      setBadges([
        {
          id: 'badge-1',
          name: 'First Vote',
          description: 'Cast your first vote',
          imageUrl: '/badges/first-vote.png',
          category: 'voting',
          tier: 1
        },
        {
          id: 'badge-2',
          name: 'Poll Creator',
          description: 'Create your first poll',
          imageUrl: '/badges/poll-creator.png',
          category: 'creation',
          tier: 1
        }
      ]);
      
      setUserBadges([
        {
          id: 'user-badge-1',
          userId: session.user.id,
          badgeId: 'badge-1',
          createdAt: new Date(Date.now() - 172800000).toISOString(), // 2 days ago
          isPinned: false,
          badge: {
            id: 'badge-1',
            name: 'First Vote',
            description: 'Cast your first vote',
            imageUrl: '/badges/first-vote.png',
            category: 'voting',
            tier: 1
          }
        }
      ]);
    } catch (error) {
      console.error('Error fetching badges:', error);
      setError(error instanceof Error ? error : new Error('Failed to fetch badges'));
    } finally {
      setLoadingBadges(false);
    }
  }, [session?.user?.id]);
  
  // Fetch goals
  const fetchGoals = useCallback(async () => {
    if (!session?.user?.id) return;
    
    setLoadingGoals(true);
    try {
      // TODO: Replace with actual API call
      // For now, use mock data
      await new Promise(resolve => setTimeout(resolve, 500));
      setGoals([
        {
          id: 'goal-1',
          userId: session.user.id,
          title: 'Vote on 10 polls',
          description: 'Cast your vote on 10 different polls',
          type: 'voting',
          target: 10,
          progress: 3,
          completed: false,
          createdAt: new Date(Date.now() - 604800000).toISOString(), // 1 week ago
          updatedAt: new Date(Date.now() - 86400000).toISOString() // 1 day ago
        },
        {
          id: 'goal-2',
          userId: session.user.id,
          title: 'Create 3 polls',
          description: 'Create 3 polls for the community',
          type: 'creation',
          target: 3,
          progress: 1,
          completed: false,
          createdAt: new Date(Date.now() - 604800000).toISOString(), // 1 week ago
          updatedAt: new Date(Date.now() - 172800000).toISOString() // 2 days ago
        }
      ]);
    } catch (error) {
      console.error('Error fetching goals:', error);
      setError(error instanceof Error ? error : new Error('Failed to fetch goals'));
    } finally {
      setLoadingGoals(false);
    }
  }, [session?.user?.id]);
  
  // Fetch leaderboard
  const fetchLeaderboard = useCallback(async () => {
    setLoadingLeaderboard(true);
    try {
      // TODO: Replace with actual API call
      // For now, use mock data
      await new Promise(resolve => setTimeout(resolve, 500));
      setLeaderboard([
        {
          id: 'user-1',
          name: 'Alice',
          xp: 2500,
          level: 10,
          rank: 1
        },
        {
          id: 'user-2',
          name: 'Bob',
          xp: 2200,
          level: 9,
          rank: 2
        },
        {
          id: session?.user?.id || 'current-user',
          name: session?.user?.name || 'You',
          xp: 1250,
          level: 5,
          rank: 3
        }
      ]);
      
      setUserRank(3);
    } catch (error) {
      console.error('Error fetching leaderboard:', error);
      setError(error instanceof Error ? error : new Error('Failed to fetch leaderboard'));
    } finally {
      setLoadingLeaderboard(false);
    }
  }, [session?.user?.id, session?.user?.name]);
  
  // Log activity
  const logActivity = useCallback(async (activity: { type: ActivityType; xpEarned?: number }) => {
    if (!session?.user?.id) return;
    
    try {
      // TODO: Replace with actual API call
      await new Promise(resolve => setTimeout(resolve, 300));
      
      // Add to activities list
      const newActivity = {
        id: `activity-${Date.now()}`,
        userId: session.user.id,
        type: activity.type,
        xpEarned: activity.xpEarned || 10,
        createdAt: new Date().toISOString()
      };
      
      setActivities(prev => [newActivity, ...prev]);
      
      return { success: true };
    } catch (error) {
      console.error('Error logging activity:', error);
      setError(error instanceof Error ? error : new Error('Failed to log activity'));
      return { success: false };
    }
  }, [session?.user?.id]);
  
  // Award badge
  const awardBadge = useCallback(async (badgeId: string) => {
    if (!session?.user?.id) return;
    
    try {
      // TODO: Replace with actual API call
      await new Promise(resolve => setTimeout(resolve, 300));
      
      // Find the badge
      const badge = badges.find(b => b.id === badgeId);
      if (!badge) throw new Error('Badge not found');
      
      // Check if user already has this badge
      const hasBadge = userBadges.some(ub => ub.badgeId === badgeId);
      if (hasBadge) return { success: true, alreadyAwarded: true };
      
      // Add badge to user badges
      const newUserBadge = {
        id: `user-badge-${Date.now()}`,
        userId: session.user.id,
        badgeId,
        createdAt: new Date().toISOString(),
        isPinned: false,
        badge
      };
      
      setUserBadges(prev => [...prev, newUserBadge]);
      
      // Show achievement toast
      showAchievement(badge);
      
      return { success: true };
    } catch (error) {
      console.error('Error awarding badge:', error);
      setError(error instanceof Error ? error : new Error('Failed to award badge'));
      return { success: false };
    }
  }, [badges, session?.user?.id, showAchievement, userBadges]);
  
  // Toggle badge pin
  const toggleBadgePin = useCallback(async (userBadgeId: string) => {
    if (!session?.user?.id) return;
    
    try {
      // TODO: Replace with actual API call
      await new Promise(resolve => setTimeout(resolve, 300));
      
      setUserBadges(prev => 
        prev.map(ub => 
          ub.id === userBadgeId ? { ...ub, isPinned: !ub.isPinned } : ub
        )
      );
      
      return { success: true };
    } catch (error) {
      console.error('Error toggling badge pin:', error);
      setError(error instanceof Error ? error : new Error('Failed to toggle badge pin'));
      return { success: false };
    }
  }, [session?.user?.id]);
  
  // Create goal
  const createGoal = useCallback(async (title: string, target: number, type: string) => {
    if (!session?.user?.id) return;
    
    try {
      // TODO: Replace with actual API call
      await new Promise(resolve => setTimeout(resolve, 300));
      
      const newGoal = {
        id: `goal-${Date.now()}`,
        userId: session.user.id,
        title,
        description: title,
        type,
        target,
        progress: 0,
        completed: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      
      setGoals(prev => [...prev, newGoal]);
      
      return { success: true, goal: newGoal };
    } catch (error) {
      console.error('Error creating goal:', error);
      setError(error instanceof Error ? error : new Error('Failed to create goal'));
      return { success: false };
    }
  }, [session?.user?.id]);
  
  // Update goal
  const updateGoal = useCallback(async (goalId: string, updates: Partial<UserGoal>) => {
    if (!session?.user?.id) return;
    try {
      // TODO: Replace with actual API call
      await new Promise(resolve => setTimeout(resolve, 300));

      setGoals(prev => prev.map(g => {
        if (g.id !== goalId) return g;
        const next: UserGoal = {
          ...g,
          ...updates,
          // Normalize common alias fields if accidentally provided
          target: (updates as any).targetValue ?? updates.target ?? g.target,
          progress: (updates as any).currentValue ?? updates.progress ?? g.progress,
          completed: (updates as any).isCompleted ?? updates.completed ?? g.completed,
          updatedAt: new Date().toISOString(),
        };
        // Map deadline aliases
        const expiresAt = (updates as any).expiresAt;
        if (expiresAt !== undefined) {
          (next as any).deadline = expiresAt instanceof Date ? expiresAt.toISOString() : expiresAt;
        }
        return next;
      }));
      return { success: true };
    } catch (error) {
      console.error('Error updating goal:', error);
      setError(error instanceof Error ? error : new Error('Failed to update goal'));
      return { success: false };
    }
  }, [session?.user?.id]);

  // Update goal progress
  const updateGoalProgress = useCallback(async (goalId: string, progress: number) => {
    if (!session?.user?.id) return;
    
    try {
      // TODO: Replace with actual API call
      await new Promise(resolve => setTimeout(resolve, 300));
      
      setGoals(prev => prev.map(goal => {
        if (goal.id === goalId) {
          const newProgress = Math.min(goal.target, progress);
          const completed = newProgress >= goal.target;
          
          // If goal was just completed, award XP
          if (completed && !goal.completed) {
            // Award XP for completing goal (could be done through API)
            addXP('COMPLETED_GOAL', { goalId, goalTitle: goal.title });
          }
          
          return {
            ...goal,
            progress: newProgress,
            completed,
            updatedAt: new Date().toISOString()
          };
        }
        return goal;
      }));
      
      return { success: true };
    } catch (error) {
      console.error('Error updating goal:', error);
      setError(error instanceof Error ? error : new Error('Failed to update goal'));
      return { success: false };
    }
  }, [addXP, session?.user?.id]);
  
  // Delete goal
  const deleteGoal = useCallback(async (goalId: string) => {
    if (!session?.user?.id) return;
    
    try {
      // TODO: Replace with actual API call
      await new Promise(resolve => setTimeout(resolve, 300));
      
      setGoals(prev => prev.filter(goal => goal.id !== goalId));
      
      return { success: true };
    } catch (error) {
      console.error('Error deleting goal:', error);
      setError(error instanceof Error ? error : new Error('Failed to delete goal'));
      return { success: false };
    }
  }, [session?.user?.id]);
  
  // Get level progress
  const getLevelProgress = useCallback(() => {
    if (!stats) return { current: 0, total: 100, percentage: 0 };
    
    const currentLevel = stats.level;
    const xpForCurrentLevel = currentLevel * 100;
    const xpForNextLevel = (currentLevel + 1) * 100;
    const xpNeeded = xpForNextLevel - xpForCurrentLevel;
    const xpProgress = stats.xp - xpForCurrentLevel;
    const percentage = Math.min(100, Math.max(0, (xpProgress / xpNeeded) * 100));
    
    return {
      current: xpProgress,
      total: xpNeeded,
      percentage
    };
  }, [stats]);
  
  // Update streak
  const updateStreak = useCallback(async () => {
    if (!session?.user?.id || !stats) return;
    
    try {
      // TODO: Replace with actual API call
      await new Promise(resolve => setTimeout(resolve, 300));
      
      setStats(prev => {
        if (!prev) return null;
        return {
          ...prev,
          streakCount: prev.streakCount + 1,
          lastActivityDate: new Date().toISOString()
        };
      });
      
      return { success: true };
    } catch (error) {
      console.error('Error updating streak:', error);
      setError(error instanceof Error ? error : new Error('Failed to update streak'));
      return { success: false };
    }
  }, [session?.user?.id, stats]);
  
  // Toggle leaderboard participation (opt in/out of public ranking)
  const toggleLeaderboardParticipation = useCallback(async (optIn: boolean) => {
    if (!session?.user?.id) return;

    try {
      const response = await fetch('/api/gamification/xp', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ optIn }),
      });
      if (!response.ok) {
        throw new Error('Failed to update leaderboard preference');
      }
      setStats(prev => prev ? { ...prev, leaderboardOptIn: optIn } : prev);
    } catch (error) {
      console.error('Error toggling leaderboard participation:', error);
      setError(error instanceof Error ? error : new Error('Failed to update leaderboard preference'));
    }
  }, [session?.user?.id]);

  // Get current streak
  const getCurrentStreak = useCallback(() => {
    return stats?.streakCount || 0;
  }, [stats]);
  
  // Refresh all data
  const refreshAll = useCallback(async () => {
    setLoading(true);
    setLoadingActivities(true);
    setLoadingBadges(true);
    setLoadingGoals(true);
    setLoadingLeaderboard(true);
    
    await Promise.all([
      fetchStats(),
      fetchActivities(),
      fetchBadges(),
      fetchGoals(),
      fetchLeaderboard()
    ]);
  }, [fetchActivities, fetchBadges, fetchGoals, fetchLeaderboard, fetchStats]);
  
  // Load initial data
  useEffect(() => {
    if (session?.user?.id) {
      refreshAll();
    }
  }, [refreshAll, session?.user?.id]);
  
  return (
    <GamificationContext.Provider value={{
      // Core gamification functions
      addXP,
      showLevelUp,
      showAchievement,
      
      // Data properties
      stats,
      activities,
      badges,
      userBadges,
      goals,
      leaderboard,
      userRank,
      
      // Loading states
      loading,
      loadingActivities,
      loadingBadges,
      loadingGoals,
      loadingLeaderboard,
      error,
      
      // Utility functions
      formatNumber,
      getBadgeTier,
      
      // Additional functions
      refreshAll,
      loadingStats: loading,
      refreshStats: fetchStats,
      toggleLeaderboardParticipation,
      refreshActivities: fetchActivities,
      refreshBadges: fetchBadges,
      refreshGoals: fetchGoals,
      refreshLeaderboard: fetchLeaderboard,
      getLevelTitle,
      logActivity,
      awardBadge,
      toggleBadgePin,
      createGoal,
      updateGoal,
      updateGoalProgress,
      deleteGoal,
      getLevelProgress,
      updateStreak,
      getCurrentStreak
    }}>
      {children}
      
      {/* Level Up Modal */}
      <LevelUpModal
        isOpen={levelUpData.isOpen}
        onClose={() => setLevelUpData(prev => ({ ...prev, isOpen: false }))}
        newLevel={levelUpData.level}
        levelTitle={levelUpData.levelTitle}
        rewards={levelUpData.rewards}
      />
    </GamificationContext.Provider>
  );
}

export function useGamification() {
  const context = useContext(GamificationContext);
  if (!context) {
    throw new Error('useGamification must be used within a GamificationProvider');
  }
  return context;
}

// Hook to track user activity and award XP
export function useActivityTracking() {
  const { addXP } = useGamification();
  const { data: session } = useSession();
  
  // Track page views
  const trackPageView = useCallback(async () => {
    if (!session?.user?.id) return;
    
    // Only award XP once per day for visiting the site
    const lastVisit = localStorage.getItem('lastVisit');
    const today = new Date().toDateString();
    
    if (lastVisit !== today) {
      await addXP('DAILY_VISIT');
      localStorage.setItem('lastVisit', today);
    }
  }, [session?.user?.id, addXP]);
  
  // Track proposal creation
  const trackProposalCreated = useCallback(async (proposalId: string, proposalTitle: string) => {
    if (!session?.user?.id) return;
    
    // Check if this is the user's first proposal
    const userStats = JSON.parse(localStorage.getItem('userStats') || '{}');
    const isFirstProposal = !userStats.hasCreatedProposal;
    
    await addXP('CREATED_PROPOSAL', { 
      proposalId, 
      proposalTitle,
      isFirstProposal 
    });
    
    // Update local storage
    if (isFirstProposal) {
      localStorage.setItem('userStats', JSON.stringify({
        ...userStats,
        hasCreatedProposal: true
      }));
    }
  }, [session?.user?.id, addXP]);
  
  // Track proposal signing
  const trackProposalSigned = useCallback(async (proposalId: string, proposalTitle: string) => {
    if (!session?.user?.id) return;
    
    await addXP('SIGNED_PROPOSAL', { 
      proposalId, 
      proposalTitle 
    });
  }, [session?.user?.id, addXP]);
  
  // Track comment
  const trackComment = useCallback(async (proposalId: string, proposalTitle: string) => {
    if (!session?.user?.id) return;
    
    // Simple rate limiting - one comment per 5 minutes
    const lastCommentTime = parseInt(localStorage.getItem('lastCommentTime') || '0', 10);
    const now = Date.now();
    
    if (now - lastCommentTime > 5 * 60 * 1000) { // 5 minutes
      await addXP('COMMENTED', { 
        proposalId, 
        proposalTitle 
      });
      
      localStorage.setItem('lastCommentTime', now.toString());
    }
  }, [session?.user?.id, addXP]);
  
  return {
    trackPageView,
    trackProposalCreated,
    trackProposalSigned,
    trackComment,
  };
}
