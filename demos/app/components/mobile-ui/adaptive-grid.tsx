import React from 'react';
import { cn } from '@/lib/utils';
import { useMobileDetection } from '@/hooks/useMobileDetection';

interface AdaptiveGridProps {
  children: React.ReactNode;
  className?: string;
  columns?: {
    mobile?: number;
    tablet?: number;
    desktop?: number;
  };
  gap?: {
    mobile?: number;
    tablet?: number;
    desktop?: number;
  };
  equalHeight?: boolean;
}

/**
 * A responsive grid component that adapts its layout based on screen size
 * Automatically adjusts columns and spacing for different devices
 */
export function AdaptiveGrid({
  children,
  className,
  columns = {
    mobile: 1,
    tablet: 2,
    desktop: 3,
  },
  gap = {
    mobile: 4,
    tablet: 6,
    desktop: 8,
  },
  equalHeight = false,
}: AdaptiveGridProps) {
  const { width } = useMobileDetection();
  
  // Determine current device type
  const isMobile = width < 768;
  const isTablet = width >= 768 && width < 1024;
  const isDesktop = width >= 1024;
  
  // Get current columns and gap based on screen size
  const currentColumns = isMobile 
    ? columns.mobile 
    : isTablet 
      ? columns.tablet 
      : columns.desktop;
      
  const currentGap = isMobile 
    ? gap.mobile 
    : isTablet 
      ? gap.tablet 
      : gap.desktop;
  
  // Convert gap to Tailwind classes
  const gapClass = `gap-${currentGap}`;
  
  return (
    <div
      className={cn(
        "grid",
        gapClass,
        {
          'grid-cols-1': currentColumns === 1,
          'grid-cols-2': currentColumns === 2,
          'grid-cols-3': currentColumns === 3,
          'grid-cols-4': currentColumns === 4,
          'grid-cols-5': currentColumns === 5,
          'grid-cols-6': currentColumns === 6,
          'grid-cols-7': currentColumns === 7,
          'grid-cols-8': currentColumns === 8,
          'grid-cols-9': currentColumns === 9,
          'grid-cols-12': currentColumns === 12,
        },
        equalHeight && 'grid-flow-row auto-rows-fr',
        className
      )}
    >
      {children}
    </div>
  );
}

/**
 * A grid item component that can span multiple columns or rows
 */
export function GridItem({
  children,
  className,
  colSpan = {
    mobile: 1,
    tablet: 1,
    desktop: 1,
  },
  rowSpan = 1,
}: {
  children: React.ReactNode;
  className?: string;
  colSpan?: {
    mobile?: number | 'full';
    tablet?: number | 'full';
    desktop?: number | 'full';
  };
  rowSpan?: number;
}) {
  const { width } = useMobileDetection();
  
  // Determine current device type
  const isMobile = width < 768;
  const isTablet = width >= 768 && width < 1024;
  
  // Get current column span based on screen size
  const currentColSpan = isMobile 
    ? colSpan.mobile 
    : isTablet 
      ? colSpan.tablet 
      : colSpan.desktop;
  
  return (
    <div
      className={cn(
        {
          'col-span-1': currentColSpan === 1,
          'col-span-2': currentColSpan === 2,
          'col-span-3': currentColSpan === 3,
          'col-span-4': currentColSpan === 4,
          'col-span-5': currentColSpan === 5,
          'col-span-6': currentColSpan === 6,
          'col-span-7': currentColSpan === 7,
          'col-span-8': currentColSpan === 8,
          'col-span-9': currentColSpan === 9,
          'col-span-10': currentColSpan === 10,
          'col-span-11': currentColSpan === 11,
          'col-span-12': currentColSpan === 12,
          'col-span-full': currentColSpan === 'full',
          'row-span-1': rowSpan === 1,
          'row-span-2': rowSpan === 2,
          'row-span-3': rowSpan === 3,
          'row-span-4': rowSpan === 4,
          'row-span-5': rowSpan === 5,
          'row-span-6': rowSpan === 6,
        },
        className
      )}
    >
      {children}
    </div>
  );
}

export default AdaptiveGrid;
