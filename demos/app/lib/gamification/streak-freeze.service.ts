import { userStorage } from '../hybrid-storage-user';

export class StreakFreezeService {
  private static instance: StreakFreezeService;

  // XP cost for purchasing a streak freeze - set to be recoverable in about a week of minimum interaction
  private readonly STREAK_FREEZE_COST = 70; // XP (about a week of minimum daily XP)

  // Maximum number of streak freezes a user can have
  private readonly MAX_STREAK_FREEZES = 3;

  private constructor() {}

  public static getInstance(): StreakFreezeService {
    if (!StreakFreezeService.instance) {
      StreakFreezeService.instance = new StreakFreezeService();
    }
    return StreakFreezeService.instance;
  }

  /**
   * Get user's streak freeze information
   */
  public async getUserStreakFreezeInfo(userId: string) {
    const user = await userStorage.ensure(userId);
    return {
      freezeCount: user.freezeCount ?? 0,
      streakFreezeSlots: user.streakFreezeSlots ?? 1,
      lastFreezeUsedAt: user.lastFreezeUsedAt ?? null,
      cost: this.STREAK_FREEZE_COST,
      maxFreezes: this.MAX_STREAK_FREEZES,
    };
  }

  /**
   * Purchase a streak freeze using XP
   */
  public async purchaseStreakFreeze(userId: string) {
    const user = await userStorage.ensure(userId);
    if ((user.xp ?? 0) < this.STREAK_FREEZE_COST) {
      return { success: false, message: 'Not enough XP to purchase a streak freeze' };
    }
    if ((user.freezeCount ?? 0) >= (user.streakFreezeSlots ?? 1)) {
      return { success: false, message: 'No free streak-freeze slots available' };
    }
    await userStorage.update(userId, {
      xp: (user.xp ?? 0) - this.STREAK_FREEZE_COST,
      freezeCount: (user.freezeCount ?? 0) + 1,
    });
    return { success: true, message: 'Streak freeze purchased' };
  }

  /**
   * Use a streak freeze to maintain the current streak
   */
  public async useStreakFreeze(userId: string, timezone: string = 'UTC'): Promise<{ success: boolean; message: string; }> {
    const user = await userStorage.ensure(userId);
    if (!(user.freezeCount > 0)) {
      return { success: false, message: 'No streak freezes available' };
    }
    await userStorage.update(userId, {
      freezeCount: user.freezeCount - 1,
      lastFreezeUsedAt: new Date().toISOString(),
    });
    return { success: true, message: 'Streak freeze applied' };
  }

  /**
   * Check if a user can use a streak freeze
   */
  public async canUseFreeze(userId: string): Promise<boolean> {
    try {
      const user = await userStorage.get(userId);
      return (user?.freezeCount ?? 0) > 0;
    } catch (error) {
      console.error('Error checking if user can use freeze:', error);
      return false;
    }
  }

  /**
   * Award an additional streak-freeze slot at level milestones
   * (every 10 levels, capped at MAX_STREAK_FREEZES).
   */
  public async checkForAdditionalSlot(userId: string, newLevel: number): Promise<{ awarded: boolean; message?: string }> {
    const user = await userStorage.ensure(userId);
    const earnedSlots = Math.min(this.MAX_STREAK_FREEZES, 1 + Math.floor(newLevel / 10));
    if (earnedSlots > (user.streakFreezeSlots ?? 1)) {
      await userStorage.update(userId, { streakFreezeSlots: earnedSlots });
      return { awarded: true, message: `New streak-freeze slot unlocked at level ${newLevel}` };
    }
    return { awarded: false };
  }
}

export const streakFreezeService = StreakFreezeService.getInstance();
