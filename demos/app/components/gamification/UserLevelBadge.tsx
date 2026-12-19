import React from 'react';
import { Trophy, Award, Sparkles, Zap, Star } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

interface UserLevelBadgeProps {
  level: number;
  levelTitle?: string;
  className?: string;
  showTooltip?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

const getBadgeVariant = (level: number) => {
  if (level >= 40) return 'diamond';
  if (level >= 25) return 'platinum';
  if (level >= 15) return 'gold';
  if (level >= 5) return 'silver';
  return 'bronze';
};

const sizeClasses = {
  sm: {
    container: 'h-8 w-8',
    icon: 'h-4 w-4',
    text: 'text-xs',
  },
  md: {
    container: 'h-10 w-10',
    icon: 'h-5 w-5',
    text: 'text-sm',
  },
  lg: {
    container: 'h-14 w-14',
    icon: 'h-7 w-7',
    text: 'text-lg',
  },
};

export function UserLevelBadge({
  level,
  levelTitle,
  className = '',
  showTooltip = true,
  size = 'md',
}: UserLevelBadgeProps) {
  const variant = getBadgeVariant(level);
  const sizes = sizeClasses[size];
  
  const badgeContent = (
    <div 
      className={cn(
        'rounded-full flex items-center justify-center font-bold relative overflow-hidden',
        'transition-all duration-300 transform hover:scale-105',
        {
          'bg-gradient-to-br from-amber-200 to-amber-500 text-amber-900': variant === 'bronze',
          'bg-gradient-to-br from-gray-300 to-gray-500 text-gray-900': variant === 'silver',
          'bg-gradient-to-br from-yellow-200 to-yellow-500 text-yellow-900': variant === 'gold',
          'bg-gradient-to-br from-blue-200 to-blue-500 text-blue-900': variant === 'platinum',
          'bg-gradient-to-br from-purple-200 via-pink-200 to-blue-200 text-purple-900': variant === 'diamond',
        },
        sizes.container,
        className
      )}
    >
      {variant === 'bronze' && <Trophy className={sizes.icon} />}
      {variant === 'silver' && <Award className={sizes.icon} />}
      {variant === 'gold' && <Star className={sizes.icon} />}
      {variant === 'platinum' && <Sparkles className={sizes.icon} />}
      {variant === 'diamond' && <Zap className={sizes.icon} />}
      
      <span className={cn('absolute -bottom-0.5 font-bold', sizes.text)}>
        {level}
      </span>
    </div>
  );

  if (!showTooltip) {
    return badgeContent;
  }

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          {badgeContent}
        </TooltipTrigger>
        <TooltipContent>
          <div className="text-center">
            <p className="font-semibold">Level {level}</p>
            <p className="text-sm text-muted-foreground">
              {levelTitle || getLevelTitle(level)}
            </p>
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

// Helper function to get level title (mimicking the server-side function)
function getLevelTitle(level: number): string {
  const titles: Record<number, string> = {
    0: 'New Citizen',
    5: 'Active Citizen',
    10: 'Engaged Citizen',
    15: 'Community Leader',
    20: 'Civic Champion',
    25: 'Democracy Advocate',
    30: 'Policy Influencer',
    35: 'Governance Expert',
    40: 'Civic Visionary',
    45: 'Democracy Luminary',
    50: 'Master Civic Leader',
  };

  // Find the highest level title that's less than or equal to the user's level
  const levels = Object.keys(titles)
    .map(Number)
    .sort((a, b) => b - a);
  
  for (const lvl of levels) {
    if (level >= lvl) {
      return titles[lvl];
    }
  }
  
  return 'New Citizen';
}
