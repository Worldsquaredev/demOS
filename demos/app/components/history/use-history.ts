'use client';

import { useQuery } from '@tanstack/react-query';
import { useSession } from 'next-auth/react';
import type { HistoryCategory, HistoryItem } from '../../../lib/core/history/history';

/** Your history and its counts (owner, 2026-12-21): private, from this device. */
export function useHistory() {
  const { status } = useSession();
  return useQuery<{ items: HistoryItem[]; counts: Record<HistoryCategory, number> }>({
    queryKey: ['history'],
    queryFn: async () => {
      const res = await fetch('/api/history');
      if (!res.ok) throw new Error('Could not load your history');
      return res.json();
    },
    enabled: status === 'authenticated',
    refetchInterval: 60_000,
  });
}
