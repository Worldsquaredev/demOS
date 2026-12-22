'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { PanelLeftClose, PanelLeftOpen, Plus } from 'lucide-react';
import { useSidebarCollapsed } from './sidebar-state';
import { cn } from '@/lib/utils';
import { Logo, LogoMark } from '@/components/brand/logo';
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

function NavGroup({ title, items, pathname, collapsed = false }: { title?: string; items: NavItem[]; pathname: string; collapsed?: boolean }) {
  return (
    <div>
      {title && !collapsed && (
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
                title={collapsed ? label : undefined}
                className={cn(
                  'flex min-h-10 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors duration-2 focus-ring',
                  collapsed && 'justify-center px-0',
                  active
                    ? 'bg-accent text-accent-foreground'
                    : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                )}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                <span className={collapsed ? 'sr-only' : undefined}>{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function CreateMenu({ collapsed = false }: { collapsed?: boolean }) {
  const { options } = useCreateOptions();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="brand" shape="pill" className="w-full justify-center" aria-label={collapsed ? 'Create' : undefined} title={collapsed ? 'Create' : undefined}>
          <Plus aria-hidden="true" />{collapsed ? null : ' Create'}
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

/** Desktop sidebar: persistent, familiar navigation for the workspace. It
 *  collapses to icons (owner, 2026-12-21); the choice is kept on this device. */
export function SideNav() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const [collapsed, setCollapsed] = useSidebarCollapsed();
  const toggle = (
    <button type="button" onClick={() => setCollapsed(!collapsed)} aria-expanded={!collapsed} aria-controls="side-nav"
      aria-label={collapsed ? 'Expand the menu' : 'Collapse the menu'} title={collapsed ? 'Expand the menu' : 'Collapse the menu'}
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground focus-ring">
      {collapsed ? <PanelLeftOpen className="h-[18px] w-[18px]" aria-hidden="true" /> : <PanelLeftClose className="h-[18px] w-[18px]" aria-hidden="true" />}
    </button>
  );
  return (
    <aside id="side-nav" className={cn('fixed inset-y-0 left-0 z-40 hidden flex-col border-r bg-card/70 backdrop-blur-xl lg:flex', collapsed ? 'w-[4.5rem]' : 'w-64')}>
      <div className={cn('flex h-16 items-center', collapsed ? 'flex-col justify-center gap-1 px-2 pt-2' : 'justify-between px-5')}>
        {collapsed ? <Link href="/dashboard" aria-label="demOS home" className="focus-ring rounded-lg"><LogoMark className="h-7 w-7" /></Link> : <Logo href="/dashboard" />}
        {!collapsed && toggle}
      </div>
      {collapsed && <div className="flex justify-center pb-2 pt-3">{toggle}</div>}
      <div className={collapsed ? 'px-3 pb-2' : 'px-4 pb-2'}>
        <CreateMenu collapsed={collapsed} />
      </div>
      <nav aria-label="Primary" className="flex-1 space-y-6 overflow-y-auto px-2 py-4">
        <NavGroup items={APP_PRIMARY} pathname={pathname} collapsed={collapsed} />
        <NavGroup title="Browse" items={APP_BROWSE} pathname={pathname} collapsed={collapsed} />
        <NavGroup title="Learn" items={ABOUT_LINKS} pathname={pathname} collapsed={collapsed} />
      </nav>
      <div className={cn('space-y-3 border-t', collapsed ? 'p-2' : 'p-4')}>
        {!collapsed && <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Theme</span>
          <ThemeSwitcher compact />
        </div>}
        <div className={cn('flex items-center gap-2', collapsed && 'justify-center')}>
          <UserMenu align="start" />
          {!collapsed && <span className="min-w-0 truncate text-sm font-medium">{displayNameOf(session)}</span>}
        </div>
      </div>
    </aside>
  );
}
