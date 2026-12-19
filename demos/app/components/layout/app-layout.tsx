'use client';

import React from 'react';
import { useRouter } from 'next/router';
import { MobileLayoutWrapper } from '../mobile-ui/mobile-layout-wrapper';
import { useMobileDetection } from '@/hooks/useMobileDetection';
import { 
  Home, 
  Vote, 
  FileText, 
  Users, 
  Award, 
  Settings, 
  MessageSquare 
} from 'lucide-react';

// Define navigation items for the app
export const appNavigationItems = [
  {
    name: 'Home',
    href: '/app',
    icon: <Home className="h-5 w-5" />,
  },
  {
    name: 'Feed',
    href: '/app/feed',
    icon: <MessageSquare className="h-5 w-5" />,
    badge: 3, // Example badge count
  },
  {
    name: 'Proposals',
    href: '/app/proposals',
    icon: <FileText className="h-5 w-5" />,
  },
  {
    name: 'Elections',
    href: '/app/elections',
    icon: <Vote className="h-5 w-5" />,
  },
  {
    name: 'Community',
    href: '/app/community',
    icon: <Users className="h-5 w-5" />,
  },
  {
    name: 'Profile',
    href: '/app/profile',
    icon: <Award className="h-5 w-5" />,
  },
];

interface AppLayoutProps {
  children: React.ReactNode;
  header?: React.ReactNode;
  footer?: React.ReactNode;
  sidebarContent?: React.ReactNode;
  hideNavigation?: boolean;
}

/**
 * Main application layout that handles responsive switching between web and mobile experiences
 * - Uses MobileLayoutWrapper for mobile devices
 * - Provides standard layout for web/desktop
 */
export function AppLayout({
  children,
  header,
  footer,
  sidebarContent,
  hideNavigation = false,
}: AppLayoutProps) {
  const { isMobileView } = useMobileDetection();
  const router = useRouter();
  
  // Define paths that should use the landing page layout instead of app layout
  const landingPagePaths = ['/', '/documentation'];
  const isLandingPage = landingPagePaths.includes(router.pathname);
  
  // If this is the landing page and not a mobile view, just render children
  if (isLandingPage && !isMobileView) {
    return <>{children}</>;
  }
  
  // For mobile view or app pages, use the mobile layout
  return (
    <MobileLayoutWrapper
      header={header}
      footer={footer}
      navigationItems={appNavigationItems}
      sidebarContent={sidebarContent}
      hideNavigation={hideNavigation}
    >
      {children}
    </MobileLayoutWrapper>
  );
}
