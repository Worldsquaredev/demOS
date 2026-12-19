'use client';

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Crown, Flame } from 'lucide-react';

interface UserLevelBadgeProps {
  level: number;
  levelTitle: string;
  showText?: boolean;
  className?: string;
  currentStreak?: number;
  progressToNextLevel?: number;
}

export function UserLevelBadge({ 
  level, 
  levelTitle, 
  currentStreak = 0,
  progressToNextLevel = 0,
  showText = true, 
  className = '' 
}: UserLevelBadgeProps) {
  const isLoading = false; 

  if (isLoading) {
    return (
      <div className={cn("flex items-center gap-2", className)}>
        <Skeleton className="h-6 w-6 rounded-full" />
        {showText && <Skeleton className="h-4 w-24" />}
      </div>
    );
  }
  const levelTens = Math.min(9, Math.floor(level / 10));
  const levelOnes = level % 10;

  // Determine badge color based on level
  const getBadgeColor = () => {
    if (level >= 50) return 'from-purple-600 to-pink-600';
    if (level >= 30) return 'from-blue-600 to-indigo-600';
    if (level >= 20) return 'from-green-600 to-teal-500';
    if (level >= 10) return 'from-yellow-500 to-amber-500';
    return 'from-gray-400 to-gray-500';
  };

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <div className={`flex items-center space-x-2 cursor-pointer group ${className}`}>
            <div className="relative">
              <div 
                className={`flex items-center justify-center w-10 h-10 rounded-full bg-gradient-to-br ${getBadgeColor()} text-white font-bold`}
              >
                {levelTens > 0 ? (
                  <span className="text-xs">{levelTens}{levelOnes}</span>
                ) : (
                  <span>{levelOnes}</span>
                )}
                {level >= 20 && (
                  <Crown className="absolute -top-1 -right-1 w-3 h-3 text-yellow-300" />
                )}
              </div>
              
              {/* Progress ring */}
              <div className="absolute -inset-1 rounded-full border-2 border-transparent">
                <div 
                  className="absolute inset-0 rounded-full border-2 border-transparent"
                  style={{
                    background: `conic-gradient(currentColor ${progressToNextLevel}%, transparent ${progressToNextLevel}% 100%)`,
                    WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                    mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                    WebkitMaskComposite: 'xor',
                    maskComposite: 'exclude',
                    padding: '2px',
                  }}
                />
              </div>
            </div>
            
            {showText && (
              <div className="flex flex-col">
                <span className="text-sm font-medium">{levelTitle}</span>
                <span className="text-xs text-muted-foreground">
                  {currentStreak} day{currentStreak !== 1 ? 's' : ''} streak
                </span>
              </div>
            )}
          </div>
        </TooltipTrigger>
        <TooltipContent>
          <div className="text-center">
            <p className="font-medium">Level {level} - {levelTitle}</p>
            {currentStreak > 0 && (
              <div className="mt-1 flex items-center justify-center gap-1 text-xs text-amber-500">
                <Flame className="h-3 w-3" />
                {currentStreak} day{currentStreak !== 1 ? 's' : ''} streak
              </div>
            )}
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
