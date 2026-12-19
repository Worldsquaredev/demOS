import Link from 'next/link';
import type { ReactNode } from 'react';
import { SiteNav } from './site-nav';
import { BackToTop } from './smooth-scroll-link';
import { CharterButton } from './charter-dialog';
import { ArrowUp } from './icons';
import logo from '../../../demos/app/public/logo-color.png';
import { COPYRIGHT_LINE } from '../../../demos/lib/core/source';
import { wording as wordingFor, type Wording } from '../lib/publication';

/** Without release data (tests), the footer makes the fewest claims. */
const CAUTIOUS = wordingFor('0.0.0', { sourcePublic: false, teamOnlyTesting: true });

export function SiteShell({ children, wording = CAUTIOUS }: { children: ReactNode; wording?: Wording }) {
  return (
    <div className="site-shell">
      <a href="#main" className="skip-link">Skip to content</a>
      <header className="site-header">
        <div className="site-header-inner">
          <Link href="/" className="site-brand">
            <span className="site-brand-mark" aria-hidden="true" style={{ maskImage: `url(${logo.src})`, WebkitMaskImage: `url(${logo.src})` }} />
            <span>demOS</span><span className="badge badge-beta">beta</span>
          </Link>
          <SiteNav />
        </div>
      </header>
      <main className="site-main" id="main">{children}</main>
      <footer className="site-footer">
        <p className="footer-note">{wording.trustLine}</p>
        {/* License, source and name-policy links appear only once the public
            source repository exists (src/lib/publication.ts). */}
        {wording.sourceUrl && wording.licenseUrl && wording.trademarkUrl && (
          <p className="footer-legal">
            {COPYRIGHT_LINE.replace('Copyright (C)', '©')} · Free software under the{' '}
            <a href={wording.licenseUrl}>GNU AGPL v3 or later</a> · <a href={wording.sourceUrl}>Source code</a> ·{' '}
            <a href={wording.trademarkUrl}>Name and logo policy</a>
          </p>
        )}
        <div className="site-footer-inner">
          <div className="footer-links">
            <CharterButton />
            <Link href="/report/" prefetch={false} className="btn btn-charter">Report a problem</Link>
          </div>
          <BackToTop className="btn btn-outline">Return to top <ArrowUp size={16} /></BackToTop>
        </div>
      </footer>
    </div>
  );
}
