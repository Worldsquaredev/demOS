/**
 * Calculate the XP needed to reach a specific level
 * @param level The target level
 * @returns XP needed to reach the specified level
 */
export function getXpForLevel(level: number): number {
  // Simple formula: 1000 XP per level
  return level * 1000;
}

/**
 * Calculate the current level based on XP
 * @param xp The user's current XP
 * @returns The current level
 */
export function getLevelFromXp(xp: number): number {
  // Level = floor(xp / 1000) + 1
  return Math.floor(xp / 1000) + 1;
}

/**
 * Calculate the progress to the next level (0-100)
 * @param xp The user's current XP
 * @returns Progress percentage to the next level
 */
export function getProgressToNextLevel(xp: number): number {
  const currentLevel = getLevelFromXp(xp);
  const currentLevelXp = (currentLevel - 1) * 1000;
  const nextLevelXp = currentLevel * 1000;
  const xpInCurrentLevel = xp - currentLevelXp;
  const xpNeededForNextLevel = nextLevelXp - currentLevelXp;
  
  return Math.min(100, Math.round((xpInCurrentLevel / xpNeededForNextLevel) * 100));
}

/**
 * Format a number with commas as thousand separators
 * @param num The number to format
 * @returns Formatted number string
 */
export function formatNumber(num: number): string {
  return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/**
 * Get the XP reward for a specific activity type
 * @param activityType The type of activity
 * @returns XP reward amount
 */
export function getXpReward(activityType: string): number {
  const rewards: Record<string, number> = {
    SIGNED_PROPOSAL: 50,
    CREATED_PROPOSAL: 100,
    COMMENTED: 20,
    DAILY_VISIT: 10,
    COMPLETED_GOAL: 50, // Base XP, can be overridden by metadata
    ACHIEVED_STREAK: 25, // Base XP, can be overridden by metadata
    INVITED_FRIEND: 50,
    SHARED_PROPOSAL: 25,
    VERIFIED_IDENTITY: 100,
    COMPLETED_PROFILE: 50,
  };

  return rewards[activityType] || 10; // Default to 10 XP for unknown activities
}

/**
 * Get a human-readable description for an activity
 * @param activityType The type of activity
 * @param metadata Additional metadata about the activity
 * @returns Human-readable description
 */
export function getActivityDescription(activityType: string, metadata: Record<string, any> = {}): string {
  switch (activityType) {
    case 'SIGNED_PROPOSAL':
      return `Signed proposal "${metadata?.proposalTitle || 'a proposal'}"`;
    case 'CREATED_PROPOSAL':
      return `Created a new proposal "${metadata?.proposalTitle || ''}"`;
    case 'COMMENTED':
      return `Commented on "${metadata?.proposalTitle || 'a discussion'}"`;
    case 'DAILY_VISIT':
      return 'Daily visit';
    case 'COMPLETED_GOAL':
      return `Completed goal: ${metadata?.goalTitle || 'A personal goal'}`;
    case 'ACHIEVED_STREAK':
      return `Achieved a ${metadata?.days || 0}-day streak!`;
    case 'INVITED_FRIEND':
      return 'Invited a friend to join';
    case 'SHARED_PROPOSAL':
      return `Shared proposal "${metadata?.proposalTitle || ''}"`;
    case 'VERIFIED_IDENTITY':
      return 'Verified identity';
    case 'COMPLETED_PROFILE':
      return 'Completed profile setup';
    default:
      return 'Completed an activity';
  }
}

/**
 * Get an icon for an activity type
 * @param activityType The type of activity
 * @returns Emoji icon
 */
export function getActivityIcon(activityType: string): string {
  switch (activityType) {
    case 'SIGNED_PROPOSAL':
      return '✅';
    case 'CREATED_PROPOSAL':
      return '✨';
    case 'COMMENTED':
      return '💬';
    case 'DAILY_VISIT':
      return '📅';
    case 'COMPLETED_GOAL':
      return '🏆';
    case 'ACHIEVED_STREAK':
      return '🔥';
    case 'INVITED_FRIEND':
      return '👥';
    case 'SHARED_PROPOSAL':
      return '📤';
    case 'VERIFIED_IDENTITY':
      return '🆔';
    case 'COMPLETED_PROFILE':
      return '👤';
    default:
      return '📝';
  }
}

/**
 * Get a color for a badge type
 * @param badgeType The type of badge
 * @returns Tailwind color classes
 */
export function getBadgeColor(badgeType: string): string {
  switch (badgeType) {
    case 'BRONZE':
      return 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200';
    case 'SILVER':
      return 'bg-gray-100 text-gray-800 dark:bg-gray-800/30 dark:text-gray-200';
    case 'GOLD':
      return 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-200';
    case 'PLATINUM':
      return 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-200';
    case 'DIAMOND':
      return 'bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-200';
    default:
      return 'bg-gray-100 text-gray-800 dark:bg-gray-800/30 dark:text-gray-200';
  }
}

/**
 * Get the next milestone for a streak
 * @param currentStreak The current streak count
 * @returns The next milestone and the days needed to reach it
 */
export function getNextStreakMilestone(currentStreak: number): { milestone: number; daysNeeded: number } {
  const milestones = [3, 7, 14, 30, 60, 90, 180, 365];
  
  for (const milestone of milestones) {
    if (currentStreak < milestone) {
      return { milestone, daysNeeded: milestone - currentStreak };
    }
  }
  
  // If all milestones are reached, look for the next multiple of 365
  const nextMilestone = Math.ceil((currentStreak + 1) / 365) * 365;
  return { 
    milestone: nextMilestone, 
    daysNeeded: nextMilestone - currentStreak 
  };
}
