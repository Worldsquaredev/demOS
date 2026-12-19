'use client';

import type { ReactNode } from 'react';

const DURATION_MS = 1200;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Glide the page to `to` more slowly than CSS smooth scrolling allows.
 *  Returns false (caller should fall back to a plain jump) under reduced motion. */
function glideTo(to: number, done?: () => void): boolean {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  const from = window.scrollY;
  const start = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / DURATION_MS);
    window.scrollTo({ top: from + (to - from) * ease(t), behavior: 'instant' });
    if (t < 1) requestAnimationFrame(step);
    else done?.();
  };
  requestAnimationFrame(step);
  return true;
}

/** Glide to the element with this id, below the sticky header
 *  (html scroll-padding-top), then put the hash in the URL. Returns false
 *  when the caller should let the browser jump instead. */
export function glideToId(id: string): boolean {
  const target = document.getElementById(id);
  if (!target) return false;
  const offset = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
  const to = target.getBoundingClientRect().top + window.scrollY - offset;
  return glideTo(to, () => history.replaceState(null, '', '#' + id));
}

/** In-page anchor that glides to its target, honoring reduced motion. */
export function SmoothScrollLink({ href, className, children }: { href: `#${string}`; className?: string; children: ReactNode }) {
  const onClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (glideToId(href.slice(1))) e.preventDefault();
  };
  return <a href={href} className={className} onClick={onClick}>{children}</a>;
}

/** Glides back to the top of the page. */
export function BackToTop({ className, children }: { className?: string; children: ReactNode }) {
  const onClick = () => {
    if (!glideTo(0)) window.scrollTo({ top: 0, behavior: 'instant' });
  };
  return <button type="button" className={className} onClick={onClick}>{children}</button>;
}
