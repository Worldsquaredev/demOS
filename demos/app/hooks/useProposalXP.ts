import { useCallback, useState, useEffect, useRef } from 'react';
import { useSession } from 'next-auth/react';
import { toast } from 'sonner';
import { proposalXPService } from '../lib/gamification/proposal-xp.service';
import { xpService } from '../lib/gamification/xp-service';
import { impactScoreService } from '../lib/gamification/impact-score.service';
import { XP_LEVELS, getLevelTitle, getLevelProgressPercentage, getNextMilestone } from '../lib/gamification/gamification-utils';

interface UserXPInfo {
  xp: number;
  level: number;
  nextLevelXP: number;
  progress: number;
  levelTitle: string;
  currentStreak: number;
  longestStreak: number;
  nextMilestone: {
    type: 'level' | 'streak';
    value: number;
    xpReward: number;
  } | null;
}

interface UseProposalXPReturn {
  // Tracking methods
  trackProposalView: (proposalId: string, duration?: number, completed?: boolean) => Promise<boolean>;
  trackProposalSign: (proposalId: string) => Promise<boolean>;
  trackProposalComment: (proposalId: string, commentId: string) => Promise<boolean>;
  trackProposalCreation: (proposalId: string) => Promise<boolean>;
  refreshImpactScore: (proposalId: string, reason: string) => Promise<{ score: number; metrics: any } | null>;
  // User XP info
  xpInfo: UserXPInfo | null;
  isLoading: boolean;
  error: Error | null;
  // Cooldown state
  isOnCooldown: (action: 'view' | 'sign' | 'comment' | 'create' | 'impact') => boolean;
  // Manual refresh
  refreshXP: () => Promise<void>;
}

// Cooldown durations in milliseconds
const COOLDOWNS = {
  view: 60 * 1000, // 1 minute
  sign: 5 * 60 * 1000, // 5 minutes
  comment: 2 * 60 * 1000, // 2 minutes
  create: 30 * 60 * 1000, // 30 minutes
  impact: 10 * 1000, // 10 seconds cooldown for impact score updates
} as const;

// Cooldown store
const cooldowns = new Map<string, number>();

type CooldownAction = 'view' | 'sign' | 'comment' | 'create' | 'impact';

// Helper to check cooldown
const checkCooldown = (action: CooldownAction): boolean => {
  const lastAction = cooldowns.get(action);
  if (!lastAction) return false;
  return Date.now() - lastAction < COOLDOWNS[action];
};

export function useProposalXP(
  externalXPInfo?: UserXPInfo | null,
  externalLoading?: boolean
): UseProposalXPReturn & {
  levelTitle: string;
  currentStreak: number;
  longestStreak: number;
  nextMilestone: { type: 'level' | 'streak'; value: number; xpReward: number } | null;
} {
  const { data: session, update: updateSession } = useSession();
  const userId = session?.user?.id;
  
  const [xpInfo, setXpInfo] = useState<UserXPInfo | null>(externalXPInfo ?? null);
  const [isLoading, setIsLoading] = useState<boolean>(externalLoading ?? false);
  const [error, setError] = useState<Error | null>(null);

  /**
   * No longer fetches user XP directly. XP info must be provided from useGamification or a parent hook/component.
   * If XP info is missing, shows loading/error state. This enforces a single source of truth and eliminates redundant fetches.
   */
  const fetchUserXP = useCallback(async () => {
    if (externalXPInfo !== undefined) {
      setXpInfo(externalXPInfo);
      setIsLoading(externalLoading ?? false);
      return;
    }
    // XP info must be provided externally; do not fetch here.
    setIsLoading(false);
    setError(new Error('XP info must be provided to useProposalXP (via useGamification or parent).'));
  }, [externalXPInfo, externalLoading]);

  // Initial fetch
  useEffect(() => {
    fetchUserXP();
  }, [fetchUserXP]);
  
  // Check if an action is on cooldown
  const isOnCooldown = useCallback((action: CooldownAction): boolean => {
    return checkCooldown(action);
  }, []);

  // Refresh impact score for a proposal
  const refreshImpactScore = useCallback(async (proposalId: string, reason: string) => {
    if (!proposalId || !reason) return null;
    if (isOnCooldown('impact')) return null;
    
    cooldowns.set('impact', Date.now());
    
    try {
      const result = await impactScoreService.updateProposalImpactScore(proposalId, reason);
      return {
        score: result.proposal.impactScore,
        metrics: result.metrics
      };
    } catch (err) {
      console.error('Error refreshing impact score:', err);
      return null;
    }
  }, [isOnCooldown]);

  // Return the hook values with proper typing
  return {
    xpInfo,
    isLoading,
    error,
    trackProposalView: useCallback(async (proposalId: string, duration: number = 0, completed: boolean = false) => {
      if (!userId) return false;
      if (isOnCooldown('view')) return false;
      
      cooldowns.set('view', Date.now());
      
      try {
        await proposalXPService.trackProposalView(userId, proposalId, duration, completed);
        await Promise.all([
          fetchUserXP(),
          refreshImpactScore(proposalId, 'view')
        ]);
        toast.success('XP Earned!', {
          description: 'You earned XP for viewing a proposal',
        });
        return true;
      } catch (err) {
        console.error('Error tracking proposal view:', err);
        return false;
      }
    }, [userId, fetchUserXP, isOnCooldown, refreshImpactScore]),
    
    trackProposalSign: useCallback(async (proposalId: string) => {
      if (!userId) return false;
      if (isOnCooldown('sign')) return false;
      
      cooldowns.set('sign', Date.now());
      
      try {
        await proposalXPService.trackProposalSign(userId, proposalId);
        await Promise.all([
          fetchUserXP(),
          refreshImpactScore(proposalId, 'sign')
        ]);
        toast.success('XP Earned!', {
          description: 'You earned XP for signing a proposal',
        });
        return true;
      } catch (err) {
        console.error('Error tracking proposal sign:', err);
        return false;
      }
    }, [userId, fetchUserXP, isOnCooldown, refreshImpactScore]),
    
    trackProposalComment: useCallback(async (proposalId: string, commentId: string) => {
      if (!userId) return false;
      if (isOnCooldown('comment')) return false;
      
      cooldowns.set('comment', Date.now());
      
      try {
        await proposalXPService.trackProposalComment(userId, proposalId, commentId);
        await Promise.all([
          fetchUserXP(),
          refreshImpactScore(proposalId, 'comment')
        ]);
        toast.success('XP Earned!', {
          description: 'You earned XP for commenting on a proposal',
        });
        return true;
      } catch (err) {
        console.error('Error tracking proposal comment:', err);
        return false;
      }
    }, [userId, fetchUserXP, isOnCooldown, refreshImpactScore]),
    
    trackProposalCreation: useCallback(async (proposalId: string) => {
      if (!userId) return false;
      if (isOnCooldown('create')) return false;
      
      cooldowns.set('create', Date.now());
      
      try {
        await proposalXPService.trackProposalCreation(userId, proposalId);
        await Promise.all([
          fetchUserXP(),
          refreshImpactScore(proposalId, 'create')
        ]);
        toast.success('XP Earned!', {
          description: 'You earned XP for creating a proposal',
        });
        return true;
      } catch (err) {
        console.error('Error tracking proposal creation:', err);
        return false;
      }
    }, [userId, fetchUserXP, isOnCooldown, refreshImpactScore]),
    
    refreshImpactScore,
    
    isOnCooldown,
    refreshXP: fetchUserXP,
    
    // Spread the xpInfo properties for backward compatibility
    levelTitle: xpInfo?.levelTitle || '',
    currentStreak: xpInfo?.currentStreak || 0,
    longestStreak: xpInfo?.longestStreak || 0,
    nextMilestone: xpInfo?.nextMilestone || null,
  };


}
