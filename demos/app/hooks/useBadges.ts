'use client';

import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import type { BadgeType, BadgeTier } from '@/lib/gamification/badge.types';

export interface BadgeProgress {
  type: BadgeType;
  progress: number;
  unlocked: boolean;
  unlockedAt: Date | null;
  criteria: {
    action: string;
    count: number;
  };
}

export function useBadges(
  externalBadges?: BadgeProgress[],
  externalLoading?: boolean
) {
  const { data: session } = useSession();
  const [badges, setBadges] = useState<BadgeProgress[]>(externalBadges || []);
  const [isLoading, setIsLoading] = useState(externalLoading ?? true);
  const [error, setError] = useState<Error | null>(null);

  const fetchBadges = async () => {
    if (!session?.user?.id) return;
    
    setIsLoading(true);
    try {
      const response = await fetch('/api/badges');
      if (!response.ok) {
        throw new Error('Failed to fetch badges');
      }
      const data = await response.json();
      setBadges(data.badges);
    } catch (err) {
      console.error('Error fetching badges:', err);
      setError(err instanceof Error ? err : new Error('Failed to load badges'));
    } finally {
      setIsLoading(false);
    }
  };

  const awardBadge = async (badgeType: BadgeType) => {
    if (!session?.user?.id) return false;
    
    try {
      const response = await fetch('/api/badges', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ badgeType }),
      });
      
      if (!response.ok) {
        throw new Error('Failed to award badge');
      }
      
      // Refresh badges after awarding
      await fetchBadges();
      return true;
      
    } catch (err) {
      console.error('Error awarding badge:', err);
      return false;
    }
  };

  // Fetch badges on mount and when session changes
  useEffect(() => {
    if (externalBadges !== undefined) {
      setBadges(externalBadges);
      setIsLoading(externalLoading ?? false);
      return;
    }
    if (session?.user?.id) {
      fetchBadges();
    }
  }, [session?.user?.id, externalBadges, externalLoading]);

  // Get badges by tier
  const getBadgesByTier = (tier: BadgeTier) => {
    // This is a simplified example - you'd want to map badge types to tiers
    // based on your actual implementation
    const tierMap: Record<BadgeTier, BadgeType[]> = {
      BRONZE: [
        'FIRST_SIGN',
        'FIRST_COMMENT',
      ],
      SILVER: [
        'FIRST_PROPOSAL',
        'WEEKLY_STREAK',
      ],
      GOLD: [
        'COMMUNITY_BUILDER',
        'DEDICATED_CITIZEN',
      ],
      PLATINUM: [
        'PROPOSAL_MASTER',
        'COMMUNITY_LEADER',
      ],
      DIAMOND: [
        'CIVIC_CHAMPION',
        'DEMOCRACY_CHAMPION',
      ],
    };

    return badges.filter(badge => tierMap[tier].includes(badge.type));
  };

  // Get recently unlocked badges
  const getRecentBadges = (limit = 5) => {
    return badges
      .filter(badge => badge.unlocked && badge.unlockedAt)
      .sort((a, b) => (b.unlockedAt?.getTime() || 0) - (a.unlockedAt?.getTime() || 0))
      .slice(0, limit);
  };

  // Check if a specific badge is unlocked
  const isBadgeUnlocked = (badgeType: BadgeType) => {
    return badges.some(badge => badge.type === badgeType && badge.unlocked);
  };

  // Get progress for a specific badge
  const getBadgeProgress = (badgeType: BadgeType) => {
    const badge = badges.find(b => b.type === badgeType);
    return badge ? badge.progress : 0;
  };

  return {
    badges,
    isLoading,
    error,
    fetchBadges,
    awardBadge,
    getBadgesByTier,
    getRecentBadges,
    isBadgeUnlocked,
    getBadgeProgress,
  };
}
