import React from 'react';
import { Progress } from '@/components/ui/progress';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Info } from 'lucide-react';

interface XPProgressBarProps {
  xp: number;
  level: number;
  progressToNextLevel: number;
  xpToNextLevel: number;
  className?: string;
  showTooltip?: boolean;
}

export function XPProgressBar({
  xp,
  level,
  progressToNextLevel,
  xpToNextLevel,
  className = '',
  showTooltip = true,
}: XPProgressBarProps) {
  const formattedXP = xp.toLocaleString();
  const formattedXPToNext = xpToNextLevel.toLocaleString();

  const progressBar = (
    <div className={`w-full ${className}`}>
      <div className="flex justify-between text-xs text-muted-foreground mb-1">
        <span>Level {level}</span>
        <span className="flex items-center gap-1">
          {formattedXP} XP
          {showTooltip && (
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Info className="h-3 w-3" />
                </TooltipTrigger>
                <TooltipContent>
                  <p>{formattedXPToNext} XP to next level</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          )}
        </span>
      </div>
      <Progress 
        value={progressToNextLevel} 
        className="h-2 bg-muted [&>div]:duration-500 [&>div]:ease-out"
      />
    </div>
  );

  if (showTooltip) {
    return (
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            {progressBar}
          </TooltipTrigger>
          <TooltipContent>
            <div className="text-center">
              <p>Level {level}</p>
              <p>{progressToNextLevel}% to next level</p>
              <p className="text-xs text-muted-foreground">
                {formattedXPToNext} XP needed
              </p>
            </div>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  }

  return progressBar;
}
