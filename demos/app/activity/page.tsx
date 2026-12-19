'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { Activity, LogIn } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ds/page-header';
import { ActivityList } from '@/components/activity/activity-list';
import { useActivity, useHiddenFeedKeys, type ActivityItem } from '@/components/shell/use-workspace-data';
import { markActivitySeen } from '@/lib/ui/local-prefs';
import { activityItemKey } from '@/lib/activity-items';

function dayLabel(iso?: string) {
  if (!iso) return 'Earlier';
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
}

function groupByDay(items: ActivityItem[]) {
  const groups: Array<{ label: string; items: ActivityItem[] }> = [];
  for (const item of items) {
    const label = dayLabel(item.createdAt);
    const last = groups[groups.length - 1];
    if (last?.label === label) last.items.push(item);
    else groups.push({ label, items: [item] });
  }
  return groups;
}

export default function ActivityPage() {
  const { status } = useSession();
  const { data, isLoading } = useActivity();
  const skipped = useHiddenFeedKeys();

  // Opening Activity clears the calm "new" dot on the bell.
  useEffect(() => {
    if (status === 'authenticated') markActivitySeen();
  }, [status, data]);

  if (status === 'unauthenticated') {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <h1 className="font-display text-display-md">Activity</h1>
        <p className="mt-3 text-muted-foreground">Sign in to see what’s happened on your proposals and polls.</p>
        <Button asChild shape="pill" className="mt-6"><Link href="/login"><LogIn aria-hidden="true" /> Sign in</Link></Button>
      </div>
    );
  }

  const items = (data?.items ?? []).filter((i) => !skipped.has(activityItemKey(i)));
  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 py-5 sm:px-6 lg:py-8">
      <PageHeader title="Activity" description="Seconds, votes opened, comments, and flags on your proposals, polls, and content." />
      {isLoading || status === 'loading' ? (
        <div className="space-y-2.5">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16 w-full rounded-2xl" />)}
        </div>
      ) : items.length === 0 ? (
        <EmptyState icon={Activity} title="Nothing new yet" description="When someone seconds your proposal, comments on it, or opens a vote, it appears here." />
      ) : (
        groupByDay(items).map((g) => (
          <section key={g.label} aria-label={g.label} className="space-y-2">
            <h2 className="px-1 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">{g.label}</h2>
            <ActivityList items={g.items} />
          </section>
        ))
      )}
    </div>
  );
}
