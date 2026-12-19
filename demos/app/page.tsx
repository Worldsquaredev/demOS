'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/**
 * The desktop app has no public homepage: '/' routes into the app by
 * device state — no account → Welcome, locked → Unlock, unlocked → Home.
 * A status failure falls back to Welcome, which re-checks and routes on.
 */
export default function RootPage() {
  const router = useRouter();
  useEffect(() => {
    let active = true;
    fetch('/api/device/status')
      .then((r) => r.json())
      .then((s) => {
        if (!active) return;
        if (!s.hasAccount) router.replace('/welcome');
        else router.replace(s.unlocked ? '/dashboard' : '/login');
      })
      .catch(() => {
        if (active) router.replace('/welcome');
      });
    return () => {
      active = false;
    };
  }, [router]);
  return <p role="status" className="p-6">Loading…</p>;
}
