import React from 'react';
import { useGamification } from '@/hooks/useGamification';
import { Skeleton } from '@/components/ui/skeleton';
import { XPProgressBar } from './XPProgressBar';
import { UserLevelBadge } from './UserLevelBadge';
import { StreakCounter } from './StreakCounter';

export function XPHeader() {
  const { stats, loading } = useGamification();

  if (loading || !stats) {
    return (
      <div className="w-full p-4 space-y-3">
        <div className="flex items-center justify-between">
          <Skeleton className="h-8 w-8 rounded-full" />
          <Skeleton className="h-6 w-20 rounded-md" />
        </div>
        <Skeleton className="h-3 w-full rounded-full" />
      </div>
    );
  }

  const {
    level,
    levelTitle = '',
    xp,
    progressToNextLevel = 0,
    xpToNextLevel = 0,
    currentStreak = 0,
    longestStreak = 0,
  } = stats;

  return (
    <div className="w-full p-4 space-y-3 bg-card rounded-lg border">
      <div className="flex items-center justify-between">
        <UserLevelBadge level={level} levelTitle={levelTitle} />
        <StreakCounter 
          currentStreak={currentStreak} 
          longestStreak={longestStreak} 
          variant="compact"
        />
      </div>
      
      <XPProgressBar
        xp={xp}
        level={level}
        progressToNextLevel={progressToNextLevel}
        xpToNextLevel={xpToNextLevel}
      />
      
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{levelTitle}</span>
        <span>{xp.toLocaleString()} XP</span>
      </div>
    </div>
  );
}
