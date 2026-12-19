import React from 'react';
import { ResponsiveLayout } from './responsive-layout';
import { useMobileDetection } from '@/hooks/useMobileDetection';
import { AccessibilityProvider } from './accessibility-provider';
import { 
  Home, 
  Award, 
  Vote, 
  FileText, 
  User,
  Search
} from 'lucide-react';
import { NavigationItem } from './bottom-navigation';
import { cn } from '@/lib/utils';

// Default navigation items for the demOS platform
const defaultNavItems: NavigationItem[] = [
  { name: 'Home', href: '/', icon: <Home className="h-6 w-6" /> },
  { name: 'Proposals', href: '/proposals', icon: <FileText className="h-6 w-6" /> },
  { name: 'Polls', href: '/polls', icon: <Vote className="h-6 w-6" /> },
  { name: 'Profile', href: '/profile', icon: <User className="h-6 w-6" /> },
];

interface MobileLayoutWrapperProps {
  children: React.ReactNode;
  header?: React.ReactNode;
  footer?: React.ReactNode;
  navigationItems?: NavigationItem[];
  sidebarContent?: React.ReactNode;
  hideNavigation?: boolean;
  className?: string;
}

/**
 * A wrapper component that applies the mobile UI foundation to any page
 * Automatically handles responsive layout and accessibility features
 */
export function MobileLayoutWrapper({
  children,
  header,
  footer,
  navigationItems = defaultNavItems,
  sidebarContent,
  hideNavigation = false,
  className,
}: MobileLayoutWrapperProps) {
  const { isMobileView } = useMobileDetection();

  // Add a skip to content link for accessibility
  const skipToContentLink = (
    <a href="#main-content" className="skip-to-content">
      Skip to content
    </a>
  );

  return (
    <AccessibilityProvider>
      {skipToContentLink}
      <ResponsiveLayout
        header={header}
        footer={footer}
        navigationItems={navigationItems}
        sidebarContent={sidebarContent}
        hideNavigation={hideNavigation}
        className={className}
      >
        <div id="main-content" className={cn(
          isMobileView ? "pt-2" : "pt-4"
        )}>
          {children}
        </div>
      </ResponsiveLayout>
    </AccessibilityProvider>
  );
}

export default MobileLayoutWrapper;
