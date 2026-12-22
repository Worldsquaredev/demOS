import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  BarChart3,
  BookOpen,
  FileText,
  HelpCircle,
  Home,
  Landmark,
  Settings,
  ShieldCheck,
  User,
  Users,
  Vote,
} from 'lucide-react';

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Product-tour target (lib/core/help/tours.ts). */
  tour?: string;
}

/** Single source of navigation for the header, sidebar, tabs and sheets. */
export const APP_PRIMARY: NavItem[] = [
  { href: '/dashboard', label: 'Home', icon: Home, tour: 'nav-home' },
  { href: '/communities', label: 'Groups', icon: Users, tour: 'nav-groups' },
  { href: '/activity', label: 'Activity', icon: Activity },
];

export const APP_BROWSE: NavItem[] = [
  { href: '/proposals', label: 'Proposals', icon: FileText },
  { href: '/polls', label: 'Polls', icon: BarChart3 },
  { href: '/elections', label: 'Elections', icon: Vote },
  { href: '/moderation', label: 'Moderation ledger', icon: ShieldCheck },
];

export const ABOUT_LINKS: NavItem[] = [
  { href: '/charter', label: 'The Charter', icon: Landmark },
  { href: '/help', label: 'Help & tips', icon: HelpCircle, tour: 'nav-help' },
];

export const ACCOUNT_LINKS: NavItem[] = [
  { href: '/profile', label: 'Your profile', icon: User },
  { href: '/settings', label: 'Settings', icon: Settings },
];

export const DOC_LINK: NavItem = { href: '/charter', label: 'The Charter', icon: BookOpen };

/** Routes that use the minimal, focused auth chrome. */
const AUTH_ROUTES = ['/login', '/welcome', '/auth'];

const within = (pathname: string, base: string) =>
  base === '/' ? pathname === '/' : pathname === base || pathname.startsWith(`${base}/`);

export function isActive(pathname: string, href: string) {
  const path = href.split('#')[0] || '/';
  return within(pathname, path);
}

export type ChromeMode = 'app' | 'auth';

/**
 * Two arrangements: focused chrome for sign-in flows, workspace chrome for
 * everything else. Signed-out users on app routes are handled by the gate.
 */
export function chromeMode(pathname: string): ChromeMode {
  if (AUTH_ROUTES.some((r) => within(pathname, r))) return 'auth';
  return 'app';
}

/** The community a route is about, if any (/communities/[id]). */
export function communityIdFromPath(pathname: string): string | null {
  const m = pathname.match(/^\/communities\/([^/?#]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}
