'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { 
  Home, 
  Award, 
  Vote, 
  FileText, 
  User,
  Search
} from 'lucide-react';

export type NavigationItem = {
  name: string;
  href: string;
  icon: React.ReactNode;
  badge?: number;
};

const defaultNavItems: NavigationItem[] = [
  { name: 'Home', href: '/', icon: <Home className="h-6 w-6" /> },
  { name: 'Proposals', href: '/proposals', icon: <FileText className="h-6 w-6" /> },
  { name: 'Polls', href: '/polls', icon: <Vote className="h-6 w-6" /> },
  { name: 'Profile', href: '/profile', icon: <User className="h-6 w-6" /> },
];

interface BottomNavigationProps {
  items?: NavigationItem[];
  className?: string;
}

export function BottomNavigation({ 
  items = defaultNavItems, 
  className 
}: BottomNavigationProps) {
  const pathname = usePathname();

  return (
    <div className={cn(
      "fixed bottom-0 left-0 right-0 z-50 flex h-16 bg-background border-t border-border shadow-lg",
      className
    )}>
      {items.map((item) => {
        const isActive = pathname === item.href || pathname?.startsWith(`${item.href}/`);
        
        return (
          <Link
            key={item.name}
            href={item.href}
            className={cn(
              "flex flex-1 flex-col items-center justify-center space-y-1 text-muted-foreground transition-colors",
              isActive && "text-primary"
            )}
          >
            <div className="relative">
              {item.icon}
              {item.badge && item.badge > 0 && (
                <span className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[10px] text-primary-foreground">
                  {item.badge > 99 ? '99+' : item.badge}
                </span>
              )}
            </div>
            <span className="text-xs">{item.name}</span>
          </Link>
        );
      })}
    </div>
  );
}

export default BottomNavigation;
