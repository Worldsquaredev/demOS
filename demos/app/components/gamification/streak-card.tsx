'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Flame, Gift } from 'lucide-react';
import { useProposalXP } from '@/hooks/useProposalXP';
import { Skeleton } from '@/components/ui/skeleton';

export function StreakCard() {
  const { currentStreak, longestStreak, nextMilestone, isLoading } = useProposalXP();

  if (isLoading) {
    return (
      <Card className="w-full">
        <CardHeader className="pb-2">
          <Skeleton className="h-6 w-32" />
        </CardHeader>
        <CardContent>
          <Skeleton className="h-4 w-full" />
        </CardContent>
      </Card>
    );
  }

  const getStreakMessage = () => {
    if (currentStreak === 0) return 'Start a streak by coming back tomorrow!';
    if (currentStreak === 1) return 'Come back tomorrow to keep your streak going!';
    return `You're on a ${currentStreak}-day streak!`;
  };

  const getNextRewardDay = () => {
    if (!nextMilestone) return null;
    
    const daysToNextMilestone = nextMilestone.type === 'streak' 
      ? nextMilestone.value - currentStreak 
      : nextMilestone.value - (currentStreak % 7 || 7);
    
    if (daysToNextMilestone <= 0) return null;
    
    return (
      <div className="mt-4 p-3 bg-muted/50 rounded-md">
        <div className="flex items-center text-sm text-muted-foreground">
          <Gift className="h-4 w-4 mr-2 text-amber-500" />
          <span>
            {daysToNextMilestone} more {daysToNextMilestone === 1 ? 'day' : 'days'} until your next reward
          </span>
        </div>
      </div>
    );
  };

  return (
    <Card className="w-full">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center text-lg">
          <Flame className="h-5 w-5 mr-2 text-orange-500" />
          Streak
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-2">
          <div className="flex items-baseline space-x-2">
            <span className="text-3xl font-bold">{currentStreak}</span>
            <span className="text-sm text-muted-foreground">
              day{currentStreak !== 1 ? 's' : ''}
            </span>
          </div>
          
          <p className="text-sm text-muted-foreground">
            {getStreakMessage()}
          </p>
          
          {longestStreak > currentStreak && (
            <p className="text-xs text-muted-foreground">
              Best: {longestStreak} days
            </p>
          )}
          
          {getNextRewardDay()}
        </div>
      </CardContent>
    </Card>
  );
}

