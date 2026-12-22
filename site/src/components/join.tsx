'use client';

import { useEffect, useState } from 'react';
import { decodeInviteLink, inviteAppLink } from '../../../demos/lib/core/records/invite-link';
import { detectPlatform, type Platform } from '../lib/downloads';

/**
 * demos.us.com/join (owner, 2026-12-21). An invite link opens this page when
 * demOS did not open it directly: the app is not installed, or the link was
 * opened inside a browser. The invite code is after the "#", which the
 * browser never sends to the site; this page reads it here and sends
 * nothing anywhere.
 */
export interface JoinView { name: string; isPublic: boolean; appLink: string; webLink: string }

/** What the page shows for a location hash, or null for a broken link. */
export function joinView(hash: string): JoinView | null {
  const code = hash.replace(/^#/, '').replace(/demos-invite%3A/i, 'demos-invite:');
  const link = decodeInviteLink(code);
  if (!link) return null;
  return { name: link.n || 'a group', isPublic: link.p, appLink: inviteAppLink(code), webLink: `https://demos.us.com/join#${code}` };
}

export function JoinDetails({ view, platform, copied, onCopy }: {
  view: JoinView | null; platform: Platform | null; copied?: boolean; onCopy?: () => void;
}) {
  if (!view) {
    return (
      <div className="callout callout-warning" role="alert">
        <p style={{ marginTop: 0 }}><strong>This invite link is incomplete.</strong></p>
        <p style={{ marginBottom: 0 }}>
          Some apps cut long links short. Ask the person who invited you to send it again, or to show you the QR code.
        </p>
      </div>
    );
  }
  return (
    <>
      <p>You've been invited to join <strong>{view.name}</strong> in demOS.</p>
      {!view.isPublic && (
        <p className="muted">This invitation works once, for you, and expires 7 days after it was made. A member approves your request, then you join automatically.</p>
      )}

      <section className="section" aria-labelledby="have-app">
        <h2 id="have-app">Already have demOS?</h2>
        <p><a href={view.appLink} className="btn btn-brand btn-lg">Open the invite in demOS</a></p>
        <p className="muted">
          If nothing happens: open demOS yourself, go to <strong>Groups</strong> on a computer or <strong>Communities</strong> on a phone, choose <strong>Join with an invite</strong>,
          and paste the link.
        </p>
        <p><button type="button" className="btn btn-outline btn-sm" onClick={onCopy}>{copied ? 'Link copied' : 'Copy the invite link'}</button></p>
      </section>

      <section className="section" aria-labelledby="new-here">
        <h2 id="new-here">New to demOS?</h2>
        <ol>
          <li><a href="/download/">Download demOS</a>{platform === 'android' ? ' for this phone' : platform === 'windows' ? ' for this computer' : ''} and open it.</li>
          <li>Create your account. It takes about a minute and needs no email or password.</li>
          <li>Come back to this page and choose <strong>Open the invite in demOS</strong>, or tap the invite link you were sent again.</li>
        </ol>
      </section>

      <p className="muted">This page doesn't send your invitation anywhere. Everything after the “#” in the link stays on your device.</p>
    </>
  );
}

export function JoinInvite() {
  const [hash, setHash] = useState<string | null>(null);
  const [platform, setPlatform] = useState<Platform | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const read = () => setHash(window.location.hash);
    read();
    setPlatform(detectPlatform(navigator));
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  if (hash === null) return null;
  const view = joinView(hash);
  const onCopy = () => { if (view) void navigator.clipboard?.writeText(view.webLink).then(() => setCopied(true)).catch(() => {}); };
  return <JoinDetails view={view} platform={platform} copied={copied} onCopy={onCopy} />;
}
