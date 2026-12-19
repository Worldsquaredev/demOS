import { Trophy, Zap, Award, Star, Flame } from 'lucide-react';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useUserStats } from '@/hooks/useGamification';
import { getNextStreakMilestone, formatNumber } from '@/lib/gamification-utils';

type LevelProgressProps = {
  showMilestone?: boolean;
  showStreakMilestone?: boolean;
  className?: string;
};

export function LevelProgress({ 
  showMilestone = true, 
  showStreakMilestone = true,
  className 
}: LevelProgressProps) {
  const { stats, loading } = useUserStats();
  
  const currentLevel = stats?.level || 1;
  const currentXp = stats?.xp || 0;
  const currentStreak = stats?.currentStreak || 0;
  
  // Calculate XP progress
  const currentLevelXp = (currentLevel - 1) * 1000;
  const nextLevelXp = currentLevel * 1000;
  const xpInCurrentLevel = currentXp - currentLevelXp;
  const xpToNextLevel = nextLevelXp - currentLevelXp;
  const progress = Math.min(100, Math.round((xpInCurrentLevel / xpToNextLevel) * 100));
  
  // Get next XP milestone (every 5 levels)
  const nextMilestoneLevel = Math.ceil(currentLevel / 5) * 5;
  const nextMilestoneXp = nextMilestoneLevel * 1000;
  const xpToNextMilestone = nextMilestoneXp - currentXp;
  
  // Get next streak milestone
  const nextStreakMilestone = getNextStreakMilestone(currentStreak);
  
  if (loading) {
    return (
      <div className={className}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Skeleton className="h-5 w-5 rounded-full" />
            <Skeleton className="h-4 w-24" />
          </div>
          <Skeleton className="h-4 w-12" />
        </div>
        <Skeleton className="mt-2 h-2 w-full" />
        {showMilestone && (
          <Skeleton className="mt-3 h-4 w-full" />
        )}
      </div>
    );
  }
  
  return (
    <div className={className}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="relative">
            <div className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-amber-400 to-amber-600 text-white">
              <Trophy className="h-3.5 w-3.5" />
            </div>
            {currentStreak > 0 && (
              <div className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-orange-500 text-[10px] font-bold text-white">
                {currentStreak}
              </div>
            )}
          </div>
          <span className="text-sm font-medium">Level {currentLevel}</span>
        </div>
        <span className="text-sm text-muted-foreground">
          {formatNumber(xpInCurrentLevel)} / {formatNumber(xpToNextLevel)} XP
        </span>
      </div>
      
      <div className="mt-2 space-y-1">
        <Progress value={progress} className="h-2" />
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>{progress}% to next level</span>
          <span>{formatNumber(xpToNextLevel - xpInCurrentLevel)} XP needed</span>
        </div>
      </div>
      
      {showMilestone && xpToNextMilestone > 0 && (
        <div className="mt-3 flex items-center gap-2 rounded-lg bg-amber-50 p-3 text-sm dark:bg-amber-900/20">
          <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400">
            <Star className="h-4 w-4" />
          </div>
          <div>
            <p className="font-medium">Level {nextMilestoneLevel} Milestone</p>
            <p className="text-xs text-muted-foreground">
              {formatNumber(xpToNextMilestone)} XP to reach level {nextMilestoneLevel}
            </p>
          </div>
        </div>
      )}
      
      {showStreakMilestone && currentStreak > 0 && nextStreakMilestone.milestone > currentStreak && (
        <div className="mt-3 flex items-center gap-2 rounded-lg bg-orange-50 p-3 text-sm dark:bg-orange-900/20">
          <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-orange-100 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400">
            <Flame className="h-4 w-4" />
          </div>
          <div>
            <p className="font-medium">{nextStreakMilestone.daysNeeded}-Day Streak Milestone</p>
            <p className="text-xs text-muted-foreground">
              {nextStreakMilestone.daysNeeded} more {nextStreakMilestone.daysNeeded === 1 ? 'day' : 'days'} to reach {nextStreakMilestone.milestone} days
            </p>
          </div>
        </div>
      )}
      
      {(!showMilestone || xpToNextMilestone <= 0) && !showStreakMilestone && (
        <div className="mt-3 flex items-center gap-2 rounded-lg bg-blue-50 p-3 text-sm dark:bg-blue-900/20">
          <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-blue-100 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400">
            <Zap className="h-4 w-4" />
          </div>
          <div>
            <p className="font-medium">Keep it up!</p>
            <p className="text-xs text-muted-foreground">
              Stay active to earn more XP and level up
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
