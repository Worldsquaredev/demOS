import React from 'react';
import { useGamification } from '@/hooks/useGamification';
import { Skeleton } from '@/components/ui/skeleton';
import { Zap } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

interface XPIndicatorProps {
  userId?: string;
  showProgress?: boolean;
  className?: string;
  variant?: 'default' | 'compact' | 'full';
  onClick?: () => void;
}

export function XPIndicator({ 
  userId, 
  showProgress = true, 
  className = '',
  variant = 'default',
  onClick
}: XPIndicatorProps) {
  const { stats, loading } = useGamification();
  
  if (loading || !stats) {
    return (
      <div className={cn("flex items-center gap-2", className)}>
        <Skeleton className="h-4 w-16" />
        {showProgress && <Skeleton className="h-2 w-20" />}
      </div>
    );
  }

  const { level, xp, progressToNextLevel = 0, xpToNextLevel = 0 } = stats;
  
  if (variant === 'compact') {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <button 
            onClick={onClick}
            className={cn(
              "inline-flex items-center rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-foreground/80 hover:bg-muted/80 transition-colors",
              className
            )}
          >
            <Zap className="h-3 w-3 mr-1 text-amber-500 fill-amber-500/20" />
            <span className="font-medium">{level}</span>
            <span className="text-muted-foreground text-xs ml-1">• {progressToNextLevel}%</span>
          </button>
        </TooltipTrigger>
        <TooltipContent>
          <div className="text-center">
            <p className="font-medium">Level {level}</p>
            <p className="text-xs text-muted-foreground">
              {xp.toLocaleString()} XP • {progressToNextLevel}% to next level
            </p>
          </div>
        </TooltipContent>
      </Tooltip>
    );
  }

  if (variant === 'full') {
    return (
      <div 
        className={cn(
          "bg-muted/50 rounded-lg p-3 w-full max-w-md",
          className
        )}
        onClick={onClick}
      >
        <div className="flex items-center justify-between mb-1">
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-amber-500" />
            <span className="text-sm font-medium">Level {level}</span>
          </div>
          <span className="text-xs text-muted-foreground">
            {progressToNextLevel}% to next
          </span>
        </div>
        <div className="w-full bg-muted rounded-full h-2 overflow-hidden">
          <div 
            className="bg-gradient-to-r from-amber-400 to-amber-600 h-full rounded-full transition-all duration-500 ease-out"
            style={{ width: `${progressToNextLevel}%` }}
          />
        </div>
        <div className="flex justify-between text-xs text-muted-foreground mt-1">
          <span>{xp.toLocaleString()} XP</span>
          <span>{xpToNextLevel.toLocaleString()} to next</span>
        </div>
      </div>
    );
  }

  // Default variant
  return (
    <div 
      className={cn("flex items-center gap-3", className)}
      onClick={onClick}
    >
      <div className="relative">
        <div className="h-10 w-10 rounded-full bg-gradient-to-br from-amber-400 to-amber-600 flex items-center justify-center text-white font-bold">
          {level}
        </div>
        <div className="absolute -bottom-1 -right-1 bg-background rounded-full p-0.5">
          <div className="h-4 w-4 rounded-full bg-amber-500 flex items-center justify-center">
            <Zap className="h-2.5 w-2.5 text-white" />
          </div>
        </div>
      </div>
      
      {showProgress && (
        <div className="flex-1 max-w-[160px]">
          <div className="flex justify-between text-xs mb-0.5">
            <span className="text-muted-foreground">Level {level}</span>
            <span className="font-medium">{progressToNextLevel}%</span>
          </div>
          <div className="w-full bg-muted rounded-full h-1.5 overflow-hidden">
            <div 
              className="bg-gradient-to-r from-amber-400 to-amber-600 h-full rounded-full transition-all duration-500 ease-out"
              style={{ width: `${progressToNextLevel}%` }}
            />
          </div>
          <div className="flex justify-between text-[10px] text-muted-foreground mt-0.5">
            <span>{xp.toLocaleString()}</span>
            <span>{xpToNextLevel.toLocaleString()}</span>
          </div>
        </div>
      )}
    </div>
  );
}

// Helper function to combine class names
function cn(...classes: (string | undefined)[]) {
  return classes.filter(Boolean).join(' ');
}
