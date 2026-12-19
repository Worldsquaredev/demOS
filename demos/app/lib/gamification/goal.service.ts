import { goalStorage } from '../hybrid-storage-user';
import { v4 as uuidv4 } from 'uuid';
import { 
  GoalDefinition, 
  GoalProgressUpdate, 
  GoalType, 
  UserGoal, 
  GoalCompletionResult, 
  GoalTimeFrame,
  GoalDifficulty 
} from './goal.types';
import { xpService } from './xp-service';
import { ActivityType } from './gamification-utils';

/**
 * Storage records serialize dates as ISO strings, while UserGoal declares
 * Date fields. StoredUserGoal is the honest shape of a goal as read from /
 * written to hybrid storage.
 */
type StoredUserGoal = Omit<
  UserGoal,
  'createdAt' | 'updatedAt' | 'completedAt' | 'expiresAt' | 'claimedAt' | 'lastIncrementedAt'
> & {
  createdAt?: string | Date;
  updatedAt?: string | Date;
  completedAt?: string | Date | null;
  expiresAt?: string | Date | null;
  claimedAt?: string | Date | null;
  lastIncrementedAt?: string | Date | null;
};

export class GoalService {
  private static instance: GoalService;
  private goalDefinitions: Record<string, GoalDefinition> = {};

  private constructor() {
    this.initializeGoalDefinitions();
  }

  public static getInstance(): GoalService {
    if (!GoalService.instance) {
      GoalService.instance = new GoalService();
    }
    return GoalService.instance;
  }

  private initializeGoalDefinitions(): void {
    // Define all available goals
    this.goalDefinitions = {
      FIRST_SIGN: {
        id: 'first_sign',
        type: 'PROPOSALS_SIGNED',
        title: 'First Signature',
        description: 'Sign your first proposal',
        target: 1,
        xpReward: 50,
        repeatable: false,
        activityType: ActivityType.SIGNED_PROPOSAL,
        category: 'engagement',
        difficulty: 'EASY',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      FIVE_COMMENTS: {
        id: 'five_comments',
        type: 'COMMENTS_MADE',
        title: 'Active Commenter',
        description: 'Leave 5 comments on proposals',
        target: 5,
        xpReward: 100,
        repeatable: true,
        activityType: ActivityType.COMMENTED,
        category: 'engagement',
        difficulty: 'MEDIUM',
        timeFrame: 'WEEKLY',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      THREE_DAY_STREAK: {
        id: 'three_day_streak',
        type: 'STREAK_MAINTAINED',
        title: 'Three Day Streak',
        description: 'Be active for 3 days in a row',
        target: 3,
        xpReward: 75,
        repeatable: true,
        category: 'achievement',
        difficulty: 'MEDIUM',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      // Add more goal definitions as needed
    };
  }

  /**
   * Get all available goal definitions
   */
  public getGoalDefinitions(): GoalDefinition[] {
    return Object.values(this.goalDefinitions);
  }

  /**
   * Get active goals for a user
   */
  public async getUserGoals(userId: string): Promise<UserGoal[]> {
    // findMany(userId, incomplete OR completed within 30d, ordered)
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const goals = (await goalStorage.getForUser(userId))
      .filter((g: any) =>
        !g.completed ||
        (g.completedAt && new Date(g.completedAt).getTime() >= cutoff)
      )
      .sort((a: any, b: any) =>
        (a.completed === b.completed ? 0 : a.completed ? 1 : -1) ||
        new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime()
      );

    return goals.map((goal: UserGoal) => ({
      ...goal,
      progress: goal.current / goal.target,
    }));
  }

  /**
   * Update progress on a user's goals
   */
  public async updateGoalProgress(update: GoalProgressUpdate): Promise<GoalCompletionResult[]> {
    const { userId, goalType, increment = 1, setValue, activityType } = update;
    if ((setValue !== undefined && (typeof setValue !== 'number' || !Number.isFinite(setValue) || setValue < 0)) ||
      typeof increment !== 'number' || !Number.isFinite(increment) || increment < 0) {
      throw new RangeError('Goal progress must be a finite non-negative number');
    }
    
    // Get all active goals matching the type and activity
    const now = Date.now();
    const activeGoals = (await goalStorage.getForUser(userId)).filter((g: any) =>
      g.type === goalType && !g.completed &&
      (!g.expiresAt || new Date(g.expiresAt).getTime() > now)
    );

    const completedGoals: GoalCompletionResult[] = [];

    for (const goal of activeGoals as UserGoal[]) {
      // Skip if activity type doesn't match (if specified in goal)
      const definition = Object.values(this.goalDefinitions).find(d => d.id === goal.goalDefinitionId);
      if (activityType && definition?.activityType && definition.activityType !== activityType) {
        continue;
      }

      // Update progress
      const newValue = setValue !== undefined ? setValue : (goal.current + increment);
      const isCompleted = newValue >= goal.target;

      const { cid: _cid, ...goalData } = goal as UserGoal & { cid?: string };
      const updatedGoal: StoredUserGoal = {
        ...goalData,
        current: Math.min(newValue, goal.target),
        ...(isCompleted && { completed: true }),
        ...(isCompleted && !goal.completed && { completedAt: new Date().toISOString() }),
        updatedAt: new Date().toISOString(),
        // For streak goals, update the streak count
        ...(goalType === 'STREAK_MAINTAINED' && {
          streakCount: (goal.streakCount || 0) + 1,
          lastIncrementedAt: new Date().toISOString()
        })
      };
      await goalStorage.put(goal.id, updatedGoal);

      // If goal was just completed, handle rewards
      if (isCompleted && !goal.completed) {
        const xpEarned = await this.handleGoalCompletion(userId, updatedGoal);
        completedGoals.push({
          goal: {
            ...updatedGoal,
            progress: 1
          } as UserGoal,
          xpEarned
        });
      }
    }


    return completedGoals;
  }

  /**
   * Handle rewards when a goal is completed
   */
  private async handleGoalCompletion(userId: string, goal: StoredUserGoal): Promise<number> {
    let xpEarned = 0;

    // Award XP
    if (goal.xpReward > 0) {
      const awardResult = await xpService.awardXP(userId, 'COMPLETED_GOAL', {
        goalId: goal.id,
        goalType: goal.type,
        xpReward: goal.xpReward
      });
      xpEarned = awardResult.xpEarned;
    }

    // For recurring goals, create the next instance
    await this.handleRecurringGoal(userId, goal);

    return xpEarned;
  }

  /**
   * Create the next instance of a recurring goal
   */
  private async handleRecurringGoal(userId: string, completedGoal: StoredUserGoal): Promise<void> {
    const definition = this.goalDefinitions[completedGoal.goalDefinitionId];
    if (!definition || !definition.repeatable) return;

    // For time-based recurring goals (daily/weekly/monthly)
    if (definition.timeFrame) {
      const now = new Date();
      let nextDate = new Date(now);
      
      switch (definition.timeFrame) {
        case 'DAILY':
          nextDate.setDate(now.getDate() + 1);
          break;
        case 'WEEKLY':
          nextDate.setDate(now.getDate() + 7);
          break;
        case 'MONTHLY':
          nextDate.setMonth(now.getMonth() + 1);
          break;
      }

      await goalStorage.put(uuidv4(), {
        userId,
        goalDefinitionId: definition.id,
        type: definition.type,
        target: definition.target,
        current: 0,
        xpReward: definition.xpReward,
        timeFrame: definition.timeFrame,
        expiresAt: nextDate.toISOString(),
        progress: 0,
        completed: false,
        createdAt: new Date().toISOString(),
        // Copy over any relevant fields from the completed goal
        ...(definition.type === 'STREAK_MAINTAINED' && {
          streakCount: completedGoal.streakCount || 0
        })
      });
    }
  }
}

export const goalService = GoalService.getInstance();
