'use client';

import { useQuery } from '@tanstack/react-query';
import { useSession } from 'next-auth/react';
import { useSyncExternalStore } from 'react';
import { getMutedCommunities, onMutesChanged, getNotificationPreferences, notificationEnabled, DEFAULT_NOTIFICATION_PREFERENCES, type NotificationPreferences, getFeedSkips, feedSkipHides, type FeedSkip } from '@/lib/ui/local-prefs';

export interface ActivityItem {
  kind: string;
  message: string;
  href: string;
  createdAt?: string;
  /** Community the item belongs to — drives per-community mute (ADR 020). */
  communityId?: string | null;
}

export interface CommunitySummary {
  id: string;
  name: string;
  description?: string;
  memberIds?: string[];
  createdById?: string;
  createdAt?: string;
  virtual?: boolean;
  visibility?: 'public' | 'private';
}

export const sessionUserKey = (session: ReturnType<typeof useSession>['data']) =>
  (session?.user as { id?: string } | undefined)?.id ?? session?.user?.email ?? null;

/** Local per-community mutes (ADR 020) — re-reads when any toggle
 *  in this tab writes the setting. */
export function useMutedCommunities(): Set<string> {
  const mutes = useSyncExternalStore(
    onMutesChanged,
    () => JSON.stringify(getMutedCommunities()),
    () => '[]',
  );
  return new Set(JSON.parse(mutes) as string[]);
}

/** Feed keys currently hidden by `demos.feed-skips` — re-reads when a
 *  skip is written in this tab (skips share the mutes-change event). */
export function useHiddenFeedKeys(): Set<string> {
  const raw = useSyncExternalStore(
    onMutesChanged,
    () => JSON.stringify(getFeedSkips()),
    () => '{}',
  );
  const skips = JSON.parse(raw) as Record<string, FeedSkip>;
  const now = Date.now();
  return new Set(Object.keys(skips).filter((k) => feedSkipHides(skips[k], now)));
}

export function useNotificationPreferences(): NotificationPreferences {
  return JSON.parse(useSyncExternalStore(
    onMutesChanged,
    () => JSON.stringify(getNotificationPreferences()),
    () => JSON.stringify(DEFAULT_NOTIFICATION_PREFERENCES),
  ));
}

/** The signed-in member's real activity feed (GET /api/activity),
 *  minus items from muted communities (ADR 020, local-only filter). */
export function useActivity() {
  const { status } = useSession();
  const muted = useMutedCommunities();
  const preferences = useNotificationPreferences();
  return useQuery<{ items: ActivityItem[] }>({
    queryKey: ['activity', [...muted].sort().join(','), preferences],
    queryFn: async () => {
      const res = await fetch('/api/activity');
      if (!res.ok) return { items: [] };
      const data = await res.json();
      return {
        items: (data.items ?? []).filter(
          (i: ActivityItem) => (!i.communityId || !muted.has(i.communityId)) && notificationEnabled(i.kind, preferences),
        ),
      };
    },
    enabled: status === 'authenticated',
    staleTime: 30_000,
  });
}

/** All communities (public list), plus the ones the member belongs to. */
export function useCommunities() {
  const { data: session } = useSession();
  const userKey = sessionUserKey(session);
  const query = useQuery<CommunitySummary[]>({
    queryKey: ['communities'],
    queryFn: async () => {
      const res = await fetch('/api/communities');
      if (!res.ok) throw new Error('Failed to load communities');
      return (await res.json()).data ?? [];
    },
    staleTime: 30_000,
  });
  const mine = (query.data ?? []).filter((c) => !!userKey && (c.memberIds ?? []).includes(userKey));
  return { ...query, mine, userKey };
}
