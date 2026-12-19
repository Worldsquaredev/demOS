'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';

type BadgeType = 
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

// Mock implementation - replace with actual API calls
const useBadges = () => {
  const [badges, setBadges] = useState<BadgeProgress[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  // Mock data - replace with actual API call
  const fetchBadges = async () => {
    try {
      setIsLoading(true);
      // Simulate API call
      await new Promise(resolve => setTimeout(resolve, 500));
      
      // Mock data
      const mockBadges: BadgeProgress[] = [
        {
          type: 'FIRST_SIGN',
          progress: 100,
          unlocked: true,
          unlockedAt: new Date(),
          criteria: { action: 'SIGN', count: 1 }
        },
        {
          type: 'FIRST_COMMENT',
          progress: 50,
          unlocked: false,
          unlockedAt: null,
          criteria: { action: 'COMMENT', count: 1 }
        },
        // Add more mock badges as needed
      ];
      
      setBadges(mockBadges);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch badges'));
      console.error('Error fetching badges:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchBadges();
  }, []);

  const getBadgesByTier = (tier: BadgeTier) => {
    // Simple mapping of badge types to tiers
    const tierMap: Record<BadgeTier, BadgeType[]> = {
      BRONZE: ['FIRST_SIGN', 'FIRST_COMMENT', 'FIRST_PROPOSAL'],
      SILVER: ['WEEKLY_STREAK', 'COMMUNITY_BUILDER'],
      GOLD: ['DEDICATED_CITIZEN', 'COMMENT_CONTRIBUTOR'],
      PLATINUM: ['PROPOSAL_MASTER', 'COMMUNITY_LEADER', 'EARLY_ADOPTER']
    };
    
    return badges.filter(badge => tierMap[tier].includes(badge.type));
  };

  const getRecentBadges = (limit: number = 3) => {
    return badges
      .filter(badge => badge.unlocked && badge.unlockedAt)
      .sort((a, b) => (b.unlockedAt?.getTime() || 0) - (a.unlockedAt?.getTime() || 0))
      .slice(0, limit);
  };

  const isBadgeUnlocked = (badgeType: BadgeType) => {
    return badges.some(badge => badge.type === badgeType && badge.unlocked);
  };

  const getBadgeProgress = (badgeType: BadgeType) => {
    const badge = badges.find(b => b.type === badgeType);
    return badge ? badge.progress : 0;
  };

  const awardBadge = async (badgeType: BadgeType) => {
    try {
      // In a real implementation, this would be an API call
      await new Promise(resolve => setTimeout(resolve, 300));
      
      // Check if badge already exists
      if (!badges.some(b => b.type === badgeType)) {
        const newBadge: BadgeProgress = {
          type: badgeType,
          progress: 100,
          unlocked: true,
          unlockedAt: new Date(),
          criteria: { action: badgeType, count: 1 }
        };
        
        setBadges(prev => [...prev, newBadge]);
      }
      
      return true;
    } catch (err) {
      console.error('Error awarding badge:', err);
      return false;
    }
  };

  return {
    badges,
    isLoading,
    error,
    fetchBadges,
    getBadgesByTier,
    getRecentBadges,
    isBadgeUnlocked,
    getBadgeProgress,
    awardBadge
  };
};

interface BadgeContextType {
  badges: BadgeProgress[];
  isLoading: boolean;
  error: Error | null;
  awardBadge: (badgeType: BadgeType) => Promise<boolean>;
  getBadgesByTier: (tier: BadgeTier) => BadgeProgress[];
  getRecentBadges: (limit?: number) => BadgeProgress[];
  isBadgeUnlocked: (badgeType: BadgeType) => boolean;
  getBadgeProgress: (badgeType: BadgeType) => number;
  fetchBadges: () => Promise<void>;
}

const BadgeContext = createContext<BadgeContextType | undefined>(undefined);

export function BadgeProvider({ children }: { children: React.ReactNode }) {
  const { data: session } = useSession();
  const { toast } = useToast();
  const [newBadges, setNewBadges] = useState<any[]>([]);
  
  const {
    badges,
    isLoading,
    error,
    fetchBadges,
    getBadgesByTier,
    getRecentBadges,
    isBadgeUnlocked,
    getBadgeProgress,
    awardBadge: awardBadgeBase,
  } = useBadges();

  // Track newly awarded badges
  const awardBadge = async (badgeType: BadgeType) => {
    const success = await awardBadgeBase(badgeType);
    if (success) {
      // Refresh badges to get the latest data
      await fetchBadges();
      
      // Find the newly awarded badge
      const newBadge = badges.find(b => b.type === badgeType && b.unlocked);
      if (newBadge) {
        setNewBadges(prev => [...prev, newBadge]);
      }
    }
    return success;
  };

  // Prepare the context value
  const contextValue: BadgeContextType = {
    badges,
    isLoading,
    error,
    fetchBadges,
    getBadgesByTier,
    getRecentBadges,
    isBadgeUnlocked,
    getBadgeProgress,
    awardBadge,
  };

  // Handle new badge notifications
  useEffect(() => {
    if (newBadges.length > 0) {
      const badge = newBadges[0];
      
      // Show toast notification
      toast({
        title: '🎉 New Badge Unlocked!',
        description: `You've earned the "${badge.type.replace(/_/g, ' ')}" badge!`,
        duration: 5000,
      });
      
      // Remove the badge from the queue after showing the notification
      const timer = setTimeout(() => {
        setNewBadges(prev => prev.slice(1));
      }, 5000);
      
      return () => clearTimeout(timer);
    }
  }, [newBadges, toast]);

  // Check for new badges on mount and when user changes
  useEffect(() => {
    if (session?.user?.id) {
      fetchBadges();
    }
  }, [session?.user?.id, fetchBadges]);

  const value = {
    badges,
    isLoading,
    error,
    awardBadge,
    getBadgesByTier,
    getRecentBadges,
    isBadgeUnlocked,
    getBadgeProgress,
  };

  // Simple notification component since we don't have BadgeNotification
  const Notification = ({ badge, onDismiss }: { badge: BadgeProgress; onDismiss: () => void }) => (
    <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg p-4 max-w-sm border border-gray-200 dark:border-gray-700">
      <div className="flex items-start">
        <div className="flex-shrink-0 pt-0.5">
          <div className="h-10 w-10 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center">
            <span className="text-xl">🎉</span>
          </div>
        </div>
        <div className="ml-3 flex-1">
          <p className="text-sm font-medium text-gray-900 dark:text-gray-100">New Badge Unlocked!</p>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            You've earned the {formatBadgeName(badge.type)} badge!
          </p>
          <div className="mt-2">
            <Button variant="outline" size="sm" onClick={onDismiss}>
              Dismiss
            </Button>
          </div>
        </div>
      </div>
    </div>
  );

  const formatBadgeName = (badgeType: string) => {
    return badgeType
      .split('_')
      .map(word => word.charAt(0) + word.slice(1).toLowerCase())
      .join(' ');
  };

  return (
    <BadgeContext.Provider value={contextValue}>
      {children}
      
      {/* Show badge notifications */}
      {newBadges.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50">
          <Notification 
            badge={newBadges[0]} 
            onDismiss={() => setNewBadges(prev => prev.slice(1))} 
          />
        </div>
      )}
    </BadgeContext.Provider>
  );
}

export const useBadgeContext = () => {
  const context = useContext(BadgeContext);
  if (context === undefined) {
    throw new Error('useBadgeContext must be used within a BadgeProvider');
  }
  return context;
};
