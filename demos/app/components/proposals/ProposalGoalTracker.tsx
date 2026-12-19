'use client';

import { useProposalGoals } from '@/hooks/useProposalGoals';

interface ProposalGoalTrackerProps {
  proposalId: string;
  isViewing?: boolean;
  hasCommented?: boolean;
  hasSigned?: boolean;
  hasShared?: boolean;
}

export function ProposalGoalTracker({
  proposalId,
  isViewing = true,
  hasCommented = false,
  hasSigned = false,
  hasShared = false,
}: ProposalGoalTrackerProps) {
  // Delegate goal tracking to the shared proposal-goals hook
  useProposalGoals({
    proposalId,
    isViewing,
    hasCommented,
    hasSigned,
    hasShared,
  });

  return null; // This is a utility component that doesn't render anything
}
