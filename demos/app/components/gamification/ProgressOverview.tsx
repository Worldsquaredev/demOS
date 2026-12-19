import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Trophy, Award, Zap, Check, Target, BarChart2 } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

interface ProgressOverviewProps {
  stats: {
    level: number;
    xp: number;
    currentStreak: number;
    longestStreak: number;
    totalActivities: number;
    progressToNextLevel: number;
    xpToNextLevel: number;
    nextStreakMilestone: number | null;
    recentBadges: Array<{
      id: string;
      name: string;
      description: string;
      image?: string;
      earnedAt: Date;
      isPinned: boolean;
    }>;
  } | null;
  loading: boolean;
  className?: string;
}

export function ProgressOverview({ stats, loading, className = '' }: ProgressOverviewProps) {
  if (loading || !stats) {
    return (
      <Card className={className}>
        <CardHeader>
          <CardTitle className="text-lg flex items-center gap-2">
            <BarChart2 className="h-5 w-5" />
            <span>Your Progress</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <div>
            <div className="flex justify-between text-sm mb-1">
              <span className="text-muted-foreground">Level Progress</span>
              <Skeleton className="h-4 w-16" />
            </div>
            <Skeleton className="h-2 w-full rounded-full" />
          </div>
          
          <div className="grid grid-cols-2 gap-4">
            {[...Array(4)].map((_, i) => (
              <Skeleton key={i} className="h-20 rounded-lg" />
            ))}
          </div>
        </CardContent>
      </Card>
    );
  }

  const {
    level,
    xp,
    currentStreak,
    longestStreak,
    totalActivities,
    progressToNextLevel,
    xpToNextLevel,
    nextStreakMilestone,
    recentBadges,
  } = stats;

  const statsData = [
    {
      name: 'Current Level',
      value: level,
      icon: Trophy,
      change: null,
      color: 'text-amber-500',
    },
    {
      name: 'Current Streak',
      value: `${currentStreak} ${currentStreak === 1 ? 'day' : 'days'}`,
      icon: Zap,
      change: nextStreakMilestone ? `${nextStreakMilestone - currentStreak} to next` : null,
      color: 'text-rose-500',
    },
    {
      name: 'Total XP',
      value: xp.toLocaleString(),
      icon: Award,
      change: null,
      color: 'text-blue-500',
    },
    {
      name: 'Activities',
      value: totalActivities,
      icon: Check,
      change: null,
      color: 'text-green-500',
    },
  ];

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="text-lg flex items-center gap-2">
          <BarChart2 className="h-5 w-5" />
          <span>Your Progress</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <div>
          <div className="flex justify-between text-sm mb-1">
            <span className="text-muted-foreground">Level Progress</span>
            <span className="font-medium">{progressToNextLevel}%</span>
          </div>
          <Progress value={progressToNextLevel} className="h-2" />
          <div className="flex justify-between text-xs text-muted-foreground mt-1">
            <span>Level {level}</span>
            <span>{xpToNextLevel.toLocaleString()} XP to next level</span>
          </div>
        </div>
        
        <div className="grid grid-cols-2 gap-4">
          {statsData.map((stat) => (
            <div 
              key={stat.name}
              className="border rounded-lg p-4 flex flex-col items-center justify-center text-center"
            >
              <stat.icon className={cn("h-6 w-6 mb-2", stat.color)} />
              <p className="text-2xl font-bold">{stat.value}</p>
              <p className="text-xs text-muted-foreground">{stat.name}</p>
              {stat.change && (
                <span className="text-xs text-green-500 mt-1">
                  {stat.change}
                </span>
              )}
            </div>
          ))}
        </div>
        
        {recentBadges.length > 0 && (
          <div>
            <h3 className="text-sm font-medium mb-3">Recent Badges</h3>
            <div className="flex gap-3 overflow-x-auto pb-2 -mx-1 px-1">
              {recentBadges.map((badge) => (
                <div 
                  key={badge.id}
                  className="flex-shrink-0 flex flex-col items-center w-16"
                >
                  <div className={cn(
                    'h-12 w-12 rounded-full flex items-center justify-center mb-1',
                    'bg-gradient-to-br from-amber-100 to-amber-200 text-amber-700',
                    badge.isPinned && 'ring-2 ring-offset-1 ring-amber-400'
                  )}>
                    <Award className="h-5 w-5" />
                  </div>
                  <p className="text-xs text-center font-medium line-clamp-1">
                    {badge.name}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
