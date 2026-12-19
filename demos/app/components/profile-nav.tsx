'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { User, Trophy, Settings, Bell, FileText } from 'lucide-react';

export function ProfileNav() {
  const pathname = usePathname();

  const navItems = [
    {
      title: 'Profile',
      href: '/profile',
      icon: User,
    },
    {
      title: 'Achievements',
      href: '/profile/achievements',
      icon: Trophy,
    },
    {
      title: 'My Proposals',
      href: '/profile/proposals',
      icon: FileText,
    },
    {
      title: 'Notifications',
      href: '/profile/notifications',
      icon: Bell,
    },
    {
      title: 'Settings',
      href: '/profile/settings',
      icon: Settings,
    },
  ];

  return (
    <ScrollArea className="h-full py-4 pr-2">
      <div className="space-y-1">
        {navItems.map((item) => {
          const isActive = pathname === item.href;
          const Icon = item.icon;
          
          return (
            <Button
              key={item.href}
              asChild
              variant={isActive ? 'secondary' : 'ghost'}
              className={cn(
                'w-full justify-start',
                isActive ? 'bg-muted' : 'hover:bg-muted/50'
              )}
            >
              <Link href={item.href}>
                <Icon className="mr-2 h-4 w-4" />
                {item.title}
              </Link>
            </Button>
          );
        })}
      </div>
    </ScrollArea>
  );
}
