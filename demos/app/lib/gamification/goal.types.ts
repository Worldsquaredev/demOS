import { ActivityType } from './gamification.types';

export type GoalType = 
  | 'PROPOSALS_SIGNED' 
  | 'COMMENTS_MADE' 
  | 'DAYS_ACTIVE' 
  | 'STREAK_MAINTAINED'
  | 'PROPOSALS_CREATED'
  | 'IMPACT_POINTS_EARNED';

export type GoalTimeFrame = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'LIFETIME';
export type GoalDifficulty = 'EASY' | 'MEDIUM' | 'HARD' | 'EPIC';

export interface GoalDefinition {
  id: string;
  type: GoalType;
  title: string;
  description: string;
  target: number;
  xpReward: number;
  repeatable: boolean;
  activityType?: ActivityType;
  icon?: string;
  category: 'engagement' | 'contribution' | 'achievement' | string;
  difficulty: GoalDifficulty;
  timeFrame?: GoalTimeFrame;
  hidden?: boolean;
  metadata?: Record<string, any>;
  createdAt: Date;
  updatedAt: Date;
}

export interface UserGoal {
  id: string;
  userId: string;
  goalDefinitionId: string;
  type: GoalType;
  target: number;
  current: number;
  completed: boolean;
  completedAt: Date | null;
  xpReward: number;
  claimed: boolean;
  claimedAt: Date | null;
  timeFrame: GoalTimeFrame;
  progress: number;
  streakCount?: number | null;
  lastIncrementedAt?: Date | null;
  recurrenceId?: string | null;
  nextRecurrenceAt?: Date | null;
  archived?: boolean;
  metadata?: Record<string, any> | null;
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date | null;
  
  // Relations
  user?: {
    id: string;
    name?: string | null;
    email?: string | null;
    image?: string | null;
  };
  goalDefinition?: GoalDefinition;
}

export interface GoalProgressUpdate {
  userId: string;
  goalType: GoalType;
  increment?: number;
  setValue?: number;
  activityType?: ActivityType;
  metadata?: Record<string, any>;
}

export interface GoalCompletionResult {
  goal: UserGoal;
  xpEarned: number;
  levelUp?: {
    newLevel: number;
    xpToNextLevel: number;
  };
  nextGoal?: UserGoal;
}
