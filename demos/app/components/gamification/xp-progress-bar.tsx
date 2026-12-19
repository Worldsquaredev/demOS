'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { useProposalXP } from '@/hooks/useProposalXP';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Trophy, Flame, Award } from 'lucide-react';
import { getXpForLevel } from '../../lib/gamification/gamification-utils';

interface XPProgressBarProps {
  level: number;
  progress: number;
  nextLevelXP: number;
  className?: string;
  levelTitle?: string;
  currentStreak?: number;
  nextMilestone?: {
    type: 'level' | 'streak';
    value: number;
    xpReward: number;
  } | null;
}

export function XPProgressBar({ 
  level, 
  progress, 
  nextLevelXP, 
  className = '',
  levelTitle = '',
  currentStreak = 0,
  nextMilestone = null
}: XPProgressBarProps) {
  const currentLevelXP = getXpForLevel(level);
  const xpEarned = Math.round((progress / 100) * (nextLevelXP - currentLevelXP));

  if (progress <= 0) {
    return (
      <Card className={className}>
        <CardHeader>
          <Skeleton className="h-6 w-32" />
        </CardHeader>
        <CardContent>
          <Skeleton className="h-4 w-full" />
          <div className="mt-2 flex justify-between text-sm text-muted-foreground">
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-16" />
          </div>
        </CardContent>
      </Card>
    );
  }

  // Calculate XP values based on props
  const xp = currentLevelXP + xpEarned;
  const nextLevelXp = nextLevelXP;

  return (
    <Card className="w-full">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="text-lg font-semibold">
            Level {level} • {levelTitle}
          </CardTitle>
          <div className="flex items-center space-x-2 text-sm text-muted-foreground">
            <Flame className="h-4 w-4 text-orange-500" />
            <span>{currentStreak} day{currentStreak !== 1 ? 's' : ''} streak</span>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="space-y-2">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium">XP: {xp.toLocaleString()}</span>
            <span className="text-muted-foreground">
              {nextLevelXP.toLocaleString()} XP to next level
            </span>
          </div>
          <Progress value={progress} className="h-2" />
          
          {nextMilestone && (
            <div className="mt-4 flex items-center space-x-2 text-sm text-muted-foreground">
              <Award className="h-4 w-4 text-amber-500" />
              <span>
                {nextMilestone.type === 'level' 
                  ? `Level ${nextMilestone.value} in ${nextMilestone.xpReward} XP`
                  : `${nextMilestone.value}-day streak in ${nextMilestone.xpReward} XP`}
              </span>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

