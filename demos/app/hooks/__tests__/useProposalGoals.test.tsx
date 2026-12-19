import { renderHook, act } from '@testing-library/react';
import { useProposalGoals } from '../useProposalGoals';
import { useSession } from 'next-auth/react';
import { useTrackGoal } from '../useGoals';

// Mock the required hooks
jest.mock('next-auth/react');
jest.mock('../useGoals');

describe('useProposalGoals', () => {
  const mockTrackGoal = jest.fn();
  const mockUseSession = useSession as jest.Mock;
  const mockUseTrackGoal = useTrackGoal as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    mockUseSession.mockReturnValue({
      data: { user: { id: 'user-123' } },
      status: 'authenticated',
    });
    mockUseTrackGoal.mockReturnValue(mockTrackGoal);
  });

  it('does not track views (no GoalType metric for viewing)', () => {
    const { rerender } = renderHook(
      ({ isViewing }) => useProposalGoals({ proposalId: 'proposal-1', isViewing }),
      { initialProps: { isViewing: false } }
    );

    // Update to trigger any effects
    rerender({ isViewing: true });

    // VIEWED_PROPOSAL is an ActivityType, not a GoalType — no goal progress
    expect(mockTrackGoal).not.toHaveBeenCalled();
  });

  it('tracks when a proposal is signed', () => {
    const { rerender } = renderHook(
      ({ hasSigned }) => useProposalGoals({ proposalId: 'proposal-1', hasSigned }),
      { initialProps: { hasSigned: false } }
    );

    // Update to trigger the effect
    rerender({ hasSigned: true });

    // Should track the sign against the PROPOSALS_SIGNED goal metric
    expect(mockTrackGoal).toHaveBeenCalledWith('PROPOSALS_SIGNED', {
      activityType: 'SIGNED_PROPOSAL',
      metadata: { proposalId: 'proposal-1' },
    });
  });

  it('tracks when a comment is made', () => {
    const { rerender } = renderHook(
      ({ hasCommented }) => useProposalGoals({ proposalId: 'proposal-1', hasCommented }),
      { initialProps: { hasCommented: false } }
    );

    // Update to trigger the effect
    rerender({ hasCommented: true });


    // Should track the comment against the COMMENTS_MADE goal metric
    expect(mockTrackGoal).toHaveBeenCalledWith('COMMENTS_MADE', {
      activityType: 'COMMENTED',
      metadata: { proposalId: 'proposal-1' },
    });
  });

  it('does not track shares (no GoalType metric for sharing)', () => {
    const { rerender } = renderHook(
      ({ hasShared }) => useProposalGoals({ proposalId: 'proposal-1', hasShared }),
      { initialProps: { hasShared: false } }
    );

    // Update to trigger any effects
    rerender({ hasShared: true });

    // SHARED_PROPOSAL is an ActivityType, not a GoalType — no goal progress
    expect(mockTrackGoal).not.toHaveBeenCalled();
  });

  it('does not track when user is not authenticated', () => {
    mockUseSession.mockReturnValue({ data: null, status: 'unauthenticated' });

    const { rerender } = renderHook(
      ({ isViewing }) => useProposalGoals({ proposalId: 'proposal-1', isViewing }),
      { initialProps: { isViewing: true } }
    );

    // Should not track anything
    expect(mockTrackGoal).not.toHaveBeenCalled();
  });
});
