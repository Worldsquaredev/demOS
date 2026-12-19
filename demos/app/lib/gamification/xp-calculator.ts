import { ActivityType } from './gamification.types';
import { XP_LEVELS, ACTIVITY_XP_VALUES } from './gamification-utils';

type XPMetadata = {
  duration?: number; // For view-based activities
  voteCount?: number; // For voting activities
  totalVotes?: number; // For poll/engagement metrics
  engagementLevel?: 'minimal' | 'medium' | 'deep';
  isRankedChoice?: boolean;
  optionsCount?: number;
  hasCustomOptions?: boolean;
};

export class XPCalculator {
  /**
   * Calculate XP for an activity based on type and metadata
   */
  static calculateXP(activityType: ActivityType, metadata: XPMetadata = {}): number {
    // Use type assertion to handle any potential missing activity types in the values record
    const baseXP = (ACTIVITY_XP_VALUES as Record<string, number>)[activityType] || 0;
    
    switch (activityType) {
      case 'VIEWED_PROPOSAL':
      case 'VIEWED_POLL':
      case 'VIEWED_ELECTION':
        return this.calculateViewXP(metadata.duration || 0);
        
      case 'VOTED_IN_POLL':
        return this.calculatePollVoteXP(metadata);
        
      case 'VOTED_IN_ELECTION':
        return this.calculateElectionVoteXP(metadata);
        
      case 'CREATED_POLL':
        return this.calculatePollCreationXP(metadata);
        
      case 'CREATED_ELECTION':
        return this.calculateElectionCreationXP(metadata);
        
      case 'COMMENTED':
      case 'COMMENTED_ON_POLL':
        return this.calculateCommentXP(metadata);
        
      default:
        return baseXP;
    }
  }
  
  /**
   * Calculate XP for viewing content based on duration
   */
  private static calculateViewXP(durationMs: number): number {
    if (durationMs >= 120000) return ACTIVITY_XP_VALUES.DEEP_VIEW;
    if (durationMs >= 30000) return ACTIVITY_XP_VALUES.MEDIUM_VIEW;
    if (durationMs >= 5000) return ACTIVITY_XP_VALUES.MIN_VIEW;
    return 0; // No XP for very short views
  }
  
  /**
   * Calculate XP for voting in a poll
   */
  private static calculatePollVoteXP(metadata: XPMetadata): number {
    let xp = ACTIVITY_XP_VALUES.SIGNED_PROPOSAL;
    
    // Bonus for ranked choice voting
    if (metadata.isRankedChoice) {
      xp += 5;
    }
    
    // Bonus for engaging with popular polls
    if ((metadata.totalVotes || 0) >= 100) {
      xp += 5;
    }
    
    return xp;
  }
  
  /**
   * Calculate XP for voting in an election
   */
  private static calculateElectionVoteXP(metadata: XPMetadata): number {
    let xp = ACTIVITY_XP_VALUES.VOTED_IN_ELECTION;
    
    // Bonus for ranked choice voting
    if (metadata.isRankedChoice) {
      xp += 10;
    }
    
    // Bonus for high-turnout elections
    if ((metadata.totalVotes || 0) >= 100) {
      xp += 10;
    }
    
    return xp;
  }
  
  /**
   * Calculate XP for creating a poll
   */
  private static calculatePollCreationXP(metadata: XPMetadata): number {
    let xp = ACTIVITY_XP_VALUES.CREATED_POLL;
    
    // Bonus for polls with many options
    if ((metadata.optionsCount || 0) > 3) {
      xp += 5;
    }
    
    // Bonus for allowing custom options
    if (metadata.hasCustomOptions) {
      xp += 5;
    }
    
    return xp;
  }
  
  /**
   * Calculate XP for creating an election
   */
  private static calculateElectionCreationXP(metadata: XPMetadata): number {
    let xp = ACTIVITY_XP_VALUES.CREATED_ELECTION;
    
    // Bonus for elections with many candidates
    if ((metadata.optionsCount || 0) > 3) {
      xp += 10;
    }
    
    // Bonus for ranked choice elections
    if (metadata.isRankedChoice) {
      xp += 10;
    }
    
    return xp;
  }
  
  /**
   * Calculate XP for comments
   */
  private static calculateCommentXP(metadata: XPMetadata): number {
    let xp = ACTIVITY_XP_VALUES.COMMENTED;
    
    // Bonus for first comment on content
    if ((metadata.voteCount || 0) === 0) {
      xp += 5;
    }
    
    return xp;
  }
  
  /**
   * Calculate the user's level based on their XP
   */
  static calculateLevel(xp: number): number {
    // Find the highest level where the required XP is less than or equal to the user's XP
    for (let level = XP_LEVELS.length - 1; level >= 0; level--) {
      if (xp >= XP_LEVELS[level]) {
        return level + 1; // Levels are 1-based
      }
    }
    return 1; // Default to level 1
  }
  
  /**
   * Calculate XP needed to reach the next level
   */
  static xpToNextLevel(currentXp: number): number {
    const currentLevel = this.calculateLevel(currentXp);
    if (currentLevel >= XP_LEVELS.length) {
      return 0; // Max level reached
    }
    return XP_LEVELS[currentLevel] - currentXp;
  }
  
  /**
   * Calculate the progress percentage to the next level
   */
  static calculateLevelProgress(currentXp: number): number {
    const currentLevel = this.calculateLevel(currentXp);
    if (currentLevel >= XP_LEVELS.length) {
      return 100; // Max level
    }
    
    const currentLevelXp = XP_LEVELS[currentLevel - 1];
    const nextLevelXp = XP_LEVELS[currentLevel];
    const xpInCurrentLevel = currentXp - currentLevelXp;
    const xpNeededForNextLevel = nextLevelXp - currentLevelXp;
    
    return Math.min(100, Math.round((xpInCurrentLevel / xpNeededForNextLevel) * 100));
  }
}

export const xpCalculator = new XPCalculator();
