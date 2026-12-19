'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useProposalXP } from '@/hooks/useProposalXP';
import { useIntersectionObserver } from '@/hooks/use-intersection-observer';

interface ViewTrackerProps {
  proposalId: string;
  children?: React.ReactNode;
}

export function ViewTracker({ proposalId, children }: ViewTrackerProps) {
  const { trackProposalView, refreshImpactScore } = useProposalXP();
  const [isVisible, setIsVisible] = useState(false);
  const [impactScore, setImpactScore] = useState<number | null>(null);
  
  // Track component visibility using Intersection Observer
  const { ref: intersectionRef, isIntersecting } = useIntersectionObserver<HTMLDivElement>({
    threshold: 0.1,
    rootMargin: '0px',
  });

  // Track initial view and visibility changes
  useEffect(() => {
    if (!isMountedRef.current) return;
    
    const handleVisibilityChange = async () => {
      if (isIntersecting) {
        // Component became visible
        visibilityStartTimeRef.current = Date.now();
        lastTrackedTimeRef.current = Date.now();
        
        try {
          // Track initial view
          await trackProposalView(proposalId, 0, false);
          
          // Refresh impact score after tracking view
          const result = await refreshImpactScore(proposalId, 'initial_view');
          if (result) {
            setImpactScore(result.score);
          }
        } catch (error) {
          console.error('Error in visibility change handler:', error);
        }
      } else {
        // Component is no longer visible
        // Send final engagement data
        if (visibilityStartTimeRef.current > 0) {
          const totalDuration = Date.now() - visibilityStartTimeRef.current;
          if (totalDuration > 5000) {
            try {
              await trackProposalView(
                proposalId,
                totalEngagedTimeRef.current,
                scrollDepthRef.current > 0.8
              );
              await refreshImpactScore(proposalId, 'view_ended');
            } catch (error) {
              console.error('Error in visibility change cleanup:', error);
            }
          }
        }
      }
    };
    
    handleVisibilityChange();
    
    // Cleanup function
    return () => {
      // Any cleanup if needed
    };
  }, [isIntersecting, proposalId, trackProposalView, refreshImpactScore]);
  const visibilityTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const trackingIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastTrackedTimeRef = useRef<number>(0);
  const scrollDepthRef = useRef<number>(0);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const visibilityStartTimeRef = useRef<number>(0);
  const totalEngagedTimeRef = useRef<number>(0);
  const isScrollingRef = useRef<boolean>(false);
  const scrollEndTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef<boolean>(false);
  const completionTrackedRef = useRef<boolean>(false);

  // Set mounted flag
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Track engagement time when component is visible
  useEffect(() => {
    if (!isIntersecting) {
      if (trackingIntervalRef.current) {
        clearInterval(trackingIntervalRef.current);
        trackingIntervalRef.current = null;
      }
      return;
    }
    
    // Set up interval to track engagement time
    trackingIntervalRef.current = setInterval(async () => {
      const now = Date.now();
      const timeSinceLastTrack = now - lastTrackedTimeRef.current;
      const totalDuration = now - visibilityStartTimeRef.current;
      
      // Update total engaged time (only count if user is not scrolling)
      if (!isScrollingRef.current) {
        totalEngagedTimeRef.current += timeSinceLastTrack;
      }
      
      // Track view periodically (every 5 seconds)
      if (timeSinceLastTrack >= 5000) {
        const scrollPercentage = scrollDepthRef.current;
        const isEngaged = totalEngagedTimeRef.current >= 30000; // 30 seconds threshold for engagement
        
        if (isMountedRef.current) {
          try {
            await trackProposalView(proposalId, totalEngagedTimeRef.current, isEngaged && scrollPercentage > 0.8);
            
            // Refresh impact score periodically (every 30 seconds)
            if (totalDuration % 30000 < 1000) {
              const result = await refreshImpactScore(proposalId, 'periodic_update');
              if (result) {
                setImpactScore(result.score);
              }
            }
            
            // Reset tracking after reporting
            lastTrackedTimeRef.current = now;
          } catch (error) {
            console.error('Error tracking view:', error);
          }
        }
      }
    }, 1000); // Check every second
    
    return () => {
      if (trackingIntervalRef.current) {
        clearInterval(trackingIntervalRef.current);
      }
    };
  }, [isIntersecting, proposalId, trackProposalView, refreshImpactScore]);

  // Track scroll depth
  useEffect(() => {
    if (!isVisible) return;
    
    const handleScroll = () => {
      if (!contentRef.current) return;
      
      // Calculate scroll depth percentage
      const element = contentRef.current;
      const scrollTop = element.scrollTop;
      const scrollHeight = element.scrollHeight - element.clientHeight;
      const scrollPercentage = scrollHeight > 0 ? scrollTop / scrollHeight : 0;
      
      // Update scroll depth (keep the maximum value)
      const newScrollDepth = Math.max(scrollDepthRef.current, scrollPercentage);
      scrollDepthRef.current = newScrollDepth;
      
      // Check if user scrolled past 80% and has been engaged for a while
      if (newScrollDepth > 0.8 && totalEngagedTimeRef.current > 30000) {
        // Only track completion once per session
        if (!completionTrackedRef.current) {
          completionTrackedRef.current = true;
          trackProposalView(proposalId, totalEngagedTimeRef.current, true)
            .then(() => refreshImpactScore(proposalId, 'completed_view'));
        }
      }
      
      // Set scrolling flag
      isScrollingRef.current = true;
      
      // Clear any existing timeout
      if (scrollEndTimerRef.current) {
        clearTimeout(scrollEndTimerRef.current);
      }
      
      // Set a timeout to detect when scrolling has stopped
      scrollEndTimerRef.current = setTimeout(() => {
        isScrollingRef.current = false;
      }, 200);
    };
    
    const element = contentRef.current;
    if (element) {
      element.addEventListener('scroll', handleScroll, { passive: true });
    }
    
    return () => {
      if (element) {
        element.removeEventListener('scroll', handleScroll);
      }
      if (scrollEndTimerRef.current) {
        clearTimeout(scrollEndTimerRef.current);
      }
    };
  }, [isVisible, proposalId, trackProposalView, refreshImpactScore]);

  // Track component unmount to send final engagement data
  useEffect(() => {
    return () => {
      if (isMountedRef.current && visibilityStartTimeRef.current > 0) {
        const totalDuration = Date.now() - visibilityStartTimeRef.current;
        if (totalDuration > 5000) { // Only track if view was longer than 5 seconds
          trackProposalView(
            proposalId, 
            totalEngagedTimeRef.current, 
            scrollDepthRef.current > 0.8
          ).then(() => refreshImpactScore(proposalId, 'view_ended'));
        }
      }
    };
  }, [proposalId, trackProposalView, refreshImpactScore]);

  // Combine refs
  const setRefs = useCallback((element: HTMLDivElement | null) => {
    // Set the content ref
    contentRef.current = element;
    
    // Set the intersection observer ref
    if (typeof intersectionRef === 'function') {
      intersectionRef(element);
    } else if (intersectionRef && 'current' in intersectionRef) {
      (intersectionRef as React.MutableRefObject<HTMLDivElement | null>).current = element;
    }
  }, [intersectionRef]);

  return (
    <div ref={setRefs}>
      {children}
    </div>
  );
}

