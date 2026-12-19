import { useEffect } from 'react';
import { useRouter } from 'next/router';
import { ActivityType } from './gamification.types';
import { impactScoreService } from './impact-score.service';

/**
 * Hook to handle impact score updates for a proposal
 * @param proposalId The ID of the proposal to track
 * @param activityType The type of activity that triggered the update
 * @param metadata Additional metadata about the activity
 */
export function useImpactScore(
  proposalId: string | undefined,
  activityType?: ActivityType,
  metadata: Record<string, any> = {}
) {
  const router = useRouter();

  useEffect(() => {
    if (!proposalId || !activityType) return;

    // Only update score for relevant activity types
    const relevantActivities: ActivityType[] = [
      ActivityType.VIEWED_PROPOSAL,
      ActivityType.SIGNED_PROPOSAL,
      ActivityType.CREATED_PROPOSAL,
      ActivityType.COMMENTED_ON_PROPOSAL,
      ActivityType.FIRST_COMMENT_ON_PROPOSAL,
      ActivityType.EDITED_PROPOSAL,
      ActivityType.SHARED_PROPOSAL,
    ];

    if (relevantActivities.includes(activityType)) {
      const updateScore = async () => {
        try {
          await impactScoreService.updateProposalImpactScore(
            proposalId,
            activityType,
            metadata
          );
          // Optionally refresh data if needed
          router.replace(router.asPath);
        } catch (error) {
          console.error('Failed to update impact score:', error);
        }
      };

      updateScore();
    }
  }, [proposalId, activityType, metadata, router]);

  // Return the impact score service for manual updates if needed
  return { impactScoreService };
}
