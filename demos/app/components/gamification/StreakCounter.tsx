import React from 'react';
import { Flame, Zap } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

interface StreakCounterProps {
  currentStreak: number;
  longestStreak?: number;
  className?: string;
  showTooltip?: boolean;
  variant?: 'default' | 'compact' | 'detailed';
}

export function StreakCounter({
  currentStreak,
  longestStreak,
  className = '',
  showTooltip = true,
  variant = 'default',
}: StreakCounterProps) {
  const getStreakVariant = (streak: number) => {
    if (streak >= 30) return 'gold';
    if (streak >= 7) return 'silver';
    return 'bronze';
  };

  const streakVariant = getStreakVariant(currentStreak);
  
  let flameIcon;
  if (variant === 'compact') {
    flameIcon = <Flame className="h-4 w-4" />;
  } else if (variant === 'detailed') {
    flameIcon = <Flame className="h-6 w-6" />;
  } else {
    flameIcon = currentStreak > 7 ? (
      <Flame className="h-5 w-5" />
    ) : (
      <Flame className="h-5 w-5" />
    );
  }

  const content = (
    <div 
      className={cn(
        'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full',
        'transition-all duration-200',
        {
          'bg-orange-50 text-orange-700': streakVariant === 'bronze',
          'bg-gray-50 text-gray-700': streakVariant === 'silver',
          'bg-amber-50 text-amber-700': streakVariant === 'gold',
          'hover:bg-opacity-80': variant !== 'compact',
          'text-sm': variant === 'default' || variant === 'detailed',
          'text-xs': variant === 'compact',
        },
        className
      )}
    >
      <span 
        className={cn({
          'text-orange-500': streakVariant === 'bronze',
          'text-gray-400': streakVariant === 'silver',
          'text-amber-400': streakVariant === 'gold',
          'animate-pulse': currentStreak >= 3, // Subtle pulse for active streaks
        })}
      >
        {flameIcon}
      </span>
      <span className="font-medium">
        {currentStreak}
      </span>
      {variant === 'detailed' && longestStreak !== undefined && (
        <span className="text-xs opacity-70 ml-1">
          • {longestStreak} best
        </span>
      )}
    </div>
  );

  if (!showTooltip) {
    return content;
  }

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          {content}
        </TooltipTrigger>
        <TooltipContent>
          <div className="text-center">
            <p className="font-semibold">
              {currentStreak}-day streak
              {longestStreak !== undefined && ` • ${longestStreak} best`}
            </p>
            {currentStreak === 0 ? (
              <p className="text-xs text-muted-foreground">
                Complete an activity today to start a streak!
              </p>
            ) : currentStreak === 1 ? (
              <p className="text-xs text-muted-foreground">
                Keep it up! Come back tomorrow to continue your streak.
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                Come back {currentStreak >= 2 ? 'tomorrow' : 'today'} to continue your streak!
              </p>
            )}
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
