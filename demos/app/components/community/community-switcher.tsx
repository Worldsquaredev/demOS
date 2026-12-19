'use client';

import Link from 'next/link';
import { Check, Plus, Search } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { CommunityAvatar } from '@/components/ds/avatars';
import type { CommunitySummary } from '@/components/shell/use-workspace-data';
import { cn } from '@/lib/utils';

export function CommunitySwitcher({
  open,
  onOpenChange,
  communities,
  currentId,
  onChoose,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  communities: CommunitySummary[];
  currentId: string | null;
  onChoose: (id: string) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="mx-auto max-w-lg">
        <SheetHeader className="text-left">
          <SheetTitle className="font-display text-xl">Your communities</SheetTitle>
          <SheetDescription>Home shows the community you choose here.</SheetDescription>
        </SheetHeader>
        <ul className="mt-4 space-y-2">
          {communities.map((c) => {
            const current = c.id === currentId;
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => onChoose(c.id)}
                  aria-current={current ? 'true' : undefined}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-2xl border bg-card p-3 text-left transition-colors hover:bg-accent/40 focus-ring',
                    current && 'border-ring ring-2 ring-ring/20'
                  )}
                >
                  <CommunityAvatar name={c.name} size="sm" className="h-10 w-10 rounded-xl" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{c.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {(c.memberIds ?? []).length} member{(c.memberIds ?? []).length === 1 ? '' : 's'}
                    </span>
                  </span>
                  {current && <Check className="h-5 w-5 text-ring" aria-label="Current" />}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Link href="/communities" onClick={() => onOpenChange(false)} className="flex min-h-11 items-center justify-center gap-2 rounded-xl border text-sm font-semibold hover:bg-accent focus-ring">
            <Search className="h-4 w-4" aria-hidden="true" /> Browse all
          </Link>
          <Link href="/communities?new=1" onClick={() => onOpenChange(false)} className="flex min-h-11 items-center justify-center gap-2 rounded-xl border text-sm font-semibold hover:bg-accent focus-ring">
            <Plus className="h-4 w-4" aria-hidden="true" /> Create one
          </Link>
        </div>
      </SheetContent>
    </Sheet>
  );
}
