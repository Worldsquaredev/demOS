'use client';

import React, { useEffect, useRef } from 'react';
import { useProposalEngagement } from '@/hooks/useProposalEngagement';
import { useInView } from 'react-intersection-observer';

interface ProposalEngagementTrackerProps {
  proposalId: string;
  onViewStart?: () => void;
  onViewEnd?: (duration: number) => void;
  onSign?: () => void;
  onComment?: (commentId: string) => void;
  onCreation?: () => void;
  children?: React.ReactNode;
}

export function ProposalEngagementTracker({
  proposalId,
  onViewStart,
  onViewEnd,
  onSign,
  onComment,
  onCreation,
  children,
}: ProposalEngagementTrackerProps) {
  const { ref, inView } = useInView({
    threshold: 0.1, // Trigger when 10% of the element is in view
    triggerOnce: false, // Track every time element comes into view
  });
  
  const wasInView = useRef(false);
  const viewStartTime = useRef<number | null>(null);
  const totalViewTime = useRef(0);
  const hasCompletedView = useRef(false);
  const viewInterval = useRef<ReturnType<typeof setInterval> | null>(null);
  
  const {
    isViewing,
    viewDuration,
    hasCompletedView: hasCompletedViewFromHook,
    isOnCooldown,
    xpInfo,
    isLoading,
    error,
    handleSign,
    handleComment,
    trackCreation,
    refreshXP,
  } = useProposalEngagement(proposalId);

  // Track view time when component is in view
  useEffect(() => {
    if (inView && !wasInView.current) {
      // Just came into view
      wasInView.current = true;
      viewStartTime.current = Date.now();
      
      if (onViewStart) {
        onViewStart();
      }
      
      // Start tracking view time
      viewInterval.current = setInterval(() => {
        if (viewStartTime.current) {
          const duration = Math.floor((Date.now() - viewStartTime.current) / 1000);
          totalViewTime.current = duration;
          
          // Check if view is complete (30 seconds)
          if (duration >= 30 && !hasCompletedView.current) {
            hasCompletedView.current = true;
            if (onViewEnd) {
              onViewEnd(duration);
            }
          }
        }
      }, 1000);
    } else if (!inView && wasInView.current) {
      // Just went out of view
      wasInView.current = false;
      
      // Clear the interval
      if (viewInterval.current) {
        clearInterval(viewInterval.current);
        viewInterval.current = null;
      }
      
      // Track the view end
      if (viewStartTime.current) {
        const duration = Math.floor((Date.now() - viewStartTime.current) / 1000);
        if (onViewEnd) {
          onViewEnd(duration);
        }
        viewStartTime.current = null;
      }
    }
    
    // Clean up on unmount
    return () => {
      if (viewInterval.current) {
        clearInterval(viewInterval.current);
      }
    };
  }, [inView, onViewStart, onViewEnd]);
  
  // Handle sign action
  const handleSignAction = async () => {
    const success = await handleSign(() => {
      if (onSign) onSign();
    });
    return success;
  };
  
  // Handle comment action
  const handleCommentAction = async (commentId: string) => {
    const success = await handleComment(commentId);
    if (success && onComment) {
      onComment(commentId);
    }
    return success;
  };
  
  // Handle creation action
  const handleCreationAction = async () => {
    const success = await trackCreation();
    if (success && onCreation) {
      onCreation();
    }
    return success;
  };

  // This is an invisible element that triggers the view tracking
  return (
    <div ref={ref} className="w-full">
      {children && 
        React.Children.map(children, child => {
          if (React.isValidElement(child)) {
            return React.cloneElement(child, {
              onSign: handleSignAction,
              onComment: handleCommentAction,
              onCreation: handleCreationAction,
              isOnCooldown,
              xpInfo,
              isLoading,
              error,
              refreshXP,
            } as any);
          }
          return child;
        })}
    </div>
  );
}
