import { useState, useEffect, useRef } from 'react';

interface GestureState {
  isSwiping: boolean;
  swipeDirection: 'left' | 'right' | 'up' | 'down' | null;
  swipeDistance: { x: number; y: number };
  startPoint: { x: number; y: number } | null;
  currentPoint: { x: number; y: number } | null;
}

interface GestureOptions {
  swipeThreshold?: number;
  preventDefault?: boolean;
}

/**
 * Hook to handle touch gestures like swipe
 * @param options Configuration options for gesture detection
 * @returns Gesture state and handler functions
 */
export function useGesture(options: GestureOptions = {}) {
  const { 
    swipeThreshold = 50,
    preventDefault = true 
  } = options;
  
  const [state, setState] = useState<GestureState>({
    isSwiping: false,
    swipeDirection: null,
    swipeDistance: { x: 0, y: 0 },
    startPoint: null,
    currentPoint: null,
  });

  const elementRef = useRef<HTMLElement | null>(null);

  const handleTouchStart = (e: TouchEvent) => {
    if (preventDefault) {
      e.preventDefault();
    }
    
    const touch = e.touches[0];
    const startPoint = { x: touch.clientX, y: touch.clientY };
    
    setState({
      ...state,
      isSwiping: true,
      startPoint,
      currentPoint: startPoint,
      swipeDirection: null,
      swipeDistance: { x: 0, y: 0 },
    });
  };

  const handleTouchMove = (e: TouchEvent) => {
    if (!state.startPoint) return;
    
    if (preventDefault) {
      e.preventDefault();
    }
    
    const touch = e.touches[0];
    const currentPoint = { x: touch.clientX, y: touch.clientY };
    const swipeDistance = {
      x: currentPoint.x - state.startPoint.x,
      y: currentPoint.y - state.startPoint.y,
    };
    
    // Determine swipe direction
    let swipeDirection: 'left' | 'right' | 'up' | 'down' | null = null;
    
    if (Math.abs(swipeDistance.x) > Math.abs(swipeDistance.y)) {
      // Horizontal swipe
      if (Math.abs(swipeDistance.x) > swipeThreshold) {
        swipeDirection = swipeDistance.x > 0 ? 'right' : 'left';
      }
    } else {
      // Vertical swipe
      if (Math.abs(swipeDistance.y) > swipeThreshold) {
        swipeDirection = swipeDistance.y > 0 ? 'down' : 'up';
      }
    }
    
    setState({
      ...state,
      currentPoint,
      swipeDistance,
      swipeDirection,
    });
  };

  const handleTouchEnd = (e: TouchEvent) => {
    if (preventDefault) {
      e.preventDefault();
    }
    
    setState({
      ...state,
      isSwiping: false,
    });
  };

  const attachGestureHandlers = (element: HTMLElement) => {
    elementRef.current = element;
    
    element.addEventListener('touchstart', handleTouchStart, { passive: !preventDefault });
    element.addEventListener('touchmove', handleTouchMove, { passive: !preventDefault });
    element.addEventListener('touchend', handleTouchEnd, { passive: !preventDefault });
    
    return () => {
      element.removeEventListener('touchstart', handleTouchStart);
      element.removeEventListener('touchmove', handleTouchMove);
      element.removeEventListener('touchend', handleTouchEnd);
    };
  };

  const detachGestureHandlers = () => {
    if (elementRef.current) {
      elementRef.current.removeEventListener('touchstart', handleTouchStart);
      elementRef.current.removeEventListener('touchmove', handleTouchMove);
      elementRef.current.removeEventListener('touchend', handleTouchEnd);
      elementRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      detachGestureHandlers();
    };
  }, []);

  return {
    ...state,
    attachGestureHandlers,
    detachGestureHandlers,
  };
}

export default useGesture;
