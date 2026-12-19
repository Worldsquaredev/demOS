'use client';

import Link from 'next/link';
import { signOut } from 'next-auth/react';
import { LogOut } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { IconChip } from '@/components/ds/icon-chip';
import { ThemeSwitcher } from './theme-switcher';
import { ABOUT_LINKS, ACCOUNT_LINKS, APP_BROWSE, type NavItem } from './nav-config';
import { useCreateOptions } from './create-options';

type SheetProps = { open: boolean; onOpenChange: (open: boolean) => void };

export function CreateSheet({ open, onOpenChange }: SheetProps) {
  const { options, communityId } = useCreateOptions();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="mx-auto max-w-lg">
        <SheetHeader className="text-left">
          <SheetTitle className="font-display text-xl">Start something</SheetTitle>
          <SheetDescription>
            {communityId ? 'New items go to your current community.' : 'Choose a community as you go.'}
          </SheetDescription>
        </SheetHeader>
        <ul className="mt-4 space-y-2">
          {options.map((o) => (
            <li key={o.label}>
              <Link
                href={o.href}
                onClick={() => onOpenChange(false)}
                className="flex items-center gap-3 rounded-2xl border bg-card p-3 transition-colors hover:border-primary/30 hover:bg-accent/40 focus-ring"
              >
                <IconChip icon={o.icon} tone={o.tone} />
                <span className="min-w-0">
                  <span className="block font-semibold">{o.label}</span>
                  <span className="block text-sm text-muted-foreground">{o.hint}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </SheetContent>
    </Sheet>
  );
}

function LinkGroup({ title, items, onNavigate }: { title: string; items: NavItem[]; onNavigate: () => void }) {
  return (
    <div>
      <p className="mb-1 px-1 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">{title}</p>
      <ul className="grid grid-cols-2 gap-1.5">
        {items.map(({ href, label, icon: Icon }) => (
          <li key={href}>
            <Link
              href={href}
              onClick={onNavigate}
              className="flex min-h-11 items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm font-medium transition-colors hover:bg-accent focus-ring"
            >
              <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function MoreSheet({ open, onOpenChange, signedIn }: SheetProps & { signedIn: boolean }) {
  const close = () => onOpenChange(false);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="mx-auto max-w-lg">
        <SheetHeader className="text-left">
          <SheetTitle className="font-display text-xl">More</SheetTitle>
          <SheetDescription className="sr-only">More places and settings</SheetDescription>
        </SheetHeader>
        <div className="mt-4 space-y-5">
          <LinkGroup title="Browse" items={APP_BROWSE} onNavigate={close} />
          <LinkGroup title="Learn" items={ABOUT_LINKS} onNavigate={close} />
          {signedIn && <LinkGroup title="Account" items={ACCOUNT_LINKS} onNavigate={close} />}
          <div>
            <p className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Appearance</p>
            <ThemeSwitcher className="w-full" />
          </div>
          {signedIn && (
            <button
              type="button"
              onClick={() => signOut({ callbackUrl: '/' })}
              className="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-ring"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" /> Sign out
            </button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
