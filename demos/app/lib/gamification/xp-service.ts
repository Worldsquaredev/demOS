import { userStorage, activityLogStorage } from '../hybrid-storage-user';
import { ActivityType } from './gamification.types';
import { ACTIVITY_XP_VALUES, XP_LEVELS } from './gamification-utils';
import { streakFreezeService } from './streak-freeze.service';
import { XPCalculator } from './xp-calculator';

class XPService {
  // Award XP for an activity and update user's level
  async awardXP(userId: string, activityType: ActivityType | string, metadata: Record<string, any> = {}) {
    try {
      const now = new Date();
      // Lazily create — under SIWE there is no registration-time user row
      const user = await userStorage.ensure(userId);
      if (!user) {
        throw new Error(`User with ID ${userId} not found`);
      }
      
      // Calculate base XP for the activity
      let xpEarned = this.getBaseXP(activityType, metadata);
      const bonusActivities: Array<{type: string, xp: number, message?: string}> = [];
      
      // Calculate streak and check if we need to use a streak freeze
      const { currentStreak, longestStreak, usedFreeze } = await this.calculateStreakWithFreeze(
        user.lastActivityDate ? new Date(user.lastActivityDate) : null,
        user.currentStreak || 0,
        user.longestStreak || 0,
        userId,
        user.timezone
      );
      
      // Add streak bonuses if applicable
      if (currentStreak > 0) {
        // Check for streak milestone bonuses (every 7 days)
        if (currentStreak % 7 === 0) {
          const streakBonus = ACTIVITY_XP_VALUES.DAILY_STREAK_BONUS * Math.floor(currentStreak / 7);
          xpEarned += streakBonus;
          bonusActivities.push({ type: 'DAILY_STREAK_BONUS', xp: streakBonus });
          
          // Update last streak bonus date
          await userStorage.update(userId, { lastStreakBonusDate: now.toISOString() });
        }
        
        // Check for weekly activity bonus (every 7 days)
        if (this.isNewWeek(now, user.lastWeeklyBonusDate ? new Date(user.lastWeeklyBonusDate) : null)) {
          const weeklyBonus = ACTIVITY_XP_VALUES.WEEKLY_ACTIVITY_BONUS;
          xpEarned += weeklyBonus;
          bonusActivities.push({ type: 'WEEKLY_ACTIVITY_BONUS', xp: weeklyBonus });
          
          // Update last weekly bonus date
          await userStorage.update(userId, { lastWeeklyBonusDate: now.toISOString() });
        }
        
        // Check for monthly activity bonus (every 30 days)
        if (this.isNewMonth(now, user.lastMonthlyBonusDate ? new Date(user.lastMonthlyBonusDate) : null)) {
          const monthlyBonus = ACTIVITY_XP_VALUES.MONTHLY_ACTIVITY_BONUS;
          xpEarned += monthlyBonus;
          bonusActivities.push({ type: 'MONTHLY_ACTIVITY_BONUS', xp: monthlyBonus });
          
          // Update last monthly bonus date
          await userStorage.update(userId, { lastMonthlyBonusDate: now.toISOString() });
        }
        
        // Check for quarterly dedication bonus (90 days)
        if (currentStreak >= 90 && currentStreak % 90 === 0) {
          const quarterlyBonus = ACTIVITY_XP_VALUES.QUARTERLY_DEDICATION;
          xpEarned += quarterlyBonus;
          bonusActivities.push({ 
            type: 'QUARTERLY_DEDICATION', 
            xp: quarterlyBonus 
          });
        }
      }
      
      // Ensure we have a valid XP value
      const currentXP = typeof user.xp === 'number' ? user.xp : 0;
      const currentLevel = typeof user.level === 'number' ? user.level : 0;

      const newXp = currentXP + xpEarned;
      const newLevel = this.calculateLevel(newXp);
      
      // Create activity log
      await activityLogStorage.create({
        userId,
        activityType: activityType as any,
        xpEarned,
        description: this.getActivityDescription(activityType, metadata),
        metadata,
      });

      // Update user's XP, streak, and level (increments → read-modify-write)
      const updateData: any = {
        xp: currentXP + xpEarned,
        level: newLevel,
        lastActivityDate: now.toISOString(),
        currentStreak,
        longestStreak: Math.max(user.longestStreak || 0, currentStreak),
        totalActivities: (user.totalActivities || 0) + 1,
        lastStreakBonusDate: bonusActivities.some(a => a.type === 'DAILY_STREAK_BONUS') ? now.toISOString() : undefined,
        lastWeeklyBonusDate: bonusActivities.some(a => a.type === 'WEEKLY_ACTIVITY_BONUS') ? now.toISOString() : undefined,
        lastMonthlyBonusDate: bonusActivities.some(a => a.type === 'MONTHLY_ACTIVITY_BONUS') ? now.toISOString() : undefined,
      };

      // If we used a freeze, update the lastFreezeUsedAt
      if (usedFreeze) {
        updateData.lastFreezeUsedAt = now.toISOString();
      }
      Object.keys(updateData).forEach(k => updateData[k] === undefined && delete updateData[k]);

      const updatedUser = await userStorage.update(userId, updateData);
      
      // Check if user should get an additional streak freeze slot based on level
      if (newLevel > user.level) {
        const slotResult = await streakFreezeService.checkForAdditionalSlot(userId, newLevel);
        if (slotResult.awarded) {
          bonusActivities.push({
            type: 'STREAK_FREEZE_SLOT_AWARDED',
            xp: 0,
            message: slotResult.message
          });
        }
      }

      // Log all bonus activities
      for (const bonus of bonusActivities) {
        await activityLogStorage.create({
          userId,
          activityType: bonus.type as any,
          xpEarned: bonus.xp,
          description: this.getActivityDescription(bonus.type as any),
          metadata: { bonusType: bonus.type },
        });
      }
      
      // Return the updated user data and XP earned
      return {
        user: updatedUser,
        xpEarned,
        bonuses: bonusActivities,
        levelUp: newLevel > currentLevel
      };
    } catch (error) {
      console.error('Error in awardXP:', error);
      throw error;
    }
  }

  // Get base XP for an activity type
  private getBaseXP(activityType: ActivityType | string, metadata: Record<string, any> = {}): number {
    // For backward compatibility, delegate to the new XP calculator
    return XPCalculator.calculateXP(activityType as any, metadata);
  }

  // Calculate user level based on XP
  calculateLevel(xp: number): number {
    for (let level = 0; level < XP_LEVELS.length; level++) {
      if (xp < XP_LEVELS[level]) {
        return level;
      }
    }
    return XP_LEVELS.length; // Max level
  }

  // Calculate XP needed for next level
  getXpForNextLevel(currentXp: number): number {
    const currentLevel = this.calculateLevel(currentXp);
    return currentLevel < XP_LEVELS.length ? XP_LEVELS[currentLevel] - currentXp : 0;
  }

  // Calculate progress to next level (0-100)
  getProgressToNextLevel(currentXp: number): number {
    const currentLevel = this.calculateLevel(currentXp);
    
    if (currentLevel >= XP_LEVELS.length) {
      return 100; // Max level
    }
    
    const currentLevelXp = currentLevel > 0 ? XP_LEVELS[currentLevel - 1] : 0;
    const nextLevelXp = XP_LEVELS[currentLevel];
    const xpInCurrentLevel = currentXp - currentLevelXp;
    const xpNeededForNextLevel = nextLevelXp - currentLevelXp;
    
    return Math.min(Math.round((xpInCurrentLevel / xpNeededForNextLevel) * 100), 100);
  }

  // Helper to check if two dates are the same day
  private isSameDay(date1: Date, date2: Date): boolean {
    return (
      date1.getFullYear() === date2.getFullYear() &&
      date1.getMonth() === date2.getMonth() &&
      date1.getDate() === date2.getDate()
    );
  }

  // Helper to check if a new week has started since last bonus
  private isNewWeek(now: Date, lastBonusDate: Date | null): boolean {
    if (!lastBonusDate) return true;
    
    // Set both dates to start of day
    const nowStart = new Date(now);
    nowStart.setHours(0, 0, 0, 0);
    
    const lastStart = new Date(lastBonusDate);
    lastStart.setHours(0, 0, 0, 0);
    
    // Calculate difference in days
    const diffTime = Math.abs(nowStart.getTime() - lastStart.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    
    return diffDays >= 7;
  }

  // Helper to check if a new month has started since last bonus
  private isNewMonth(now: Date, lastBonusDate: Date | null): boolean {
    if (!lastBonusDate) return true;
    
    // Set both dates to start of day
    const nowStart = new Date(now);
    nowStart.setHours(0, 0, 0, 0);
    
    const lastStart = new Date(lastBonusDate);
    lastStart.setHours(0, 0, 0, 0);
    
    // Calculate difference in days
    const diffTime = Math.abs(nowStart.getTime() - lastStart.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    
    return diffDays >= 30 || 
      now.getMonth() !== lastBonusDate.getMonth() || 
      now.getFullYear() !== lastBonusDate.getFullYear();
  }

  // Calculate streak with freeze consideration
  private async calculateStreakWithFreeze(
    lastActivityDate: Date | null,
    currentStreak: number,
    longestStreak: number,
    userId: string,
    timezone: string = 'UTC'
  ): Promise<{ currentStreak: number; longestStreak: number; usedFreeze: boolean }> {
    const now = new Date();
    let usedFreeze = false;
    
    // If no previous activity, start a new streak
    if (!lastActivityDate) {
      return { currentStreak: 1, longestStreak: Math.max(1, longestStreak), usedFreeze };
    }
    
    // Convert dates to user's timezone
    const lastActivityDay = this.convertToTimeZone(lastActivityDate, timezone);
    const todayStart = this.convertToTimeZone(now, timezone);
    
    // Reset hours to start of day for comparison
    lastActivityDay.setHours(0, 0, 0, 0);
    todayStart.setHours(0, 0, 0, 0);
    
    // If same day, maintain streak
    if (this.isSameDay(lastActivityDay, todayStart)) {
      return { currentStreak, longestStreak, usedFreeze };
    }
    
    const daysSinceLastActivity = this.getDaysBetweenDates(lastActivityDay, todayStart);
    
    // If last activity was yesterday, increment streak
    if (daysSinceLastActivity === 1) {
      const newStreak = currentStreak + 1;
      return {
        currentStreak: newStreak,
        longestStreak: Math.max(newStreak, longestStreak),
        usedFreeze
      };
    }
    
    // If more than one day but less than 3 days have passed, check for streak freeze
    if (daysSinceLastActivity <= 3) {
      // Check if user has available freezes
      const user = await userStorage.get(userId);

      if (user && user.freezeCount && user.freezeCount > 0) {
        // Use a streak freeze
        await userStorage.update(userId, { freezeCount: user.freezeCount - 1 });
        
        usedFreeze = true;
        const newStreak = currentStreak + 1;
        return {
          currentStreak: newStreak,
          longestStreak: Math.max(newStreak, longestStreak),
          usedFreeze
        };
      }
    }
    
    // If more than one day has passed and no freeze used, reset streak
    return { currentStreak: 1, longestStreak: Math.max(longestStreak, currentStreak), usedFreeze };
  }
  
  // Calculate streak based on last activity, considering timezone
  private calculateStreak(
    lastActivityDate: Date | null,
    currentStreak: number,
    longestStreak: number,
    timezone: string = 'UTC'
  ): { currentStreak: number; longestStreak: number } {
    const now = new Date();
    
    // If no last activity, start a new streak
    if (!lastActivityDate) {
      return { currentStreak: 1, longestStreak: Math.max(1, longestStreak) };
    }
    
    // Convert dates to user's timezone for day comparison
    const lastActivityInTz = this.convertToTimeZone(lastActivityDate, timezone);
    const nowInTz = this.convertToTimeZone(now, timezone);
    
    // Get start of day in user's timezone
    const todayStart = new Date(nowInTz);
    todayStart.setHours(0, 0, 0, 0);
    
    const lastActivityDay = new Date(lastActivityInTz);
    lastActivityDay.setHours(0, 0, 0, 0);
    
    // If already logged in today, don't increment
    if (this.isSameDayInTimeZone(now, lastActivityDate, timezone)) {
      return { currentStreak, longestStreak };
    }
    
    // Calculate days since last activity in user's timezone
    const daysSinceLastActivity = this.getDaysBetweenDates(lastActivityDay, todayStart);
    
    // If last activity was yesterday, increment streak
    if (daysSinceLastActivity === 1) {
      const newStreak = currentStreak + 1;
      return {
        currentStreak: newStreak,
        longestStreak: Math.max(newStreak, longestStreak)
      };
    }
    
    // If more than one day has passed, reset streak
    return { currentStreak: 1, longestStreak: Math.max(longestStreak, currentStreak) };
  }
  
  /**
   * Convert a date to a specific timezone
   */
  private convertToTimeZone(date: Date, timeZone: string): Date {
    return new Date(
      date.toLocaleString('en-US', {
        timeZone,
        timeZoneName: 'short'
      })
    );
  }
  
  /**
   * Check if two dates are the same day in a specific timezone
   */
  private isSameDayInTimeZone(date1: Date, date2: Date, timeZone: string): boolean {
    const options: Intl.DateTimeFormatOptions = {
      timeZone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric'
    };
    
    const date1Str = date1.toLocaleDateString('en-US', options);
    const date2Str = date2.toLocaleDateString('en-US', options);
    
    return date1Str === date2Str;
  }
  
  /**
   * Get the number of days between two dates in a timezone-aware way
   */
  private getDaysBetweenDates(date1: Date, date2: Date): number {
    // Normalize both dates to start of day in their local time
    const d1 = new Date(date1);
    d1.setHours(0, 0, 0, 0);
    
    const d2 = new Date(date2);
    d2.setHours(0, 0, 0, 0);
    
    // Calculate difference in days
    const diffTime = Math.abs(d2.getTime() - d1.getTime());
    return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  }

  // Get activity description for logging
  private getActivityDescription(activityType: ActivityType | string, metadata: Record<string, any> = {}): string {
    const descriptions: Record<string, string> = {
      // Core activities
      SIGNED_PROPOSAL: `Signed proposal: ${metadata.proposalTitle || 'Unknown'}`,
      CREATED_PROPOSAL: `Created proposal: ${metadata.proposalTitle || 'New Proposal'}`,
      COMMENTED: metadata?.isFirstComment 
        ? 'Left first comment on a proposal' 
        : 'Left a comment',
      DAILY_VISIT: 'Daily visit',
      
      // Engagement activities
      VIEWED_PROPOSAL: metadata?.completed 
        ? 'Read a proposal' 
        : 'Viewed a proposal',
      FIRST_COMMENT_ON_PROPOSAL: 'Left first comment on a proposal',
      EDITED_PROPOSAL: 'Edited a proposal',
      SHARED_PROPOSAL: `Shared proposal: ${metadata.proposalTitle || 'Unknown'}`,
      
      // Achievement activities
      COMPLETED_GOAL: `Completed goal: ${metadata.goalTitle || 'Personal Goal'}`,
      ACHIEVED_STREAK: `Achieved ${metadata.streakDays || 0}-day streak`,
      INVITED_FRIEND: 'Invited a friend',
      VERIFIED_IDENTITY: 'Verified identity',
      COMPLETED_PROFILE: 'Completed profile',
      
      // Poll and election activities
      CREATED_POLL: 'Created a poll',
      VOTED_IN_POLL: 'Voted in a poll',
      VIEWED_POLL: 'Viewed a poll',
      CREATED_ELECTION: 'Created an election',
      VOTED_IN_ELECTION: 'Voted in an election',
      VIEWED_ELECTION: 'Viewed an election',
      
      // View engagement levels
      MIN_VIEW: 'Minimally viewed content',
      MEDIUM_VIEW: 'Moderately viewed content',
      DEEP_VIEW: 'Thoroughly viewed content',
      
      // Bonus activities
      DAILY_STREAK_BONUS: 'Daily streak bonus',
      WEEKLY_ACTIVITY_BONUS: 'Weekly activity bonus',
      MONTHLY_ACTIVITY_BONUS: 'Monthly activity bonus',
      QUARTERLY_DEDICATION: 'Quarterly dedication bonus',
      STREAK_FREEZE_USED: 'Streak freeze used',
      STREAK_FREEZE_SLOT_AWARDED: 'Streak freeze slot awarded',
      
      // Comment activities
      COMMENTED_ON_POLL: 'Commented on a poll',
      COMMENTED_ON_ELECTION: 'Commented on an election'
    };
    
    return descriptions[activityType] || 'Completed an activity';
  }
}

export const xpService = new XPService();
