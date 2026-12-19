import { useMutation, useQuery, UseQueryResult } from '@tanstack/react-query';
import { useSession } from 'next-auth/react';

interface TrackViewParams {
  duration?: number;
  completed?: boolean;
}

interface TrackViewResponse {
  success: boolean;
  xpEarned: number;
}

interface XPStats {
  totalXPEarned: number;
  totalActivities: number;
}

interface UseProposalXPApiReturn {
  trackView: {
    mutate: (params: TrackViewParams) => void;
    isPending: boolean;
    error: Error | null;
  };
  xpStats: XPStats | undefined;
  isLoadingStats: boolean;
  errorStats: Error | null;
}

export function useProposalXPApi(proposalId: string): UseProposalXPApiReturn {
  const { data: session } = useSession();
  const baseUrl = `/api/proposals/${proposalId}/xp`;

  // Track a view/visit to a proposal
  const trackView = useMutation<TrackViewResponse, Error, TrackViewParams>({
    mutationFn: async ({ duration = 0, completed = false }) => {
      if (!session?.user?.id) {
        throw new Error('User not authenticated');
      }

      const response = await fetch(baseUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ duration, completed }),
      });

      if (!response.ok) {
        throw new Error('Failed to track view');
      }

      return response.json();
    },
    onError: (error: Error) => {
      console.error('Error tracking view:', error);
    },
  });

  // Get XP stats for the proposal
  const { 
    data: xpStats, 
    isLoading: isLoadingStats, 
    error: errorStats 
  } = useQuery<XPStats, Error>({
    queryKey: ['proposalXpStats', proposalId],
    queryFn: async () => {
      const response = await fetch(baseUrl);
      if (!response.ok) {
        throw new Error('Failed to fetch XP stats');
      }
      return response.json();
    },
    enabled: !!session?.user?.id,
  });

  return {
    trackView: {
      mutate: trackView.mutate,
      isPending: trackView.isPending,
      error: trackView.error,
    },
    xpStats,
    isLoadingStats,
    errorStats: errorStats || null,
  };
}
