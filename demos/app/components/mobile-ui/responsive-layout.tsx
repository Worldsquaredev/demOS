import React, { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useMobileDetection } from '@/hooks/useMobileDetection';
import BottomNavigation from './bottom-navigation';

interface ResponsiveLayoutProps {
  children: ReactNode;
  className?: string;
  header?: ReactNode;
  footer?: ReactNode;
  hideNavigation?: boolean;
  navigationItems?: any[];
  sidebarContent?: ReactNode;
}

/**
 * A responsive layout component that adapts to different screen sizes
 * Provides different layouts for mobile, tablet, and desktop views
 */
export function ResponsiveLayout({
  children,
  className,
  header,
  footer,
  hideNavigation = false,
  navigationItems,
  sidebarContent,
}: ResponsiveLayoutProps) {
  const { isMobileView, width } = useMobileDetection();
  const isTablet = width >= 768 && width < 1024;
  const isDesktop = width >= 1024;

  return (
    <div className={cn(
      "min-h-screen flex flex-col",
      className
    )}>
      {/* Header */}
      {header && (
        <header className="sticky top-0 z-40 w-full border-b bg-background">
          {header}
        </header>
      )}

      {/* Main content area with optional sidebar */}
      <div className={cn(
        "flex-1 flex",
        isDesktop ? "flex-row" : "flex-col"
      )}>
        {/* Sidebar for desktop */}
        {isDesktop && sidebarContent && (
          <aside className="w-64 border-r bg-background p-4 hidden lg:block">
            {sidebarContent}
          </aside>
        )}

        {/* Main content */}
        <main className={cn(
          "flex-1",
          isMobileView ? "pb-16" : "pb-0", // Add padding at bottom for mobile navigation
          isDesktop && sidebarContent ? "max-w-[calc(100%-16rem)]" : "w-full"
        )}>
          {/* Tablet sidebar as dropdown/drawer */}
          {isTablet && sidebarContent && (
            <div className="lg:hidden">
              {/* Tablet sidebar implementation */}
              <div className="block sm:hidden">
                {/* Mobile sidebar implementation */}
              </div>
            </div>
          )}

          {/* Content */}
          <div className={cn(
            "container mx-auto px-4 py-6",
            isMobileView ? "max-w-full" : "max-w-7xl"
          )}>
            {children}
          </div>
        </main>
      </div>

      {/* Footer */}
      {footer && (
        <footer className="border-t bg-background py-6">
          <div className="container mx-auto px-4">
            {footer}
          </div>
        </footer>
      )}

      {/* Mobile bottom navigation */}
      {isMobileView && !hideNavigation && (
        <BottomNavigation items={navigationItems} />
      )}
    </div>
  );
}

export default ResponsiveLayout;
