import React from 'react';
import { cn } from '@/lib/utils';
import { Trophy, Award, Check, Zap, Star, Flame, Target, Medal, Gem, Crown } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

export interface Achievement {
  id: string;
  name: string;
  description: string;
  icon: React.ReactNode;
  progress: number;
  total: number;
  unlocked: boolean;
  xpReward?: number;
  unlockDate?: Date;
  category?: 'engagement' | 'proposals' | 'comments' | 'signatures' | 'milestones' | 'special';
  rarity?: 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
}

interface AchievementProgressProps {
  achievement: Achievement;
  className?: string;
  showLabel?: boolean;
  showProgress?: boolean;
  size?: 'sm' | 'md' | 'lg';
  onClick?: () => void;
}

const iconMap = {
  trophy: <Trophy className="h-4 w-4" />,
  award: <Award className="h-4 w-4" />,
  check: <Check className="h-4 w-4" />,
  zap: <Zap className="h-4 w-4" />,
  star: <Star className="h-4 w-4" />,
  flame: <Flame className="h-4 w-4" />,
  target: <Target className="h-4 w-4" />,
  medal: <Medal className="h-4 w-4" />,
  gem: <Gem className="h-4 w-4" />,
  crown: <Crown className="h-4 w-4" />,
} as const;

const rarityColors = {
  common: 'from-gray-100 to-gray-200 text-gray-700 border-gray-200',
  uncommon: 'from-green-100 to-green-200 text-green-700 border-green-200',
  rare: 'from-blue-100 to-blue-200 text-blue-700 border-blue-200',
  epic: 'from-purple-100 to-purple-200 text-purple-700 border-purple-200',
  legendary: 'from-yellow-100 to-amber-200 text-amber-700 border-amber-200',
} as const;

export function AchievementProgress({
  achievement,
  className = '',
  showLabel = true,
  showProgress = true,
  size = 'md',
  onClick,
}: AchievementProgressProps) {
  const progressPercentage = Math.min(100, (achievement.progress / achievement.total) * 100);
  const isComplete = achievement.unlocked || achievement.progress >= achievement.total;
  const rarity = achievement.rarity || 'common';
  
  // Determine icon to show
  const renderIcon = () => {
    if (isComplete) {
      return (
        <div className="absolute inset-0 flex items-center justify-center bg-green-500/10 rounded-full">
          <Check className="h-3 w-3 text-green-600" />
        </div>
      );
    }
    
    if (typeof achievement.icon === 'string' && iconMap[achievement.icon as keyof typeof iconMap]) {
      return iconMap[achievement.icon as keyof typeof iconMap];
    }
    
    return achievement.icon || <Award className="h-4 w-4" />;
  };
  
  const content = (
    <div 
      className={cn(
        'relative flex items-center gap-3 p-2 rounded-lg transition-colors',
        'group cursor-pointer hover:bg-muted/50',
        className,
        isComplete ? 'opacity-100' : 'opacity-80 hover:opacity-100'
      )}
      onClick={onClick}
    >
      <div className={cn(
        'relative flex-shrink-0 rounded-full flex items-center justify-center',
        'border-2',
        isComplete 
          ? 'bg-green-100 border-green-200 text-green-600' 
          : `bg-gradient-to-br ${rarityColors[rarity]} border-${rarity.split('-')[0]}-200`,
        size === 'sm' ? 'h-8 w-8' : size === 'lg' ? 'h-12 w-12' : 'h-10 w-10',
        'overflow-hidden',
        'transition-transform group-hover:scale-105',
        'shadow-sm'
      )}>
        {renderIcon()}
        
        {/* Shine effect on hover */}
        <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/30 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 -rotate-45 -translate-x-full group-hover:translate-x-full"></div>
      </div>
      
      {(showLabel || showProgress) && (
        <div className="flex-1 min-w-0">
          {showLabel && (
            <h3 className={cn(
              'font-medium truncate',
              size === 'sm' ? 'text-sm' : 'text-base',
              isComplete ? 'text-green-700' : 'text-foreground'
            )}>
              {achievement.name}
            </h3>
          )}
          
          {showProgress && !isComplete && (
            <div className="mt-1">
              <div className="flex justify-between text-xs text-muted-foreground mb-0.5">
                <span>{Math.min(achievement.progress, achievement.total)} / {achievement.total}</span>
                <span>{Math.round(progressPercentage)}%</span>
              </div>
              <div className="w-full bg-muted rounded-full h-1.5 overflow-hidden">
                <div 
                  className={cn(
                    'h-full rounded-full transition-all duration-500 ease-out',
                    `bg-${rarity.split('-')[0]}-500`
                  )}
                  style={{ width: `${progressPercentage}%` }}
                />
              </div>
            </div>
          )}
          
          {isComplete && showProgress && (
            <div className="text-xs text-green-600 mt-0.5">
              Completed {achievement.unlockDate?.toLocaleDateString()}
            </div>
          )}
        </div>
      )}
      
      {achievement.xpReward && (
        <div className={cn(
          'flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium',
          'bg-amber-100 text-amber-800',
          'ml-auto'
        )}>
          <Zap className="h-3 w-3 fill-amber-500 text-amber-500" />
          <span>+{achievement.xpReward} XP</span>
        </div>
      )}
    </div>
  );
  
  // Wrap in tooltip if there's a description
  if (achievement.description) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          {content}
        </TooltipTrigger>
        <TooltipContent className="max-w-xs">
          <h4 className="font-medium mb-1">{achievement.name}</h4>
          <p className="text-sm text-muted-foreground">{achievement.description}</p>
          {!isComplete && (
            <div className="mt-2 pt-2 border-t border-border text-xs text-muted-foreground">
              Progress: {achievement.progress} / {achievement.total} ({Math.round(progressPercentage)}%)
            </div>
          )}
          {isComplete && achievement.unlockDate && (
            <div className="mt-2 pt-2 border-t border-border text-xs text-muted-foreground">
              Unlocked on {achievement.unlockDate.toLocaleDateString()}
            </div>
          )}
        </TooltipContent>
      </Tooltip>
    );
  }
  
  return content;
}

// Helper component to display a grid of achievements
export function AchievementGrid({
  achievements,
  className = '',
  columns = 3,
  gap = 4,
}: {
  achievements: Achievement[];
  className?: string;
  columns?: number | Record<string, number>;
  gap?: number;
}) {
  const gridTemplateColumns = typeof columns === 'number' 
    ? `repeat(${columns}, minmax(0, 1fr))`
    : Object.entries(columns)
        .map(([breakpoint, cols]) => 
          `@${breakpoint}:grid-cols-${cols}`
        )
        .join(' ');
  
  return (
    <div 
      className={cn(
        'grid',
        `gap-${gap}`,
        gridTemplateColumns,
        className
      )}
    >
      {achievements.map((achievement) => (
        <AchievementProgress 
          key={achievement.id} 
          achievement={achievement} 
          className="w-full"
        />
      ))}
    </div>
  );
}
