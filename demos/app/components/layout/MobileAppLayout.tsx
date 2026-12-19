'use client';

import React from 'react';
import { useRouter } from 'next/router';
import { motion } from 'framer-motion';
import { BottomNavigation } from './BottomNavigation';
import { useMediaQuery } from '@/hooks/use-media-query';

interface MobileAppLayoutProps {
  children: React.ReactNode;
}

/**
 * Mobile-first application layout component
 * Handles web/mobile split - landing page for web, app UI for mobile
 * Implements mobile-first design with bottom navigation
 */
export function MobileAppLayout({ children }: MobileAppLayoutProps) {
  const router = useRouter();
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const isAppRoute = router.pathname.startsWith('/app');
  const isRootPath = router.pathname === '/';
  
  // Animation variants
  const pageVariants = {
    hidden: { opacity: 0 },
    visible: { 
      opacity: 1,
      transition: { duration: 0.3 }
    },
    exit: { 
      opacity: 0,
      transition: { duration: 0.2 }
    }
  };

  // If we're on the root path and on desktop, don't use the app layout
  // This preserves the web landing page for desktop users
  if (isRootPath && isDesktop) {
    return <>{children}</>;
  }

  return (
    <div className="min-h-screen bg-background">
      <main className="container max-w-md mx-auto px-4 pb-20">
        <motion.div
          key={router.pathname}
          initial="hidden"
          animate="visible"
          exit="exit"
          variants={pageVariants}
          className="py-4"
        >
          {children}
        </motion.div>
      </main>
      
      {/* Only show bottom navigation in app routes */}
      {isAppRoute && <BottomNavigation />}
    </div>
  );
}
