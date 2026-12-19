import { ActivityType } from './gamification.types';

export interface Badge {
  id: string;
  name: string;
  description: string;
  icon: string;
  rarity: 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
  category: 'activity' | 'milestone' | 'achievement' | 'streak';
  criteria: BadgeCriteria[];
  xpReward: number;
  hidden?: boolean;
  metadata?: Record<string, any>;
}

export interface BadgeCriteria {
  type: 'activity' | 'count' | 'streak' | 'combo' | 'custom';
  activityType?: ActivityType;
  count?: number;
  days?: number;
  condition?: (userStats: UserBadgeStats) => boolean;
  description: string;
}

export interface UserBadgeProgress {
  badgeId: string;
  completed: boolean;
  progress: number;
  required: number;
  achievedAt?: Date;
  metadata?: Record<string, any>;
}

export interface UserBadgeStats {
  totalXP: number;
  level: number;
  activityCounts: Record<ActivityType, number>;
  currentStreak: number;
  longestStreak: number;
  lastActivity: Date | null;
  badgesEarned: string[];
  proposalsCreated: number;
  proposalsSigned: number;
  commentsMade: number;
  daysActive: number;
}

// Badge Definitions
export const BADGES: Badge[] = [
  // First Steps
  {
    id: 'first_steps',
    name: 'First Steps',
    description: 'Complete your first activity in demOS',
    icon: '👣',
    rarity: 'common',
    category: 'milestone',
    xpReward: 10,
    criteria: [
      {
        type: 'count',
        count: 1,
        description: 'Complete any activity',
      },
    ],
  },
  
  // Proposal Badges
  {
    id: 'proposal_creator',
    name: 'Idea Generator',
    description: 'Create your first proposal',
    icon: '💡',
    rarity: 'uncommon',
    category: 'activity',
    xpReward: 50,
    criteria: [
      {
        type: 'activity',
        activityType: ActivityType.CREATED_PROPOSAL,
        description: 'Create a proposal',
      },
    ],
  },
  {
    id: 'proposal_supporter',
    name: 'Supporter',
    description: 'Sign your first proposal',
    icon: '✍️',
    rarity: 'common',
    category: 'activity',
    xpReward: 10,
    criteria: [
      {
        type: 'activity',
        activityType: ActivityType.SIGNED_PROPOSAL,
        description: 'Sign a proposal',
      },
    ],
  },
  
  // Engagement Badges
  {
    id: 'active_commenter',
    name: 'Thought Leader',
    description: 'Leave 10 comments on proposals',
    icon: '💬',
    rarity: 'uncommon',
    category: 'milestone',
    xpReward: 30,
    criteria: [
      {
        type: 'count',
        count: 10,
        description: 'Leave 10 comments',
        activityType: ActivityType.COMMENTED,
      },
    ],
  },
  
  // Streak Badges
  {
    id: 'three_day_streak',
    name: 'Consistent Contributor',
    description: 'Be active for 3 days in a row',
    icon: '🔥',
    rarity: 'uncommon',
    category: 'streak',
    xpReward: 20,
    criteria: [
      {
        type: 'streak',
        days: 3,
        description: 'Be active for 3 consecutive days',
      },
    ],
  },
  {
    id: 'seven_day_streak',
    name: 'Dedicated Citizen',
    description: 'Be active for 7 days in a row',
    icon: '🌟',
    rarity: 'rare',
    category: 'streak',
    xpReward: 50,
    criteria: [
      {
        type: 'streak',
        days: 7,
        description: 'Be active for 7 consecutive days',
      },
    ],
  },
  
  // Milestone Badges
  {
    id: 'first_100_xp',
    name: 'Civic Observer',
    description: 'Earn 100 XP',
    icon: '👀',
    rarity: 'common',
    category: 'milestone',
    xpReward: 10,
    criteria: [
      {
        type: 'custom',
        description: 'Reach 100 XP',
        condition: (stats) => stats.totalXP >= 100,
      },
    ],
  },
  {
    id: 'first_500_xp',
    name: 'Active Citizen',
    description: 'Earn 500 XP',
    icon: '🏆',
    rarity: 'uncommon',
    category: 'milestone',
    xpReward: 25,
    criteria: [
      {
        type: 'custom',
        description: 'Reach 500 XP',
        condition: (stats) => stats.totalXP >= 500,
      },
    ],
  },
  
  // Hidden Badges
  {
    id: 'early_adopter',
    name: 'Early Adopter',
    description: 'Joined demOS during beta',
    icon: '🚀',
    rarity: 'legendary',
    category: 'achievement',
    xpReward: 100,
    hidden: true,
    criteria: [
      {
        type: 'custom',
        description: 'Joined during beta period',
        condition: (stats) => {
          const betaEndDate = new Date('2024-12-31');
          return stats.lastActivity ? stats.lastActivity <= betaEndDate : false;
        },
      },
    ],
  },
];

// Helper function to get badge by ID
export function getBadgeById(id: string): Badge | undefined {
  return BADGES.find(badge => badge.id === id);
}

// Helper function to get all badges for a specific category
export function getBadgesByCategory(category: string): Badge[] {
  return BADGES.filter(badge => badge.category === category && !badge.hidden);
}

// Helper function to get all visible badges
export function getVisibleBadges(): Badge[] {
  return BADGES.filter(badge => !badge.hidden);
}

// Helper function to check if a badge's criteria are met
export function checkBadgeCriteria(
  badge: Badge, 
  stats: UserBadgeStats,
  progress: UserBadgeProgress[]
): { completed: boolean; progress: number; required: number } {
  const badgeProgress = progress.find(p => p.badgeId === badge.id);
  
  if (badgeProgress?.completed) {
    return {
      completed: true,
      progress: badgeProgress.progress,
      required: badgeProgress.required,
    };
  }

  let completed = true;
  let currentProgress = 0;
  let required = 1;

  for (const criterion of badge.criteria) {
    switch (criterion.type) {
      case 'activity':
        // For activity-based criteria, check if the activity count meets the requirement
        const activityCount = criterion.activityType 
          ? stats.activityCounts[criterion.activityType] || 0 
          : 0;
        required = criterion.count || 1;
        currentProgress = Math.min(activityCount, required);
        completed = completed && activityCount >= required;
        break;
        
      case 'count':
        // For generic count-based criteria
        required = criterion.count || 1;
        currentProgress = Math.min(
          criterion.activityType 
            ? stats.activityCounts[criterion.activityType] || 0
            : 0,
          required
        );
        completed = completed && currentProgress >= required;
        break;
        
      case 'streak':
        // For streak-based criteria
        required = criterion.days || 1;
        currentProgress = Math.min(stats.currentStreak, required);
        completed = completed && stats.currentStreak >= required;
        break;
        
      case 'custom':
        // For custom condition functions
        completed = completed && (criterion.condition ? criterion.condition(stats) : false);
        currentProgress = completed ? 1 : 0;
        required = 1;
        break;
        
      case 'combo':
        // For combinations of criteria
        // This would be implemented based on specific combo requirements
        break;
    }
  }

  return {
    completed,
    progress: currentProgress,
    required,
  };
}
