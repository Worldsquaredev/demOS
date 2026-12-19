'use client';

import React, { useRef, useEffect } from 'react';
import { cn } from '@/lib/utils';
import useGesture from '@/hooks/useGesture';

interface SwipeableProps {
  children: React.ReactNode;
  className?: string;
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
  onSwipeUp?: () => void;
  onSwipeDown?: () => void;
  swipeThreshold?: number;
  disableScroll?: boolean;
}

/**
 * A component that detects swipe gestures and triggers callbacks
 * Inspired by mobile app interactions like in Duolingo
 */
export function Swipeable({
  children,
  className,
  onSwipeLeft,
  onSwipeRight,
  onSwipeUp,
  onSwipeDown,
  swipeThreshold = 50,
  disableScroll = false,
}: SwipeableProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const previousDirection = useRef<string | null>(null);
  
  const gesture = useGesture({
    swipeThreshold,
    preventDefault: disableScroll,
  });

  useEffect(() => {
    if (containerRef.current) {
      return gesture.attachGestureHandlers(containerRef.current);
    }
  }, []);

  // Handle swipe direction changes
  useEffect(() => {
    if (gesture.swipeDirection && gesture.swipeDirection !== previousDirection.current) {
      previousDirection.current = gesture.swipeDirection;
      
      switch (gesture.swipeDirection) {
        case 'left':
          onSwipeLeft?.();
          break;
        case 'right':
          onSwipeRight?.();
          break;
        case 'up':
          onSwipeUp?.();
          break;
        case 'down':
          onSwipeDown?.();
          break;
      }
    } else if (!gesture.isSwiping) {
      previousDirection.current = null;
    }
  }, [gesture.swipeDirection, gesture.isSwiping]);

  return (
    <div 
      ref={containerRef}
      className={cn("touch-pan-y", className)}
      style={{
        touchAction: disableScroll ? 'none' : 'pan-y',
      }}
    >
      {children}
    </div>
  );
}

export default Swipeable;
