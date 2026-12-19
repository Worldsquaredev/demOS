import { useState, useEffect } from 'react';
import { isMobile } from '@/lib/utils/platform';

/**
 * Hook to detect if the current device is a mobile device
 * Uses both the platform detection and screen size to determine mobile status
 * @returns Object containing isMobile flag and screen dimensions
 */
export function useMobileDetection() {
  const [state, setState] = useState({
    isMobileDevice: false,
    isMobileView: false,
    width: 0,
    height: 0,
  });

  useEffect(() => {
    // Function to update dimensions
    const updateDimensions = () => {
      const width = window.innerWidth;
      const height = window.innerHeight;
      const isMobileView = width < 768; // Standard mobile breakpoint
      const isMobileDevice = isMobile();

      setState({
        isMobileDevice,
        isMobileView,
        width,
        height,
      });
    };

    // Set initial dimensions
    updateDimensions();

    // Add event listener for window resize
    window.addEventListener('resize', updateDimensions);

    // Cleanup
    return () => {
      window.removeEventListener('resize', updateDimensions);
    };
  }, []);

  return state;
}

export default useMobileDetection;
