import React from 'react';
import { cn } from '@/lib/utils';
import { useMobileDetection } from '@/hooks/useMobileDetection';

interface AdaptiveCardProps {
  children: React.ReactNode;
  className?: string;
  title?: string;
  subtitle?: string;
  footer?: React.ReactNode;
  image?: string;
  imageAlt?: string;
  onClick?: () => void;
  badge?: string | number;
  badgeColor?: string;
  compact?: boolean;
}

/**
 * A responsive card component that adapts its layout based on screen size
 * Inspired by Duolingo's card design with gamification elements
 */
export function AdaptiveCard({
  children,
  className,
  title,
  subtitle,
  footer,
  image,
  imageAlt = '',
  onClick,
  badge,
  badgeColor = 'bg-primary',
  compact = false,
}: AdaptiveCardProps) {
  const { isMobileView } = useMobileDetection();
  
  return (
    <div
      className={cn(
        "rounded-lg border bg-card text-card-foreground shadow-sm overflow-hidden",
        isMobileView ? "w-full" : "w-auto",
        onClick && "cursor-pointer hover:shadow-md transition-shadow",
        compact && "p-2",
        !compact && "p-4",
        className
      )}
      onClick={onClick}
    >
      {/* Badge (if provided) */}
      {badge && (
        <div className="relative">
          <div className={cn(
            "absolute top-0 right-0 flex items-center justify-center rounded-full text-xs font-medium text-white z-10",
            badgeColor,
            typeof badge === 'number' && badge > 99 ? "min-w-[2rem] h-6 px-1" : "min-w-[1.5rem] h-6 px-1"
          )}>
            {typeof badge === 'number' && badge > 99 ? '99+' : badge}
          </div>
        </div>
      )}

      {/* Card layout changes based on screen size */}
      <div className={cn(
        "flex",
        isMobileView ? "flex-col" : "flex-row items-start gap-4"
      )}>
        {/* Image (if provided) */}
        {image && (
          <div className={cn(
            "overflow-hidden rounded-md",
            isMobileView ? "w-full mb-4 aspect-[16/9]" : "w-1/3 aspect-square"
          )}>
            <img
              src={image}
              alt={imageAlt}
              className="h-full w-full object-cover"
            />
          </div>
        )}

        {/* Content */}
        <div className="flex-1">
          {/* Title and subtitle */}
          {(title || subtitle) && (
            <div className={cn("space-y-1", isMobileView ? "mb-3" : "mb-2")}>
              {title && (
                <h3 className={cn(
                  "font-semibold leading-none tracking-tight",
                  isMobileView ? "text-lg" : "text-xl"
                )}>
                  {title}
                </h3>
              )}
              {subtitle && (
                <p className="text-sm text-muted-foreground">{subtitle}</p>
              )}
            </div>
          )}

          {/* Main content */}
          <div className={cn(
            isMobileView ? "text-sm" : "text-base"
          )}>
            {children}
          </div>

          {/* Footer */}
          {footer && (
            <div className={cn(
              "flex items-center pt-4",
              isMobileView ? "justify-between" : "justify-end"
            )}>
              {footer}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default AdaptiveCard;
