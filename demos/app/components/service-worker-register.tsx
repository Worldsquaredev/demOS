'use client';

import { useEffect } from 'react';

// Registers the PWA service worker in production only — a dev-mode cache
// would serve stale code and hide changes. Runs once, after mount.
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Offline support is progressive — registration failure is non-fatal.
    });
  }, []);
  return null;
}
