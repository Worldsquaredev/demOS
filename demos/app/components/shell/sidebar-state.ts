'use client';

import { useCallback, useEffect, useState } from 'react';

/** The desktop sidebar's collapsed state, kept on this device and shared by
 *  the sidebar and the page padding (owner, 2026-12-21). */
const KEY = 'demos.sidebar.collapsed';
const EVENT = 'demos-sidebar';

export function useSidebarCollapsed(): [boolean, (v: boolean) => void] {
  const [collapsed, setState] = useState(false);
  useEffect(() => {
    const read = () => { try { setState(localStorage.getItem(KEY) === '1'); } catch { /* private mode */ } };
    read();
    window.addEventListener(EVENT, read);
    return () => window.removeEventListener(EVENT, read);
  }, []);
  const set = useCallback((v: boolean) => {
    try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* private mode */ }
    setState(v);
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return [collapsed, set];
}
