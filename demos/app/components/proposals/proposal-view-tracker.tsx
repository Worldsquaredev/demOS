'use client';

import { useEffect, useRef, useState } from 'react';
import { useProposalXP } from '@/hooks/useProposalXP';
import { useInView } from 'react-intersection-observer';

export function ProposalViewTracker({ proposalId }: { proposalId: string }) {
  const { trackProposalView } = useProposalXP();
  const [startTime, setStartTime] = useState<number | null>(null);
  const [totalDuration, setTotalDuration] = useState(0);
  const [hasCompleted, setHasCompleted] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const { ref, inView } = useInView({
    threshold: 0.1, // Trigger when 10% of the element is in view
    triggerOnce: false, // Track every time element comes into view
  });

  // Track view time when component is in view
  useEffect(() => {
    if (inView && !startTime) {
      // Start tracking time when component comes into view
      const now = Date.now();
      setStartTime(now);
      
      // Set up interval to track duration
      intervalRef.current = setInterval(() => {
        setTotalDuration(prev => {
          const newDuration = prev + 1;
          
          // Award XP for viewing for 30 seconds
          if (newDuration >= 30 && !hasCompleted) {
            setHasCompleted(true);
            trackProposalView(proposalId, newDuration, true);
          } else if (newDuration % 10 === 0) {
            // Award XP every 10 seconds of active viewing
            trackProposalView(proposalId, newDuration, false);
          }
          
          return newDuration;
        });
      }, 1000);
    } else if (!inView && startTime) {
      // Component is out of view, clear interval
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      
      // Track the final view duration
      const endTime = Date.now();
      const duration = Math.floor((endTime - startTime) / 1000);
      if (duration > 0) {
        trackProposalView(proposalId, duration, false);
      }
      
      setStartTime(null);
    }
    
    // Cleanup interval on unmount
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, [inView, proposalId, startTime, hasCompleted, trackProposalView]);

  // This is an invisible element that triggers the view tracking
  return <div ref={ref} className="absolute top-0 h-1 w-full" />;
}
