'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { PanelLeftClose, PanelLeftOpen, Plus } from 'lucide-react';
import { useSidebarCollapsed } from './sidebar-state';
import { useHistory } from '@/components/history/use-history';
import { HISTORY_LOOK } from '@/components/history/history-look';
import { HISTORY_CATEGORIES } from '../../../lib/core/history/history';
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
  // `contents`: every link is its own item of the menu column, so all of
  // them spread evenly down the sidebar on any screen (owner, 2026-12-21).
  // A section title sits just above its first link without taking a slot.
  return (
    <div className="contents">
      <ul className="contents">
        {items.map(({ href, label, icon: Icon, tour }, i) => {
          const active = isActive(pathname, href);
          return (
            <li key={href} className="relative">
              {i === 0 && title && !collapsed && <SectionLabel>{title}</SectionLabel>}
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

/** History (owner, 2026-12-21): your own counts, private to you, in the
 *  category colours; each opens the History page filtered to it. Collapsed,
 *  the number sits under its icon. */
function SectionLabel({ children, ...rest }: { children: React.ReactNode } & React.HTMLAttributes<HTMLParagraphElement>) {
  return <p {...rest} className="pointer-events-none absolute left-3 top-0 -translate-y-full text-[10px] font-semibold uppercase leading-none tracking-[0.14em] text-muted-foreground">{children}</p>;
}

function HistoryGroup({ collapsed }: { pathname: string; collapsed: boolean }) {
  const { data } = useHistory();
  if (!data) return null;
  return (
    <div className="contents">
      <ul className="contents" aria-label="History">
        {/* Icons in their category colours; the numbers in the Activity icon's light blue (owner, 2026-12-21). */}
        {HISTORY_CATEGORIES.map((c, i) => {
          const look = HISTORY_LOOK[c];
          const n = data.counts[c];
          const active = false;
          return (
            <li key={c} className="relative" {...(i === 0 ? { 'data-tour': 'history' } : {})}>
              {i === 0 && !collapsed && <SectionLabel>History</SectionLabel>}{/* tour target: data-tour="history" on the first item */}
              <Link href={`/history?category=${c}`} aria-current={active ? 'page' : undefined}
                aria-label={`${look.label}: ${n}`} title={collapsed ? `${look.label}: ${n}` : undefined}
                className={cn(
                  'flex rounded-xl text-sm font-medium transition-colors duration-2 focus-ring',
                  collapsed ? 'h-10 flex-col items-center justify-center gap-0.5' : 'min-h-10 items-center gap-3 px-3',
                  active ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                )}>
                <look.icon className={cn('h-[18px] w-[18px] shrink-0', look.text)} aria-hidden="true" />
                {collapsed
                  ? <span aria-hidden="true" className="text-xs font-semibold tabular-nums text-[hsl(226_75%_44%)] dark:text-[hsl(214_95%_74%)]">{n}</span>
                  : <><span className="flex-1">{look.label}</span><span aria-hidden="true" className="font-semibold tabular-nums text-[hsl(226_75%_44%)] dark:text-[hsl(214_95%_74%)]">{n}</span></>}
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
        <Button variant="brand" shape="pill" className="h-10 w-full justify-center" aria-label={collapsed ? 'Create' : undefined} title={collapsed ? 'Create' : undefined}>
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
      <div className={cn('flex h-16 shrink-0 items-center', collapsed ? 'justify-center px-2' : 'justify-between px-5')}>
        {collapsed ? <Link href="/dashboard" aria-label="demOS home" className="focus-ring rounded-lg"><LogoMark className="h-7 w-7" /></Link> : <Logo href="/dashboard" />}
        {!collapsed && toggle}
      </div>
      {/* Owner, 2026-12-21: from below the logo to the line above the
          theme and profile, every item (the expand button when collapsed,
          Create, each link and each History count) is spaced evenly, and
          the spacing follows the window height. */}
      <div className="flex min-h-0 flex-1 flex-col justify-evenly gap-3 overflow-y-auto px-2 py-2">
        {collapsed && <div className="flex h-10 items-center justify-center">{toggle}</div>}
        <div className={collapsed ? 'px-1' : 'px-2'}><CreateMenu collapsed={collapsed} /></div>
        <nav aria-label="Primary" className="contents">
          <NavGroup items={APP_PRIMARY} pathname={pathname} collapsed={collapsed} />
          <NavGroup title="Browse" items={APP_BROWSE} pathname={pathname} collapsed={collapsed} />
          <NavGroup title="Learn" items={ABOUT_LINKS} pathname={pathname} collapsed={collapsed} />
          <HistoryGroup pathname={pathname} collapsed={collapsed} />
        </nav>
      </div>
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
