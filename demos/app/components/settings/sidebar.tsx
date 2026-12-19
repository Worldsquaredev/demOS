'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { Icons } from '@/components/ui/icons';

const sidebarItems = [
  {
    title: 'Account',
    href: '/settings',
    icon: <Icons.user className="mr-2 h-4 w-4" />,
  },
  {
    title: 'Security',
    href: '/settings/security',
    icon: <Icons.lock className="mr-2 h-4 w-4" />,
  },
  {
    title: 'PGP Keys',
    href: '/settings/keys',
    icon: <Icons.key className="mr-2 h-4 w-4" />,
  },
  {
    title: 'Notifications',
    href: '/settings/notifications',
    icon: <Icons.bell className="mr-2 h-4 w-4" />,
  },
  {
    title: 'Billing',
    href: '/settings/billing',
    icon: <Icons.creditCard className="mr-2 h-4 w-4" />,
  },
];

export function SettingsSidebar() {
  const pathname = usePathname();

  return (
    <div className="space-y-1">
      {sidebarItems.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          className={cn(
            'flex items-center rounded-md px-3 py-2 text-sm font-medium',
            pathname === item.href
              ? 'bg-accent text-accent-foreground'
              : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
          )}
        >
          {item.icon}
          {item.title}
        </Link>
      ))}
    </div>
  );
}
