'use client';

import Link from 'next/link';
import { DownloadButton } from './download-button';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Menu, Moon, Sun, X } from './icons';
import { glideToId } from './smooth-scroll-link';

const LINKS: Array<{ href: string; label: string }> = [
  { href: '/changelog/', label: "What's new" },
  { href: '/report/', label: 'Report a problem' },
];

/**
 * Light/dark toggle.
 *
 * The public claim is "no persistent storage" — honored
 * literally: the chosen theme lives only in memory (a React state and the
 * `.dark` class on <html>), never in localStorage, sessionStorage, or a
 * cookie. Each page load starts from the OS `prefers-color-scheme` (the
 * inline boot script in app/layout.tsx applies it before paint); toggling
 * overrides it for the rest of that visit only. If the visitor hasn't
 * toggled, the site keeps following live OS scheme changes.
 */
export function ThemeToggle() {
  // null = not yet mounted; the boot script may already have set .dark.
  const [dark, setDark] = useState<boolean | null>(null);
  const overridden = useRef(false);

  useEffect(() => {
    setDark(document.documentElement.classList.contains('dark'));
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => {
      if (overridden.current) return;
      document.documentElement.classList.toggle('dark', e.matches);
      setDark(e.matches);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const toggle = () => {
    const next = !document.documentElement.classList.contains('dark');
    overridden.current = true;
    document.documentElement.classList.toggle('dark', next);
    setDark(next);
  };

  return (
    <button
      type="button"
      className="theme-toggle"
      onClick={toggle}
      aria-pressed={dark === true}
      aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
      title="Theme follows your system until you toggle; the choice is kept in memory only for this visit."
    >
      <span aria-hidden="true" className="theme-icon">{dark ? <Sun size={18} /> : <Moon size={18} />}</span>
    </button>
  );
}

/** Landing-page sections, in page order (ids live in home.tsx). */
const SECTIONS: Array<{ id?: string; href?: string; label: string }> = [
  { id: 'how-it-works', label: 'How it works' },
  { id: 'trust', label: 'Built to earn trust' },
  { href: '/technology/', label: 'Explore the technology' },
  { id: 'today', label: 'demOS in action' },
  { id: 'demo', label: 'Try it now' },
  { id: 'looking-ahead', label: 'Looking ahead' },
];

export function SiteNav() {
  const pathname = usePathname() ?? '/';
  const navRef = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    const onDown = (e: PointerEvent) => { if (!navRef.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDown); };
  }, [open]);

  const goToSection = (e: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    setOpen(false);
    if (pathname === '/' && glideToId(id)) e.preventDefault();
  };

  // The sticky header's height changes when the nav wraps; in-page anchors
  // (e.g. "See how it works") offset by it via html scroll-padding-top.
  useEffect(() => {
    const header = navRef.current?.closest('.site-header');
    if (!header) return;
    const root = document.documentElement;
    const update = () => root.style.setProperty('--site-header-h', `${header.getBoundingClientRect().height}px`);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(header);
    return () => ro.disconnect();
  }, []);

  return (
    <nav ref={navRef} className="site-nav" aria-label="Primary">
      <button
        type="button"
        className="menu-toggle"
        aria-expanded={open}
        aria-controls="site-menu"
        aria-label={open ? 'Close menu' : 'Open menu'}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? <X size={22} /> : <Menu size={22} />}
      </button>
      <div id="site-menu" className="site-menu" hidden={!open}>
        <ul className="site-menu-sections">
          {SECTIONS.map((s) => (
            <li key={s.label}>
              {s.id
                ? <a href={`/#${s.id}`} onClick={(e) => goToSection(e, s.id!)}>{s.label}</a>
                : (
                  <Link href={s.href!} aria-current={pathname.startsWith(s.href!) ? 'page' : undefined} onClick={() => setOpen(false)}>
                    {s.label}
                  </Link>
                )}
            </li>
          ))}
        </ul>
        <div className="site-menu-actions">
          <DownloadButton onClick={() => setOpen(false)} />
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="btn btn-outline"
              aria-current={pathname.startsWith(l.href) ? 'page' : undefined}
              onClick={() => setOpen(false)}
            >
              {l.label}
            </Link>
          ))}
          <ThemeToggle />
        </div>
      </div>
    </nav>
  );
}
