'use client';

import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Trophy } from 'lucide-react';

interface BadgeItem {
  id: string;
  name: string;
  description: string;
  icon: string;
  earned: boolean;
  earnedAt?: string;
}

interface BadgesListProps {
  badges?: BadgeItem[];
  className?: string;
}

export function BadgesList({ badges, className = '' }: BadgesListProps) {
  if (!badges) {
    return (
      <div className={`grid grid-cols-2 gap-4 ${className}`}>
        {[...Array(4)].map((_, i) => (
          <div key={i} className="flex items-center space-x-3 p-3 border rounded-lg">
            <Skeleton className="h-10 w-10 rounded-full" />
            <div className="space-y-1">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-3 w-32" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (badges.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center">
        <Trophy className="h-12 w-12 text-muted-foreground/30 mb-4" />
        <h3 className="text-lg font-medium">No badges yet</h3>
        <p className="text-sm text-muted-foreground mt-1">
          Complete activities to earn badges
        </p>
      </div>
    );
  }

  return (
    <div className={`grid grid-cols-2 gap-4 ${className}`}>
      {badges.map((badge) => (
        <div 
          key={badge.id} 
          className={`flex items-start space-x-3 p-3 border rounded-lg transition-all ${
            badge.earned ? 'bg-card' : 'opacity-50'
          }`}
        >
          <div className={`p-2 rounded-full ${
            badge.earned ? 'bg-primary/10 text-primary' : 'bg-muted'
          }`}>
            <Trophy className="h-5 w-5" />
          </div>
          <div>
            <h4 className="font-medium">{badge.name}</h4>
            <p className="text-sm text-muted-foreground">
              {badge.description}
            </p>
            {badge.earned && badge.earnedAt && (
              <Badge variant="outline" className="mt-1 text-xs">
                Earned {new Date(badge.earnedAt).toLocaleDateString()}
              </Badge>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
