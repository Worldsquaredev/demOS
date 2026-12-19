import { Trophy, Flame, Award, Zap, Check, Star, Clock, TrendingUp } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { useUserStats } from '@/hooks/useGamification';
import { getNextStreakMilestone, formatNumber } from '@/lib/gamification-utils';

type Milestone = {
  id: string;
  type: 'level' | 'streak' | 'badge' | 'activity';
  title: string;
  description: string;
  progress: number;
  total: number;
  icon: React.ReactNode;
  iconColor: string;
  xpReward?: number;
};

type UpcomingMilestonesProps = {
  limit?: number;
  className?: string;
};

export function UpcomingMilestones({ limit = 3, className }: UpcomingMilestonesProps) {
  const { stats, loading } = useUserStats();
  
  // Generate milestones based on user stats
  const generateMilestones = (): Milestone[] => {
    if (!stats) return [];
    
    const milestones: Milestone[] = [];
    
    // Level milestones (next 5 levels)
    const currentLevel = stats.level;
    const nextLevels = [
      Math.ceil(currentLevel / 5) * 5, // Next multiple of 5
      Math.ceil(currentLevel / 10) * 10, // Next multiple of 10
      Math.ceil(currentLevel / 25) * 25, // Next multiple of 25
    ].filter((level, index, self) => level > currentLevel && self.indexOf(level) === index).slice(0, 2);
    
    nextLevels.forEach(level => {
      const xpNeeded = level * 1000 - stats.xp;
      milestones.push({
        id: `level-${level}`,
        type: 'level',
        title: `Reach Level ${level}`,
        description: `${formatNumber(xpNeeded)} XP needed`,
        progress: stats.xp,
        total: level * 1000,
        icon: <Trophy className="h-4 w-4" />,
        iconColor: 'text-amber-500',
        xpReward: level * 10,
      });
    });
    
    // Streak milestones
    const currentStreak = stats.currentStreak ?? 0;
    if (currentStreak > 0) {
      const nextMilestone = getNextStreakMilestone(currentStreak);
      if (nextMilestone.milestone > currentStreak) {
        milestones.push({
          id: `streak-${nextMilestone.milestone}`,
          type: 'streak',
          title: `${nextMilestone.milestone}-Day Streak`,
          description: `${nextMilestone.daysNeeded} more days`,
          progress: currentStreak,
          total: nextMilestone.milestone,
          icon: <Flame className="h-4 w-4" />,
          iconColor: 'text-orange-500',
          xpReward: Math.min(500, nextMilestone.milestone * 2),
        });
      }
    }
    
    // Badge milestones
    const badgesEarned = stats.badgesEarned ?? 0;
    if (badgesEarned < 5) {
      const nextBadgeCount = Math.ceil((badgesEarned + 1) / 5) * 5;
      milestones.push({
        id: `badges-${nextBadgeCount}`,
        type: 'badge',
        title: `Earn ${nextBadgeCount} Badges`,
        description: `${nextBadgeCount - badgesEarned} more to go`,
        progress: badgesEarned,
        total: nextBadgeCount,
        icon: <Award className="h-4 w-4" />,
        iconColor: 'text-purple-500',
        xpReward: nextBadgeCount * 10,
      });
    }
    
    // Activity milestones (example: sign 10 proposals)
    const activitiesCount = stats.activitiesCount ?? 0;
    if (activitiesCount < 10) {
      const target = 10;
      milestones.push({
        id: 'activity-10',
        type: 'activity',
        title: 'Complete 10 Activities',
        description: `${target - activitiesCount} more to go`,
        progress: activitiesCount,
        total: target,
        icon: <TrendingUp className="h-4 w-4" />,
        iconColor: 'text-blue-500',
        xpReward: 50,
      });
    }
    
    return milestones
      .sort((a, b) => (a.progress / a.total) - (b.progress / b.total))
      .slice(0, limit);
  };
  
  const milestones = generateMilestones();
  
  if (loading) {
    return (
      <div className={className}>
        <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <Zap className="h-4 w-4" />
          <span>Upcoming Milestones</span>
        </div>
        <div className="mt-3 space-y-4">
          {[...Array(limit)].map((_, i) => (
            <div key={i} className="space-y-2">
              <div className="flex items-center justify-between">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-10" />
              </div>
              <Skeleton className="h-2 w-full" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          ))}
        </div>
      </div>
    );
  }
  
  if (milestones.length === 0) {
    return (
      <div className={className}>
        <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <Zap className="h-4 w-4" />
          <span>Upcoming Milestones</span>
        </div>
        <div className="mt-4 rounded-lg border border-dashed p-6 text-center">
          <Star className="mx-auto h-6 w-6 text-muted-foreground" />
          <p className="mt-2 text-sm font-medium">No upcoming milestones</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Keep being active to unlock new milestones
          </p>
        </div>
      </div>
    );
  }
  
  return (
    <div className={className}>
      <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
        <Zap className="h-4 w-4" />
        <span>Upcoming Milestones</span>
      </div>
      
      <div className="mt-3 space-y-4">
        {milestones.map((milestone) => {
          const progress = Math.min(100, Math.round((milestone.progress / milestone.total) * 100));
          
          return (
            <div key={milestone.id} className="group relative overflow-hidden rounded-lg border p-4 hover:bg-muted/30">
              <div className="flex items-start justify-between">
                <div className="flex items-start gap-3">
                  <div className={`mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full ${milestone.iconColor} bg-opacity-20`}>
                    {milestone.icon}
                  </div>
                  <div>
                    <h3 className="font-medium">{milestone.title}</h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {milestone.description}
                    </p>
                  </div>
                </div>
                {milestone.xpReward && (
                  <div className="flex h-5 items-center rounded-full bg-green-100 px-1.5 text-xs font-medium text-green-800 dark:bg-green-900/30 dark:text-green-200">
                    +{milestone.xpReward} XP
                  </div>
                )}
              </div>
              
              <div className="mt-3 space-y-1">
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>Progress</span>
                  <span>{progress}%</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div 
                    className="h-full bg-current transition-all duration-500"
                    style={{ 
                      width: `${progress}%`,
                      backgroundColor: getComputedStyle(document.documentElement)
                        .getPropertyValue(`--${milestone.iconColor.split('-')[1]}-500`)
                        .trim() || '#3b82f6'
                    }}
                  />
                </div>
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>{milestone.progress} / {milestone.total}</span>
                  <span>{milestone.total - milestone.progress} to go</span>
                </div>
              </div>
              
              <div className="absolute right-3 top-3 opacity-0 transition-opacity group-hover:opacity-100">
                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-background text-muted-foreground shadow-sm">
                  <Clock className="h-3.5 w-3.5" />
                </div>
              </div>
            </div>
          );
        })}
      </div>
      
      {milestones.length >= limit && (
        <div className="mt-3 text-center">
          <button className="text-xs font-medium text-primary hover:underline">
            View all milestones
          </button>
        </div>
      )}
    </div>
  );
}
