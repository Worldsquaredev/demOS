'use client';

import { Badge as BadgeType, BADGE_TIER_COLORS, BADGE_TIER_ICONS } from '@/lib/gamification/badge.types';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

interface BadgeProps {
  badge: BadgeType;
  size?: 'sm' | 'md' | 'lg';
  showTooltip?: boolean;
  className?: string;
  onClick?: () => void;
}

export function Badge({ 
  badge, 
  size = 'md', 
  showTooltip = true,
  className,
  onClick 
}: BadgeProps) {
  const isUnlocked = !!badge.unlockedAt;
  const sizeClasses = {
    sm: 'h-8 w-8 text-sm',
    md: 'h-12 w-12 text-lg',
    lg: 'h-16 w-16 text-2xl',
  };

  const badgeContent = (
    <div 
      className={cn(
        'rounded-full flex items-center justify-center shadow-md transition-all duration-200',
        BADGE_TIER_COLORS[badge.tier],
        sizeClasses[size],
        isUnlocked ? 'opacity-100' : 'opacity-40 grayscale',
        onClick ? 'cursor-pointer hover:scale-105' : '',
        className
      )}
      onClick={onClick}
    >
      <span>{badge.icon}</span>
      {!isUnlocked && badge.progress && (
        <div className="absolute bottom-0 left-0 right-0 h-1 bg-gray-200 rounded-full overflow-hidden">
          <div 
            className="h-full bg-green-500 transition-all duration-500"
            style={{ width: `${badge.progress}%` }}
          />
        </div>
      )}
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
        <TooltipContent className="max-w-xs">
          <div className="text-center">
            <div className="font-bold">{badge.title}</div>
            <div className="text-sm text-muted-foreground">{badge.description}</div>
            {isUnlocked ? (
              <div className="text-xs mt-1 text-green-600">
                Unlocked {new Date(badge.unlockedAt!).toLocaleDateString()}
              </div>
            ) : badge.progress ? (
              <div className="text-xs mt-1">
                {badge.progress}% complete
              </div>
            ) : null}
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

interface BadgeListProps {
  badges: BadgeType[];
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  maxBadges?: number;
}

export function BadgeList({ badges, size = 'md', className, maxBadges = 10 }: BadgeListProps) {
  const displayedBadges = maxBadges ? badges.slice(0, maxBadges) : badges;
  const remainingCount = maxBadges && badges.length > maxBadges ? badges.length - maxBadges : 0;

  return (
    <div className={cn('flex flex-wrap gap-2 items-center', className)}>
      {displayedBadges.map((badge) => (
        <Badge key={badge.id} badge={badge} size={size} />
      ))}
      {remainingCount > 0 && (
        <div className="flex items-center justify-center h-12 w-12 rounded-full bg-muted text-muted-foreground">
          +{remainingCount}
        </div>
      )}
    </div>
  );
}
