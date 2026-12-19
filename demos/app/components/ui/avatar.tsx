import React from 'react';
import { cn } from '@/lib/utils';
import { User } from 'lucide-react';
import { handleImageError, isValidImageSrc } from "@/lib/monitoring/image-error-monitor";
import * as AvatarPrimitive from "@radix-ui/react-avatar";

interface AvatarProps extends React.HTMLAttributes<HTMLDivElement> {
  className?: string;
}

export const Avatar = React.forwardRef<HTMLDivElement, AvatarProps>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        "relative flex h-10 w-10 shrink-0 overflow-hidden rounded-full",
        className
      )}
      {...props}
    />
  )
);
Avatar.displayName = "Avatar";

interface AvatarImageProps extends React.ComponentPropsWithoutRef<typeof AvatarPrimitive.Image> {
  className?: string;
}

export const AvatarImage = React.forwardRef<React.ElementRef<typeof AvatarPrimitive.Image>, AvatarImageProps>(
  ({ className, src, alt, ...props }, ref) => {
    // Use the monitoring utility to validate src
    const isValidSrc = isValidImageSrc(src);
    
    // Only render the image if src is valid
    if (!isValidSrc) {
      // Log the invalid src through the monitoring system
      handleImageError('AvatarImage', src);
      return null; // Return null to trigger the AvatarFallback
    }

    return (
      <AvatarPrimitive.Image
        ref={ref}
        className={cn("aspect-square h-full w-full object-cover", className)}
        src={src}
        onError={(e) => {
          // Use the monitoring utility to handle the error
          handleImageError('AvatarImage', src, e.currentTarget);
        }}
        {...props}
      />
    );
  }
);
AvatarImage.displayName = "AvatarImage";

interface AvatarFallbackProps extends React.HTMLAttributes<HTMLDivElement> {
  className?: string;
}

export const AvatarFallback = React.forwardRef<HTMLDivElement, AvatarFallbackProps>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        "flex h-full w-full items-center justify-center rounded-full bg-muted",
        className
      )}
      {...props}
    />
  )
);
AvatarFallback.displayName = "AvatarFallback";
