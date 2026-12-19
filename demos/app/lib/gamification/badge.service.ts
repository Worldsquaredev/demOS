import { badgeAwardStorage, userStorage, activityLogStorage } from '../hybrid-storage-user';
import hybridStorage from '../hybrid-storage';
import { v4 as uuidv4 } from 'uuid';
import { BADGE_DEFINITIONS, Badge, BadgeAward, BadgeType } from './badge.types';

export class BadgeService {
  private static instance: BadgeService;

  private constructor() {}

  public static getInstance(): BadgeService {
    if (!BadgeService.instance) {
      BadgeService.instance = new BadgeService();
    }
    return BadgeService.instance;
  }

  /**
   * Check if a user has earned any new badges based on their recent activity
   */
  public async checkForNewBadges(userId: string, action: string, count?: number): Promise<BadgeAward[]> {
    const earnedBadges: BadgeAward[] = [];
    const userBadges = await this.getUserBadges(userId);
    const unlockedBadgeTypes = new Set(userBadges.map(b => b.type));

    // Check each badge definition to see if it's been earned
    for (const [badgeType, definition] of Object.entries(BADGE_DEFINITIONS)) {
      // Skip already earned badges
      if (unlockedBadgeTypes.has(badgeType as BadgeType)) continue;

      // Check if this badge is related to the current action
      if (definition.criteria.action === action) {
        // For count-based badges, check if we've reached the threshold
        if (count !== undefined && count >= definition.criteria.count) {
          const badgeAward = await this.awardBadge(userId, badgeType as BadgeType);
          if (badgeAward) {
            earnedBadges.push(badgeAward);
          }
        }
      }
    }

    return earnedBadges;
  }

  /**
   * Award a specific badge to a user
   */
  public async awardBadge(userId: string, badgeType: BadgeType): Promise<BadgeAward | null> {
    const definition = BADGE_DEFINITIONS[badgeType];
    if (!definition) return null;

    try {
      // Check if user already has this badge
      const existingBadge = await badgeAwardStorage.getForUserAndBadge(userId, badgeType);
      if (existingBadge) return null;

      const id = uuidv4();
      const badgeAward = {
        id, userId, type: badgeType,
        xpEarned: definition.xpReward,
        awardedAt: new Date().toISOString(),
      };
      await badgeAwardStorage.put(id, badgeAward);

      return {
        badgeId: id,
        type: badgeType,
        awardedAt: new Date(badgeAward.awardedAt),
        xpEarned: badgeAward.xpEarned,
      };
    } catch (error) {
      console.error(`Error awarding badge ${badgeType} to user ${userId}:`, error);
      return null;
    }
  }

  /**
   * Get all badges for a user with their progress
   */
  public async getUserBadges(userId: string): Promise<Badge[]> {
    try {
      // Get user's badge awards
      const userAwards = await badgeAwardStorage.getForUser(userId);

      // Get user stats for progress calculation
      const userStats = await this.getUserStats(userId);

      // Create Badge objects for all possible badges
      const badges: Badge[] = [];
      
      for (const [badgeType, definition] of Object.entries(BADGE_DEFINITIONS)) {
        const award = userAwards.find(a => a.type === badgeType);
        
        // Calculate progress for this badge
        let progress = 0;
        const criteria = definition.criteria;
        
        if (award) {
          // Already earned
          progress = 100;
        } else {
          // Calculate progress based on user stats
          const statValue = userStats[criteria.action] || 0;
          progress = Math.min(100, Math.round((statValue / criteria.count) * 100));
        }

        badges.push({
          id: award?.id || `${badgeType}-${userId}`,
          type: badgeType as BadgeType,
          tier: definition.tier,
          title: definition.title,
          description: definition.description,
          icon: definition.icon,
          xpReward: definition.xpReward,
          criteria: definition.criteria,
          unlockedAt: award?.awardedAt ? new Date(award.awardedAt) : undefined,
          meta: definition.meta,
          progress,
        });
      }

      // Sort badges by tier and then by progress
      return badges.sort((a, b) => {
        // First sort by tier (PLATINUM > GOLD > SILVER > BRONZE)
        const tierDiff = (b.tier ? 4 - ['BRONZE', 'SILVER', 'GOLD', 'PLATINUM'].indexOf(b.tier) : 0) - 
                        (a.tier ? 4 - ['BRONZE', 'SILVER', 'GOLD', 'PLATINUM'].indexOf(a.tier) : 0);
        
        if (tierDiff !== 0) return tierDiff;
        
        // Then sort by progress (highest first)
        return (b.progress || 0) - (a.progress || 0);
      });
    } catch (error) {
      console.error(`Error getting badges for user ${userId}:`, error);
      return [];
    }
  }

  /**
   * Get user statistics for badge progress calculation
   */
  private async getUserStats(userId: string): Promise<Record<string, number>> {
    try {
      // Counts computed over SignedObjects instead of prisma tables.
      // comment/commentLike aren't migrated yet — those stats are 0
      // until the comments seam exists (documented boundary).
      const [sigs, proposals, logs, user] = await Promise.all([
        hybridStorage.query<any>({ type: 'proposalSignature' }),
        hybridStorage.query<any>({ type: 'proposal' }),
        activityLogStorage.getForUser(userId),
        userStorage.get(userId),
      ]);

      const signCount = (sigs as any[]).filter(s => (s.data ?? s).userId === userId && !(s.data ?? s).revoked).length;
      const proposalCount = (proposals as any[]).filter(p => (p.data ?? p).authorId === userId).length;
      const activityDays = new Set(
        logs.map((l: any) => (l.createdAt ?? '').slice(0, 10)).filter(Boolean)
      ).size;

      return {
        SIGN: signCount,
        COMMENT: 0, // comments unmigrated
        CREATE_PROPOSAL: proposalCount,
        DAILY_ACTIVITY: activityDays,
        COMMENT_LIKES: 0, // comment likes unmigrated
        REACH_LEVEL: user?.level ?? 1,
      };
    } catch (error) {
      console.error(`Error getting user stats for ${userId}:`, error);
      return {};
    }
  }

  /**
   * Get recent badge awards for a user
   */
  public async getRecentBadgeAwards(userId: string, limit = 5): Promise<BadgeAward[]> {
    try {
      const awards = (await badgeAwardStorage.getForUser(userId))
        .sort((a: any, b: any) => new Date(b.awardedAt ?? 0).getTime() - new Date(a.awardedAt ?? 0).getTime())
        .slice(0, limit);

      return awards.map((award: any) => ({
        badgeId: award.id,
        type: award.type as BadgeType,
        awardedAt: award.awardedAt,
        xpEarned: award.xpEarned,
      }));
    } catch (error) {
      console.error(`Error getting recent badge awards for user ${userId}:`, error);
      return [];
    }
  }
}

export const badgeService = BadgeService.getInstance();
