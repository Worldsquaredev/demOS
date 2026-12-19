'use client';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { motion } from 'framer-motion';
import { 
  Home, 
  Vote, 
  FileText, 
  Calendar, 
  User,
  MessageSquare,
  Award
} from 'lucide-react';

/**
 * Mobile-first bottom navigation component inspired by Duolingo and Facebook
 * Provides access to all major app features
 */
export function BottomNavigation() {
  const router = useRouter();
  const currentPath = router.pathname;

  // Navigation items
  const navItems = [
    { 
      name: 'Home', 
      icon: <Home className="h-5 w-5" />, 
      href: '/app/feed',
      active: currentPath.includes('/app/feed') || currentPath === '/app'
    },
    { 
      name: 'Polls', 
      icon: <Vote className="h-5 w-5" />, 
      href: '/app/polls',
      active: currentPath.includes('/app/polls')
    },
    { 
      name: 'Proposals', 
      icon: <FileText className="h-5 w-5" />, 
      href: '/app/proposals',
      active: currentPath.includes('/app/proposals')
    },
    { 
      name: 'Elections', 
      icon: <Calendar className="h-5 w-5" />, 
      href: '/app/elections',
      active: currentPath.includes('/app/elections')
    },
    { 
      name: 'Profile', 
      icon: <User className="h-5 w-5" />, 
      href: '/app/profile',
      active: currentPath.includes('/app/profile')
    }
  ];

  return (
    <motion.div 
      className="fixed bottom-0 left-0 right-0 border-t bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 z-40"
      initial={{ y: 100 }}
      animate={{ y: 0 }}
      transition={{ type: 'spring', stiffness: 300, damping: 30 }}
    >
      <nav className="flex justify-around items-center h-16 px-2">
        {navItems.map((item) => (
          <Link 
            key={item.name} 
            href={item.href}
            className={`flex flex-col items-center justify-center w-full h-full ${
              item.active 
                ? 'text-primary' 
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <div className="relative">
              {item.icon}
              {item.active && (
                <motion.div
                  layoutId="activeTab"
                  className="absolute -bottom-2 left-0 right-0 h-1 bg-primary rounded-full"
                  transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                />
              )}
            </div>
            <span className="text-xs mt-1">{item.name}</span>
          </Link>
        ))}
      </nav>
    </motion.div>
  );
}
