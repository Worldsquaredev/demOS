'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Logo } from '@/components/brand/logo';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { IconChip } from '@/components/ds/icon-chip';
import { ABOUT_LINKS, APP_BROWSE, APP_PRIMARY, isActive, type NavItem } from './nav-config';
import { ActivityBell } from './activity-bell';
import { UserMenu, displayNameOf } from './user-menu';
import { ThemeSwitcher } from './theme-switcher';
import { useCreateOptions } from './create-options';

/** Phone/tablet top bar inside the app. */
export function AppTopBar() {
  return (
    <header className="surface-glass sticky top-0 z-40 border-b lg:hidden">
      <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-3 sm:px-5">
        <Logo href="/dashboard" markClassName="h-7 w-7" wordmarkClassName="text-lg" />
        <div className="flex items-center">
          <ActivityBell />
          <UserMenu />
        </div>
      </div>
    </header>
  );
}

function NavGroup({ title, items, pathname }: { title?: string; items: NavItem[]; pathname: string }) {
  return (
    <div>
      {title && (
        <p className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{title}</p>
      )}
      <ul className="space-y-0.5">
        {items.map(({ href, label, icon: Icon, tour }) => {
          const active = isActive(pathname, href);
          return (
            <li key={href}>
              <Link
                href={href}
                data-tour={tour}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex min-h-10 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors duration-2 focus-ring',
                  active
                    ? 'bg-accent text-accent-foreground'
                    : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                )}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function CreateMenu() {
  const { options } = useCreateOptions();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="brand" shape="pill" className="w-full justify-center">
          <Plus aria-hidden="true" /> Create
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel className="text-xs text-muted-foreground">Start something</DropdownMenuLabel>
        {options.map((o) => (
          <DropdownMenuItem key={o.label} asChild>
            <Link href={o.href} className="items-start gap-3 py-2.5">
              <IconChip icon={o.icon} tone={o.tone} size="sm" />
              <span className="min-w-0">
                <span className="block font-semibold">{o.label}</span>
                <span className="block text-xs text-muted-foreground">{o.hint}</span>
              </span>
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Desktop sidebar: persistent, familiar navigation for the workspace. */
export function SideNav() {
  const pathname = usePathname();
  const { data: session } = useSession();
  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r bg-card/70 backdrop-blur-xl lg:flex">
      <div className="flex h-16 items-center px-5">
        <Logo href="/dashboard" />
      </div>
      <div className="px-4 pb-2">
        <CreateMenu />
      </div>
      <nav aria-label="Primary" className="flex-1 space-y-6 overflow-y-auto px-2 py-4">
        <NavGroup items={APP_PRIMARY} pathname={pathname} />
        <NavGroup title="Browse" items={APP_BROWSE} pathname={pathname} />
        <NavGroup title="Learn" items={ABOUT_LINKS} pathname={pathname} />
      </nav>
      <div className="space-y-3 border-t p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Theme</span>
          <ThemeSwitcher compact />
        </div>
        <div className="flex items-center gap-2">
          <UserMenu align="start" />
          <span className="min-w-0 truncate text-sm font-medium">{displayNameOf(session)}</span>
        </div>
      </div>
    </aside>
  );
}
