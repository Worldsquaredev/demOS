'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Activity } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getActivitySeenAt, hasUnseenActivity } from '@/lib/ui/local-prefs';
import { useActivity } from './use-workspace-data';

/**
 * Activity shortcut. A small dot appears only when there is real activity
 * newer than the member's last visit to /activity: no counts, no urgency.
 */
export function ActivityBell({ className }: { className?: string }) {
  const pathname = usePathname();
  const { data } = useActivity();
  const [seenAt, setSeenAt] = useState<number | null>(null);
  useEffect(() => setSeenAt(getActivitySeenAt()), [pathname]);
  const unseen = seenAt !== null && hasUnseenActivity(data?.items ?? [], seenAt);

  return (
    <Link
      href="/activity"
      aria-label={unseen ? 'Activity (new since your last visit)' : 'Activity'}
      className={cn(
        'relative inline-flex h-11 w-11 items-center justify-center rounded-full text-foreground transition-colors hover:bg-accent focus-ring',
        className
      )}
    >
      <Activity className="h-5 w-5" aria-hidden="true" />
      {unseen && (
        <span
          aria-hidden="true"
          className="absolute right-2.5 top-2.5 h-2.5 w-2.5 rounded-full bg-primary ring-2 ring-background"
        />
      )}
    </Link>
  );
}
