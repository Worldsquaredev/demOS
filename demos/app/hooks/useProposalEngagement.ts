'use client';

import { useProposalXP } from './useProposalXP';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useToast } from '@/components/ui/use-toast';

export function useProposalEngagement(proposalId: string) {
  const { data: session } = useSession();
  const { toast } = useToast();
  const [isViewing, setIsViewing] = useState(false);
  const [viewDuration, setViewDuration] = useState(0);
  const [hasCompletedView, setHasCompletedView] = useState(false);
  const viewIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  
  // Get XP tracking functions
  const {
    trackProposalView,
    trackProposalSign,
    trackProposalComment,
    trackProposalCreation,
    isOnCooldown,
    xpInfo,
    isLoading: isLoadingXP,
    error: xpError,
    refreshXP,
  } = useProposalXP();

  // Track view time when component mounts/updates
  useEffect(() => {
    if (!session?.user?.id) return;

    const startTrackingView = () => {
      if (isViewing) return;
      
      setIsViewing(true);
      const startTime = Date.now();
      
      // Update view duration every second
      viewIntervalRef.current = setInterval(() => {
        const duration = Math.floor((Date.now() - startTime) / 1000);
        setViewDuration(duration);
        
        // Award XP for viewing milestones
        if (duration >= 30 && !hasCompletedView) {
          setHasCompletedView(true);
          trackProposalView(proposalId, duration, true);
        } else if (duration > 0 && duration % 10 === 0) {
          trackProposalView(proposalId, duration, false);
        }
      }, 1000);
      
      // Initial view tracking
      trackProposalView(proposalId, 0, false);
    };
    
    const stopTrackingView = () => {
      if (!isViewing) return;
      
      if (viewIntervalRef.current) {
        clearInterval(viewIntervalRef.current);
        viewIntervalRef.current = null;
      }
      
      // Track the final view duration
      if (viewDuration > 0) {
        trackProposalView(proposalId, viewDuration, hasCompletedView);
      }
      
      setIsViewing(false);
    };
    
    // Start tracking when component mounts
    startTrackingView();
    
    // Clean up on unmount
    return () => {
      stopTrackingView();
    };
  }, [proposalId, session?.user?.id, isViewing, viewDuration, hasCompletedView, trackProposalView]);
  
  // Handle errors
  useEffect(() => {
    if (xpError) {
      console.error('XP Error:', xpError);
      toast({
        title: 'Error',
        description: 'Failed to update engagement data',
        variant: 'destructive',
      });
    }
  }, [xpError, toast]);

  // Track when a user signs a proposal
  const handleSign = useCallback(async (onSuccess?: () => void) => {
    if (!session?.user?.id) {
      toast({
        title: 'Sign In Required',
        description: 'You need to be signed in to sign this proposal.',
        variant: 'default',
      });
      return false;
    }

    if (isOnCooldown('sign')) {
      toast({
        title: 'Cooldown Active',
        description: 'Please wait before signing another proposal.',
        variant: 'default',
      });
      return false;
    }

    try {
      await trackProposalSign(proposalId);
      
      if (onSuccess) {
        onSuccess();
      }
      
      toast({
        title: 'Signed!',
        description: 'Your signature has been added to this proposal.',
        variant: 'default',
      });
      
      return true;
    } catch (error) {
      console.error('Error signing proposal:', error);
      toast({
        title: 'Error',
        description: 'Failed to sign the proposal. Please try again.',
        variant: 'destructive',
      });
      return false;
    }
  }, [proposalId, session?.user?.id, isOnCooldown, trackProposalSign, toast]);

  // Track when a user comments on a proposal
  const handleComment = useCallback(async (commentId: string) => {
    if (!session?.user?.id) {
      toast({
        title: 'Sign In Required',
        description: 'You need to be signed in to comment.',
        variant: 'default',
      });
      return false;
    }

    if (isOnCooldown('comment')) {
      toast({
        title: 'Cooldown Active',
        description: 'Please wait before commenting again.',
        variant: 'default',
      });
      return false;
    }

    try {
      await trackProposalComment(proposalId, commentId);
      return true;
    } catch (error) {
      console.error('Error tracking comment:', error);
      return false;
    }
  }, [proposalId, session?.user?.id, isOnCooldown, trackProposalComment, toast]);

  // Track when a user creates a proposal
  const trackCreation = useCallback(async () => {
    if (!session?.user?.id) return false;

    if (isOnCooldown('create')) {
      toast({
        title: 'Cooldown Active',
        description: 'Please wait before creating another proposal.',
        variant: 'default',
      });
      return false;
    }

    try {
      await trackProposalCreation(proposalId);
      return true;
    } catch (error) {
      console.error('Error tracking proposal creation:', error);
      return false;
    }
  }, [proposalId, session?.user?.id, isOnCooldown, trackProposalCreation, toast]);

  return {
    // State
    isViewing,
    viewDuration,
    hasCompletedView,
    isOnCooldown,
    xpInfo,
    isLoading: isLoadingXP,
    error: xpError,
    
    // Actions
    handleSign,
    handleComment,
    trackCreation,
    refreshXP,
  };
}
