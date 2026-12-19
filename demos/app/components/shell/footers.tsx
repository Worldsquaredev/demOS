'use client';

import Link from 'next/link';
import { CHANGELOG_URL } from '../../../lib/core/release/whats-new';

const FOOTER_NOTE = 'demOS is open source and free with no ads or data mining, ever.';

/** The website's release history. In the installed Windows app the node
 *  hands the fixed address to the system browser (a link cannot leave the
 *  app window); elsewhere the link opens it in a new tab. */
async function openWhatsNew(e: React.MouseEvent<HTMLAnchorElement>) {
  e.preventDefault();
  const r = await fetch('/api/whats-new', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'open-history' }),
  }).then((res) => (res.ok ? res.json() : null)).catch(() => null);
  if (!r?.opened) window.open(CHANGELOG_URL, '_blank', 'noopener,noreferrer');
}

export function AppFooter() {
  return (
    <footer className="mx-auto max-w-5xl px-4 pb-6 pt-10 text-center text-xs text-muted-foreground sm:px-6">
      <p>{FOOTER_NOTE}</p>
      <p className="mt-2 space-x-4">
        <Link href="/charter" className="hover:text-foreground hover:underline">Charter</Link>
        <Link href="/help" className="hover:text-foreground hover:underline">Help</Link>
        <a href={CHANGELOG_URL} onClick={(e) => void openWhatsNew(e)} rel="noopener noreferrer"
          className="hover:text-foreground hover:underline">What&apos;s new</a>
      </p>
    </footer>
  );
}
