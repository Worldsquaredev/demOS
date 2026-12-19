import { Trophy, Flame, Award, Check } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useUserStats } from '@/hooks/useGamification';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

type GamificationBadgeProps = {
  variant?: 'default' | 'compact' | 'expanded';
  className?: string;
};

export function GamificationBadge({ 
  variant = 'default',
  className 
}: GamificationBadgeProps) {
  const { stats, loading } = useUserStats();
  
  const currentLevel = stats?.level || 1;
  const currentXp = stats?.xp || 0;
  const currentStreak = stats?.currentStreak || 0;
  
  if (loading) {
    return (
      <div className={cn("flex items-center gap-2", className)}>
        <Skeleton className="h-8 w-8 rounded-full" />
        {variant !== 'compact' && <Skeleton className="h-4 w-16" />}
      </div>
    );
  }
  
  if (variant === 'compact') {
    return (
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <div className={cn(
              "flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-amber-400 to-amber-600 text-white",
              className
            )}>
              <Trophy className="h-4 w-4" />
            </div>
          </TooltipTrigger>
          <TooltipContent>
            <div className="space-y-1">
              <p className="font-medium">Level {currentLevel}</p>
              <p className="text-xs">{currentXp.toLocaleString()} XP</p>
              {currentStreak > 0 && (
                <p className="mt-1 flex items-center gap-1 text-xs">
                  <Flame className="h-3 w-3 text-orange-500" />
                  {currentStreak} day streak
                </p>
              )}
            </div>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  }
  
  if (variant === 'expanded') {
    return (
      <div className={cn("flex items-center gap-3 rounded-lg border p-2", className)}>
        <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-amber-400 to-amber-600 text-white">
          <Trophy className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-medium">Level {currentLevel}</p>
          <div className="flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
              <div 
                className="h-full bg-amber-500"
                style={{ width: `${Math.min(100, (currentXp % 1000) / 10)}%` }}
              />
            </div>
            <span className="text-xs text-muted-foreground">
              {currentXp % 1000}/1000
            </span>
          </div>
        </div>
        
        {currentStreak > 0 && (
          <div className="ml-2 flex items-center gap-1 rounded-full bg-orange-100 px-2 py-1 text-xs font-medium text-orange-800 dark:bg-orange-900/30 dark:text-orange-200">
            <Flame className="h-3 w-3" />
            <span>{currentStreak}</span>
          </div>
        )}
        
        {stats?.recentBadges && stats.recentBadges.length > 0 && (
          <div className="ml-2 flex -space-x-2">
            {stats.recentBadges.slice(0, 3).map((badge: any, index: number) => (
              <div 
                key={badge.id} 
                className="relative h-6 w-6 overflow-hidden rounded-full border-2 border-background"
                style={{ zIndex: 3 - index }}
              >
                {badge.imageUrl && badge.imageUrl !== 'undefined' && badge.imageUrl !== 'null' && !badge.imageUrl.startsWith('ipfs://') ? (
                  <img 
                    src={badge.imageUrl} 
                    alt={badge.name}
                    className="h-full w-full object-cover"
                    onError={(e) => {
                      // Replace with fallback on error
                      e.currentTarget.style.display = 'none';
                      e.currentTarget.parentElement?.classList.add('flex', 'items-center', 'justify-center');
                    }}
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-amber-100 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400">
                    <Award className="h-3 w-3" />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }
  
  // Default variant
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <div className={cn("flex items-center gap-2", className)}>
            <div className="relative">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-amber-400 to-amber-600 text-white">
                <Trophy className="h-4 w-4" />
              </div>
              {currentStreak > 0 && (
                <div className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-orange-500 text-[10px] font-bold text-white">
                  {currentStreak}
                </div>
              )}
            </div>
            <div>
              <p className="text-sm font-medium leading-none">Level {currentLevel}</p>
              <p className="text-xs text-muted-foreground">{currentXp.toLocaleString()} XP</p>
            </div>
          </div>
        </TooltipTrigger>
        <TooltipContent>
          <div className="space-y-2">
            <div>
              <p className="font-medium">Level {currentLevel}</p>
              <p className="text-xs">{currentXp.toLocaleString()} XP</p>
            </div>
            {currentStreak > 0 && (
              <div className="flex items-center gap-1 text-xs">
                <Flame className="h-3 w-3 text-orange-500" />
                <span>{currentStreak} day streak</span>
              </div>
            )}
            {stats?.recentBadges && stats.recentBadges.length > 0 && (
              <div className="mt-2">
                <p className="text-xs font-medium text-muted-foreground">Recent Badges</p>
                <div className="mt-1 flex gap-1">
                  {stats.recentBadges.slice(0, 3).map((badge: any) => (
                    <div 
                      key={badge.id}
                      className="h-5 w-5 overflow-hidden rounded-full border"
                      title={badge.name}
                    >
                      {badge.imageUrl && badge.imageUrl !== 'undefined' && badge.imageUrl !== 'null' && !badge.imageUrl.startsWith('ipfs://') ? (
                        <img 
                          src={badge.imageUrl} 
                          alt={badge.name}
                          className="h-full w-full object-cover"
                          onError={(e) => {
                            // Replace with fallback on error
                            e.currentTarget.style.display = 'none';
                            e.currentTarget.parentElement?.classList.add('flex', 'items-center', 'justify-center');
                          }}
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-amber-100 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400">
                          <Award className="h-2.5 w-2.5" />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
