'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { LogIn } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ds/page-header';
import { PollsFeed } from '@/components/community/global-polls';
import { useActivity, useCommunities } from '@/components/shell/use-workspace-data';
import { markActivitySeen } from '@/lib/ui/local-prefs';

/**
 * The Activity page (owner, 2026-12-21): the same feed as Home, with
 * everything in one list: what you created or took part in ("My stuff" on
 * Home) and everything else from your groups and Global, in the order both
 * apps share (lib/core/feed/rank.ts).
 */
export default function ActivityPage() {
  const { status } = useSession();
  const { data } = useActivity();
  const { mine } = useCommunities();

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

  const items = data?.items ?? [];
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-5 sm:px-6 lg:py-8">
      <PageHeader title="Activity" description="Everything in your groups and Global, most urgent first: meetings happening now, votes closing soon, then news." />
      <PollsFeed
        show="all"
        title="Everything"
        href=""
        cap={60}
        mineIds={new Set(mine.map((c) => c.id))}
        communityNames={new Map(mine.map((c) => [c.id, c.name]))}
        updates={items.map((i) => ({ key: `act:${i.kind}:${i.href}:${i.createdAt ?? ''}`, message: i.message, href: i.href, communityId: i.communityId ?? null, at: i.createdAt ?? null, mine: true }))}
        emptyText="Nothing yet. Meetings, votes and news from your groups, and what happens to your own proposals and polls, show up here."
      />
    </div>
  );
}
