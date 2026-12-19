// Import ActivityType from gamification.types to ensure consistency
import { ActivityType } from './gamification.types';
export { ActivityType };

// XP required for each level (cumulative)
// Levels 1-10: Quick early progression (100-200 XP per level)
// Levels 11-25: Steady progression (250-500 XP per level)
// Levels 26-40: Advanced progression (600-1000 XP per level)
// Levels 41-50: Elite progression (1200-2000 XP per level)
export const XP_LEVELS = [
  0,       // Level 1 (starting point)
  100,     // Level 2 (100 XP)
  250,     // Level 3 (150 XP)
  450,     // Level 4 (200 XP)
  700,     // Level 5 (250 XP)
  1000,    // Level 6 (300 XP)
  1350,    // Level 7 (350 XP)
  1750,    // Level 8 (400 XP)
  2200,    // Level 9 (450 XP)
  2700,    // Level 10 (500 XP)
  3250,    // Level 11 (550 XP)
  3850,    // Level 12 (600 XP)
  4500,    // Level 13 (650 XP)
  5200,    // Level 14 (700 XP)
  5950,    // Level 15 (750 XP)
  6750,    // Level 16 (800 XP)
  7600,    // Level 17 (850 XP)
  8500,    // Level 18 (900 XP)
  9450,    // Level 19 (950 XP)
  10450,   // Level 20 (1000 XP)
  11500,   // Level 21 (1050 XP)
  12600,   // Level 22 (1100 XP)
  13750,   // Level 23 (1150 XP)
  14950,   // Level 24 (1200 XP)
  16200,   // Level 25 (1250 XP)
  17500,   // Level 26 (1300 XP)
  18850,   // Level 27 (1350 XP)
  20250,   // Level 28 (1400 XP)
  21700,   // Level 29 (1450 XP)
  23200,   // Level 30 (1500 XP)
  24750,   // Level 31 (1550 XP)
  26350,   // Level 32 (1600 XP)
  28000,   // Level 33 (1650 XP)
  29700,   // Level 34 (1700 XP)
  31450,   // Level 35 (1750 XP)
  33250,   // Level 36 (1800 XP)
  35100,   // Level 37 (1850 XP)
  37000,   // Level 38 (1900 XP)
  38950,   // Level 39 (1950 XP)
  40950,   // Level 40 (2000 XP)
  43000,   // Level 41 (2050 XP)
  45100,   // Level 42 (2100 XP)
  47250,   // Level 43 (2150 XP)
  49450,   // Level 44 (2200 XP)
  51700,   // Level 45 (2250 XP)
  54000,   // Level 46 (2300 XP)
  56350,   // Level 47 (2350 XP)
  58750,   // Level 48 (2400 XP)
  61200,   // Level 49 (2450 XP)
  63700    // Level 50 (2500 XP)
] as const;

// Define the maximum level (0-based index)
export const MAX_LEVEL = XP_LEVELS.length - 1;

// XP values for different activities
export const ACTIVITY_XP_VALUES = {
  // Core activities (aligned with plan)
  SIGNED_PROPOSAL: 10,          // Signing a proposal (matches plan)
  CREATED_PROPOSAL: 50,         // Creating a proposal (matches plan)
  COMMENTED: 15,                // Commenting on a proposal (matches plan)
  DAILY_VISIT: 5,               // Daily visit (matches plan)
  
  // Engagement activities
  FIRST_COMMENT_ON_PROPOSAL: 30, // First comment on a specific proposal (encourages engagement)
  EDITED_PROPOSAL: 20,          // Editing a proposal (slightly more than commenting)
  SHARED_PROPOSAL: 15,          // Sharing a proposal (encourages virality)
  VIEWED_PROPOSAL: 5,           // Viewing a proposal (with sufficient engagement)
  MIN_VIEW: 10,                 // Minimal engagement view (5+ seconds)
  MEDIUM_VIEW: 25,              // Medium engagement view (30+ seconds)
  DEEP_VIEW: 50,                // Deep engagement view (2+ minutes)
  
  // Poll activities
  CREATED_POLL: 40,             // Creating a poll (encourages engagement)
  VOTED_IN_POLL: 15,           // Voting in a poll (encourages participation)
  COMMENTED_ON_POLL: 20,        // Commenting on a poll (encourages discussion)
  SHARED_POLL: 10,              // Sharing a poll (increases reach)
  POLL_REACHED_PARTICIPATION: 25, // When a poll reaches its participation goal
  
  // Election activities
  CREATED_ELECTION: 75,         // Creating an election (higher complexity than polls)
  NOMINATED_CANDIDATE: 30,     // Being nominated as a candidate (encourages participation)
  VOTED_IN_ELECTION: 25,        // Voting in an election (encourages civic engagement)
  CAMPAIGNED_FOR_CANDIDATE: 40, // Campaigning for a candidate (encourages active participation)
  ELECTION_WINNER: 100,         // Winning an election (significant achievement)
  PARTICIPATED_IN_ELECTION: 15, // Participating in an election (voted or was a candidate)
  
  // Achievement activities
  COMPLETED_GOAL: 40,           // Completing a goal (encourages goal setting)
  ACHIEVED_STREAK: 25,          // Achieving a streak (7-day: 25, 30-day: 50, 90-day: 100)
  INVITED_FRIEND: 50,           // Inviting a friend (encourages growth)
  VERIFIED_IDENTITY: 30,         // Verifying identity (increases trust)
  COMPLETED_PROFILE: 25,         // Completing profile (improves data quality)
  FIRST_PROPOSAL: 75,           // Bonus for first proposal (encourages creation)
  EARNED_BADGE: 20,             // Earning a badge (recognition)
  COMMUNITY_LEADER: 150,        // Becoming a community leader (significant achievement)
  
  // System activities
  LEVEL_UP: 0,                  // Leveling up (no XP, just notification)
  
  // Streak freeze activities
  STREAK_FREEZE_USED: 0,         // No XP for using a freeze (already a benefit)
  STREAK_FREEZE_PURCHASED: -100, // XP cost for purchasing a freeze (handled separately)
  STREAK_FREEZE_SLOT_AWARDED: 0, // No XP for getting a new slot (already a benefit)
  
  // Engagement bonuses
  DAILY_STREAK_BONUS: 10,        // Bonus for maintaining daily streak
  WEEKLY_ACTIVITY_BONUS: 50,     // Bonus for weekly engagement
  MONTHLY_ACTIVITY_BONUS: 150,   // Bonus for monthly engagement
  QUARTERLY_DEDICATION: 500      // Bonus for 90-day streak
};

// Level titles based on user level
export const LEVEL_TITLES: Record<number, string> = {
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
  50: 'Master Civic Leader'
};

// Get level title for a given level
export function getLevelTitle(level: number): string {
  // Find the highest level title that's less than or equal to the user's level
  const levels = Object.keys(LEVEL_TITLES)
    .map(Number)
    .sort((a, b) => b - a);
  
  for (const lvl of levels) {
    if (level >= lvl) {
      return LEVEL_TITLES[lvl as keyof typeof LEVEL_TITLES];
    }
  }
  
  return 'New Citizen';
}

// Calculate the total XP needed to reach a specific level
export function getXpForLevel(level: number): number {
  if (level <= 0) return 0;
  if (level > MAX_LEVEL) return XP_LEVELS[MAX_LEVEL];
  return XP_LEVELS[level - 1];
}

// Format XP with commas for display
export function formatXP(xp: number): string {
  return xp.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

// Get the next milestone (level or streak) for a user
export function getNextMilestone(level: number, currentStreak: number): { type: 'level' | 'streak'; value: number; xpReward: number } | null {
  const nextLevel = Math.min(level + 1, MAX_LEVEL);
  const xpToNextLevel = getXpForLevel(nextLevel);
  
  if (level >= MAX_LEVEL) {
    const nextStreakMilestone = Math.ceil((currentStreak + 1) / 5) * 5;
    return {
      type: 'streak' as const,
      value: nextStreakMilestone,
      xpReward: nextStreakMilestone * 5 // 5 XP per day in the streak
    };
  }
  
  // Calculate XP to next level
  const xpForCurrentLevel = getXpForLevel(level);
  const xpNeededForNextLevel = xpToNextLevel - xpForCurrentLevel;
  
  // Return level milestone
  return {
    type: 'level' as const,
    value: nextLevel,
    xpReward: xpNeededForNextLevel
  };
}

// Get the progress percentage to the next level
export function getLevelProgressPercentage(currentXp: number, currentLevel: number): number {
  if (currentLevel >= MAX_LEVEL) return 100;
  
  const currentLevelXp = currentLevel > 0 ? XP_LEVELS[currentLevel - 1] : 0;
  const nextLevelXp = XP_LEVELS[currentLevel];
  const xpInCurrentLevel = currentXp - currentLevelXp;
  const xpNeededForNextLevel = nextLevelXp - currentLevelXp;
  
  return Math.min(Math.round((xpInCurrentLevel / xpNeededForNextLevel) * 100), 100);
}
