'use client';

import { useEffect } from 'react';
import { useSession } from 'next-auth/react';
import { toast } from '@/components/ui/use-toast';

/** Approved invites become memberships on this device without a button
 *  press (owner, 2026-12-21). This keeps them moving on every page and tells
 *  the person once, with a toast, when they have joined. */
export function InviteWatcher({ intervalMs = 20_000 }: { intervalMs?: number }) {
  const { status } = useSession();
  useEffect(() => {
    if (status !== 'authenticated') return;
    let stopped = false;
    const tick = async () => {
      const r = await fetch('/api/invites').catch(() => null);
      if (stopped || !r?.ok) return;
      const body = await r.json().catch(() => null) as { joined?: Array<{ communityId: string; name: string }> } | null;
      for (const j of body?.joined ?? []) {
        toast({
          title: `You're now a member of ${j.name || 'a new group'}`,
          description: 'Your invitation was approved. You’ll find the group under Groups.',
        });
      }
    };
    void tick();
    const t = setInterval(() => void tick(), intervalMs);
    return () => { stopped = true; clearInterval(t); };
  }, [status, intervalMs]);
  return null;
}
