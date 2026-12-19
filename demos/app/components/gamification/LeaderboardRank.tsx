import React from 'react';
import { Trophy, Crown, Award, Star, Zap } from 'lucide-react';
import { cn } from '@/lib/utils';

interface LeaderboardRankProps {
  rank: number;
  totalUsers: number;
  className?: string;
  showLabel?: boolean;
  showPercentile?: boolean;
  size?: 'sm' | 'md' | 'lg';
  showCrown?: boolean;
}

export function LeaderboardRank({
  rank,
  totalUsers,
  className = '',
  showLabel = true,
  showPercentile = true,
  size = 'md',
  showCrown = true,
}: LeaderboardRankProps) {
  // Calculate percentile (lower is better, e.g., 1st place is better than 99% of users)
  const percentile = Math.round((rank / totalUsers) * 100);
  const isTop3 = rank <= 3;
  const isTop10 = rank <= 10;
  const isTop100 = rank <= 100;
  const isTopHalf = rank <= Math.ceil(totalUsers / 2);
  
  // Get rank badge based on position
  const getRankBadge = () => {
    if (rank === 1) {
      return (
        <div className={cn(
          'flex items-center justify-center rounded-full',
          'bg-gradient-to-br from-yellow-300 to-yellow-500 text-yellow-900',
          size === 'sm' ? 'h-6 w-6 text-xs' : size === 'lg' ? 'h-10 w-10 text-lg' : 'h-8 w-8',
          'relative overflow-hidden',
          'shadow-md shadow-yellow-500/20',
          'border border-yellow-300/50'
        )}>
          {showCrown ? (
            <Crown 
              className={cn(
                'fill-yellow-700',
                size === 'sm' ? 'h-3.5 w-3.5' : size === 'lg' ? 'h-5 w-5' : 'h-4 w-4'
              )} 
            />
          ) : (
            <span>{rank}</span>
          )}
          {/* Shine effect */}
          <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/30 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 -rotate-45 -translate-x-full group-hover:translate-x-full"></div>
        </div>
      );
    }
    
    if (rank === 2) {
      return (
        <div className={cn(
          'flex items-center justify-center rounded-full',
          'bg-gradient-to-br from-gray-300 to-gray-400 text-gray-700',
          size === 'sm' ? 'h-6 w-6 text-xs' : size === 'lg' ? 'h-10 w-10 text-lg' : 'h-8 w-8',
          'relative overflow-hidden',
          'shadow-md shadow-gray-400/20',
          'border border-gray-300/50'
        )}>
          {showCrown ? (
            <Award 
              className={cn(
                'fill-gray-600',
                size === 'sm' ? 'h-3.5 w-3.5' : size === 'lg' ? 'h-5 w-5' : 'h-4 w-4'
              )} 
            />
          ) : (
            <span>{rank}</span>
          )}
        </div>
      );
    }
    
    if (rank === 3) {
      return (
        <div className={cn(
          'flex items-center justify-center rounded-full',
          'bg-gradient-to-br from-amber-200 to-amber-400 text-amber-900',
          size === 'sm' ? 'h-6 w-6 text-xs' : size === 'lg' ? 'h-10 w-10 text-lg' : 'h-8 w-8',
          'relative overflow-hidden',
          'shadow-md shadow-amber-400/20',
          'border border-amber-300/50'
        )}>
          {showCrown ? (
            <Award 
              className={cn(
                'fill-amber-700',
                size === 'sm' ? 'h-3.5 w-3.5' : size === 'lg' ? 'h-5 w-5' : 'h-4 w-4'
              )} 
            />
          ) : (
            <span>{rank}</span>
          )}
        </div>
      );
    }
    
    if (isTop10) {
      return (
        <div className={cn(
          'flex items-center justify-center rounded-full',
          'bg-gradient-to-br from-blue-100 to-blue-200 text-blue-700',
          size === 'sm' ? 'h-6 w-6 text-xs' : size === 'lg' ? 'h-10 w-10 text-lg' : 'h-8 w-8',
          'shadow-sm shadow-blue-200/50',
          'border border-blue-200/50'
        )}>
          <span>{rank}</span>
        </div>
      );
    }
    
    if (isTop100) {
      return (
        <div className={cn(
          'flex items-center justify-center rounded-full',
          'bg-muted text-foreground/80',
          size === 'sm' ? 'h-6 w-6 text-xs' : size === 'lg' ? 'h-10 w-10 text-lg' : 'h-8 w-8',
          'border'
        )}>
          <span>{rank}</span>
        </div>
      );
    }
    
    return (
      <div className={cn(
        'flex items-center justify-center rounded-full',
        'bg-muted/50 text-muted-foreground',
        size === 'sm' ? 'h-6 w-6 text-[10px]' : size === 'lg' ? 'h-10 w-10' : 'h-8 w-8 text-sm',
        'border border-border/50'
      )}>
        <span>{rank}</span>
      </div>
    );
  };
  
  // Get rank label
  const getRankLabel = () => {
    if (rank === 1) return '1st Place';
    if (rank === 2) return '2nd Place';
    if (rank === 3) return '3rd Place';
    if (isTop10) return 'Top 10';
    if (isTop100) return 'Top 100';
    if (isTopHalf) return 'Top 50%';
    return 'Ranked';
  };
  
  // Get rank color class
  const getRankColor = () => {
    if (rank === 1) return 'text-yellow-600';
    if (rank === 2) return 'text-gray-600';
    if (rank === 3) return 'text-amber-700';
    if (isTop10) return 'text-blue-600';
    if (isTop100) return 'text-foreground';
    if (isTopHalf) return 'text-muted-foreground';
    return 'text-muted-foreground/70';
  };
  
  // Get rank icon
  const getRankIcon = () => {
    if (rank === 1) return <Trophy className="h-4 w-4 fill-yellow-500 text-yellow-500" />;
    if (rank <= 3) return <Award className="h-4 w-4" />;
    if (isTop10) return <Star className="h-4 w-4 fill-blue-300 text-blue-300" />;
    if (isTop100) return <Zap className="h-3 w-3 text-muted-foreground" />;
    return null;
  };

  return (
    <div className={cn('flex items-center gap-2 group', className)}>
      {getRankBadge()}
      
      <div className="flex flex-col">
        {showLabel && (
          <div className={cn("flex items-center gap-1 text-xs font-medium", getRankColor())}>
            {getRankIcon()}
            <span>{getRankLabel()}</span>
          </div>
        )}
        
        {showPercentile && (
          <div className="text-xs text-muted-foreground">
            Top {percentile}% of {totalUsers.toLocaleString()}
          </div>
        )}
      </div>
    </div>
  );
}
