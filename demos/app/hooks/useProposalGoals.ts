import { useEffect } from 'react';
import { useSession } from 'next-auth/react';
import { useTrackGoal } from './useGoals';
import { ActivityType } from '../lib/gamification/gamification.types';

interface ProposalGoalsProps {
  proposalId: string;
  isViewing?: boolean;
  hasCommented?: boolean;
  hasSigned?: boolean;
  hasShared?: boolean;
}

/**
 * Tracks goal progress for proposal interactions.
 *
 * Only interactions that map to a real GoalType metric are tracked:
 * - signing a proposal   -> PROPOSALS_SIGNED (activityType: SIGNED_PROPOSAL)
 * - commenting           -> COMMENTS_MADE   (activityType: COMMENTED)
 *
 * Viewing and sharing have no corresponding GoalType in the goal contract
 * (see lib/gamification/goal.types.ts and goal.service.ts definitions), so
 * they intentionally do not create/update goal progress. The props are kept
 * in the interface for callers like ProposalGoalTracker.
 */
export function useProposalGoals({
  proposalId,
  hasCommented = false,
  hasSigned = false,
}: ProposalGoalsProps) {
  const { data: session } = useSession();
  const trackGoal = useTrackGoal();

  // Track when a user signs a proposal
  useEffect(() => {
    if (hasSigned && session?.user?.id) {
      trackGoal('PROPOSALS_SIGNED', {
        activityType: ActivityType.SIGNED_PROPOSAL,
        metadata: { proposalId },
      });
    }
  }, [hasSigned, proposalId, session?.user?.id, trackGoal]);

  // Track when a user comments on a proposal
  useEffect(() => {
    if (hasCommented && session?.user?.id) {
      trackGoal('COMMENTS_MADE', {
        activityType: ActivityType.COMMENTED,
        metadata: { proposalId },
      });
    }
  }, [hasCommented, proposalId, session?.user?.id, trackGoal]);

  return null;
}
