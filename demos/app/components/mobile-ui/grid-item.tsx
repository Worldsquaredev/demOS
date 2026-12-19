import React from 'react';
import { cn } from '@/lib/utils';

interface GridItemProps {
  children: React.ReactNode;
  className?: string;
  colSpan?: number;
  rowSpan?: number;
}

/**
 * Grid Item component for use with AdaptiveGrid
 * Provides responsive grid cell functionality
 */
export function GridItem({
  children,
  className,
  colSpan = 1,
  rowSpan = 1,
}: GridItemProps) {
  return (
    <div
      className={cn(
        'w-full h-full',
        colSpan > 1 && `col-span-${colSpan}`,
        rowSpan > 1 && `row-span-${rowSpan}`,
        className
      )}
    >
      {children}
    </div>
  );
}
