'use client';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';

// Define badge types locally since they're not exported from @prisma/client
export type BadgeType = 
  | 'FIRST_SIGN'
  | 'FIRST_COMMENT'
  | 'FIRST_PROPOSAL'
  | 'WEEKLY_STREAK'
  | 'COMMUNITY_BUILDER'
  | 'DEDICATED_CITIZEN'
  | 'PROPOSAL_MASTER'
  | 'COMMENT_CONTRIBUTOR'
  | 'EARLY_ADOPTER'
  | 'COMMUNITY_LEADER';

type BadgeTier = 'BRONZE' | 'SILVER' | 'GOLD' | 'PLATINUM';

interface BadgeProgress {
  type: BadgeType;
  progress: number;
  unlocked: boolean;
  unlockedAt: Date | null;
  criteria: {
    action: string;
    count: number;
  };
}

import { useGamification } from '@/hooks/useGamification';
import { useBadges } from '@/hooks/useBadges';

// Use badges from gamification context if available
// Helper to convert Badge[] to BadgeProgress[] shape
function convertBadgesToProgress(badges: any[]): any[] {
  return badges.map(badge => ({
    ...badge,
    progress: badge.progress ?? 0,
    unlocked: badge.unlocked ?? true,
    unlockedAt: badge.unlockedAt ?? null,
    criteria: badge.criteria ?? { action: '', count: 0 },
  }));
}

export function useBadgeContext() {
  const { badges, loadingBadges } = useGamification();
  const badgeProgress = badges ? convertBadgesToProgress(badges) : [];
  const badgeHook = useBadges(badgeProgress, loadingBadges);
  return badgeHook;
}


export function BadgesSection() {
  const { 
    badges, 
    isLoading, 
    getBadgesByTier, 
    getRecentBadges 
  } = useBadgeContext() as {
    badges: BadgeProgress[];
    isLoading: boolean;
    getBadgesByTier: (tier: BadgeTier) => BadgeProgress[];
    getRecentBadges: (limit?: number) => BadgeProgress[];
  };

  const recentBadges = getRecentBadges(3);
  
  const badgeTiers: { tier: BadgeTier; title: string; description: string }[] = [
    {
      tier: 'BRONZE',
      title: 'Bronze Badges',
      description: 'Earn these by getting started with the platform',
    },
    {
      tier: 'SILVER',
      title: 'Silver Badges',
      description: 'Achieve these through consistent participation',
    },
    {
      tier: 'GOLD',
      title: 'Gold Badges',
      description: 'Reach these through exceptional contributions',
    },
    {
      tier: 'PLATINUM',
      title: 'Platinum Badges',
      description: 'The highest honors for platform leaders',
    },
  ];

  if (isLoading) {
    return (
      <div className="space-y-8">
        {[1, 2, 3, 4].map((i) => (
          <Card key={i}>
            <CardHeader>
              <Skeleton className="h-6 w-48" />
              <Skeleton className="h-4 w-64" />
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((j) => (
                  <div key={j} className="flex flex-col items-center space-y-2">
                    <Skeleton className="h-20 w-20 rounded-full" />
                    <Skeleton className="h-4 w-16" />
                    <Skeleton className="h-2 w-full" />
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Recent Badges */}
      {recentBadges.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Recently Earned Badges</CardTitle>
            <CardDescription>Your most recent achievements</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-4">
                {recentBadges.map((badge: BadgeProgress) => (
                <div key={badge.type} className="flex flex-col items-center">
                  <div className="relative">
                    <div className="h-16 w-16 rounded-full bg-muted flex items-center justify-center">
                      <span className="text-2xl">
                        {getBadgeEmoji(badge.type as BadgeType)}
                      </span>
                    </div>
                    <div className="absolute -top-1 -right-1">
                      <Badge variant="outline" className="rounded-full">
                        New
                      </Badge>
                    </div>
                  </div>
                  <span className="mt-2 text-sm font-medium text-center">
                    {formatBadgeName(badge.type)}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Badges by Tier */}
      {badgeTiers.map(({ tier, title, description }) => {
        const tierBadges = getBadgesByTier(tier as BadgeTier);
        
        return (
          <Card key={tier}>
            <CardHeader>
              <CardTitle>{title}</CardTitle>
              <CardDescription>{description}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
                {tierBadges.map((badge) => (
                  <BadgeCard 
                    key={badge.type} 
                    badge={badge}
                    tier={tier}
                  />
                ))}
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

function BadgeCard({ badge, tier }: { badge: BadgeProgress; tier: BadgeTier }) {
  const tierColors: Record<BadgeTier, string> = {
    BRONZE: 'bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-amber-200',
    SILVER: 'bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200',
    GOLD: 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-800 dark:text-yellow-200',
    PLATINUM: 'bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-200',
  };

  return (
    <div className="flex flex-col items-center text-center">
      <div className={`relative mb-2 h-20 w-20 rounded-full flex items-center justify-center ${badge.unlocked ? tierColors[tier] : 'bg-muted'}`}>
        <span className="text-2xl">
          {getBadgeEmoji(badge.type as BadgeType, badge.unlocked)}
        </span>
        {!badge.unlocked && (
          <div className="absolute inset-0 rounded-full bg-black/50 flex items-center justify-center">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-6 w-6 text-white"
            >
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            </svg>
          </div>
        )}
      </div>
      <h4 className="font-medium">{formatBadgeName(badge.type)}</h4>
      {!badge.unlocked && (
        <div className="mt-2 w-full">
          <p className="text-xs text-muted-foreground mb-1">
            {getBadgeCriteria(badge.type as BadgeType)}
          </p>
          <Progress value={badge.progress} className="h-1.5" />
          <p className="text-xs text-muted-foreground mt-1">
            {badge.progress}% complete
          </p>
        </div>
      )}
    </div>
  );
}

function formatBadgeName(badgeType: string): string {
  return badgeType
    .split('_')
    .map(word => word.charAt(0) + word.slice(1).toLowerCase())
    .join(' ');
}

function getBadgeEmoji(badgeType: string, unlocked: boolean = true): string {
  if (!unlocked) return '🔒';
  
  // Type assertion since we know the badge type is valid
  const type = badgeType as BadgeType;
  
  const emojis: Record<BadgeType, string> = {
    FIRST_SIGN: '✍️',
    FIRST_COMMENT: '💬',
    FIRST_PROPOSAL: '📝',
    WEEKLY_STREAK: '🔥',
    COMMUNITY_BUILDER: '🤝',
    DEDICATED_CITIZEN: '🏛️',
    PROPOSAL_MASTER: '🏆',
    COMMENT_CONTRIBUTOR: '💡',
    EARLY_ADOPTER: '🚀',
    COMMUNITY_LEADER: '👑',
  };
  
  return emojis[type] || '🎖️';
}

function getBadgeCriteria(badgeType: string): string {
  // Type assertion since we know the badge type is valid
  const type = badgeType as BadgeType;
  
  const criteria: Record<BadgeType, string> = {
    FIRST_SIGN: 'Sign your first proposal',
    FIRST_COMMENT: 'Leave your first comment',
    FIRST_PROPOSAL: 'Create your first proposal',
    WEEKLY_STREAK: 'Be active for 7 days in a row',
    COMMUNITY_BUILDER: 'Get 10 likes on your comments',
    DEDICATED_CITIZEN: 'Participate in 10 proposals',
    PROPOSAL_MASTER: 'Create 5 successful proposals',
    COMMENT_CONTRIBUTOR: 'Leave 20 helpful comments',
    EARLY_ADOPTER: 'Join in the first month',
    COMMUNITY_LEADER: 'Reach level 10',
  };
  
  return criteria[type] || 'Complete specific actions to earn this badge';
}

