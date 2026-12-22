'use client';

import { usePathname } from 'next/navigation';
import { MotionConfig } from 'framer-motion';
import { MobileNav } from '@/components/mobile-nav';
import { Logo } from '@/components/brand/logo';
import { cn } from '@/lib/utils';
import { chromeMode } from './nav-config';
import { AppTopBar, SideNav } from './app-nav';
import { useSidebarCollapsed } from './sidebar-state';
import { AppFooter } from './footers';
import { ThemeColorSync, ThemeSwitcher } from './theme-switcher';
import { OpeningGate } from './opening-gate';
const TAB_SPACE = 'pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-0';

/**
 * One coherent environment with two arrangements:
 * - app:  workspace: top bar + bottom tabs on phones, sidebar on desktop
 * - auth: sign-in flows: minimal, focused chrome
 */
export function AppChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? '/';
  const mode = chromeMode(pathname);
  const [collapsed] = useSidebarCollapsed();

  return (
    <MotionConfig reducedMotion="user">
      <ThemeColorSync />
      {mode === 'app' && (
        <OpeningGate><div className={cn('min-h-dvh', collapsed ? 'lg:pl-[4.5rem]' : 'lg:pl-64')}>
          <SideNav />
          <AppTopBar />
          <main id="main-content" tabIndex={-1} className={cn('focus:outline-none', TAB_SPACE)}>
            {children}
            <AppFooter />
          </main>
        </div><MobileNav /></OpeningGate>
      )}
      {mode === 'auth' && (
        <div className="flex min-h-dvh flex-col">
          <header className="container flex h-16 max-w-5xl items-center justify-between">
            <Logo />
            <ThemeSwitcher compact />
          </header>
          <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
            {children}
          </main>
        </div>
      )}
    </MotionConfig>
  );
}
