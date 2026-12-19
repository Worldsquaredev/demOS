'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Activity, Home, Menu, Plus, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { isActive } from '@/components/shell/nav-config';
import { CreateSheet, MoreSheet } from '@/components/shell/sheets';

const TABS = [
  { href: '/dashboard', label: 'Home', icon: Home },
  { href: '/communities', label: 'Groups', icon: Users },
];
const TABS_AFTER = [{ href: '/activity', label: 'Activity', icon: Activity }];

function Tab({ href, label, icon: Icon, active }: { href: string; label: string; icon: typeof Home; active: boolean }) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className="group flex min-h-[3.5rem] flex-1 flex-col items-center justify-center gap-0.5 rounded-xl focus-ring"
    >
      <span
        className={cn(
          'flex h-8 w-12 items-center justify-center rounded-full transition-colors duration-2',
          active ? 'bg-accent text-accent-foreground' : 'text-muted-foreground group-hover:text-foreground'
        )}
      >
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <span className={cn('text-[11px] font-medium', active ? 'text-foreground' : 'text-muted-foreground')}>
        {label}
      </span>
    </Link>
  );
}

/**
 * Bottom tab bar for phones and tablets (signed in): familiar, persistent
 * navigation. Create and More open sheets with real destinations only.
 */
export function MobileNav() {
  const pathname = usePathname();
  const [createOpen, setCreateOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  return (
    <>
      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-40 border-t bg-card/90 shadow-[0_-8px_24px_-16px_hsl(231_50%_20%/0.25)] backdrop-blur-lg supports-[backdrop-filter]:bg-card/75 lg:hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="mx-auto flex max-w-lg items-end justify-around px-2 pt-1">
          {TABS.map((t) => (
            <Tab key={t.href} {...t} active={isActive(pathname, t.href)} />
          ))}
          <div className="flex flex-1 flex-col items-center justify-center pb-1">
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              aria-haspopup="dialog"
              className="-mt-5 flex h-14 w-14 items-center justify-center rounded-full bg-brand-gradient text-white shadow-lg ring-4 ring-background transition-transform duration-2 active:scale-95 focus-ring"
            >
              <Plus className="h-7 w-7" aria-hidden="true" strokeWidth={2.5} />
              <span className="sr-only">Create</span>
            </button>
            <span aria-hidden="true" className="mt-0.5 text-[11px] font-medium text-muted-foreground">
              Create
            </span>
          </div>
          {TABS_AFTER.map((t) => (
            <Tab key={t.href} {...t} active={isActive(pathname, t.href)} />
          ))}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-haspopup="dialog"
            className="group flex min-h-[3.5rem] flex-1 flex-col items-center justify-center gap-0.5 rounded-xl focus-ring"
          >
            <span className="flex h-8 w-12 items-center justify-center rounded-full text-muted-foreground transition-colors group-hover:text-foreground">
              <Menu className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="text-[11px] font-medium text-muted-foreground">More</span>
          </button>
        </div>
      </nav>
      <CreateSheet open={createOpen} onOpenChange={setCreateOpen} />
      <MoreSheet open={moreOpen} onOpenChange={setMoreOpen} signedIn />
    </>
  );
}
