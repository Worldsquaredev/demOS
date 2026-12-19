'use client';

import Link from 'next/link';
import { signOut, useSession } from 'next-auth/react';
import { HelpCircle, LogOut, Settings, User } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { UserAvatar } from '@/components/ds/avatars';
import { ThemeSwitcher } from './theme-switcher';

export function displayNameOf(session: ReturnType<typeof useSession>['data']) {
  return session?.user?.name || session?.user?.email || 'Account';
}

/** Avatar button with account links, appearance, and sign-out. */
export function UserMenu({ align = 'end' }: { align?: 'start' | 'end' }) {
  const { data: session } = useSession();
  const name = displayNameOf(session);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="inline-flex h-11 w-11 items-center justify-center rounded-full focus-ring"
        aria-label={`Account menu for ${name}`}
      >
        <UserAvatar name={name} size="sm" className="h-9 w-9" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="w-64">
        <DropdownMenuLabel className="font-normal">
          <span className="block text-xs text-muted-foreground">Signed in as</span>
          <span className="block truncate font-semibold">{name}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/profile">
            <User className="h-4 w-4" aria-hidden="true" /> Your profile
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/settings">
            <Settings className="h-4 w-4" aria-hidden="true" /> Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/help">
            <HelpCircle className="h-4 w-4" aria-hidden="true" /> Help & tips
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <div className="px-1.5 py-1.5">
          <p className="mb-1.5 px-1 text-xs font-medium text-muted-foreground">Appearance</p>
          <ThemeSwitcher className="w-full" />
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => signOut({ callbackUrl: '/' })}>
          <LogOut className="h-4 w-4" aria-hidden="true" /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
