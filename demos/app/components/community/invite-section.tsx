'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import QRCode from 'qrcode';
import { Copy, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SectionHeader } from '@/components/ds/section-header';
import { Tour } from '@/components/guidance/tour';

interface JoinRequest {
  token: string;
  request: { accountId: string; displayName: string; at: number; status: 'pending' | 'approved' | 'declined' };
}

/** Group settings: Invite people (link + QR). In a private group each link
 *  works once and a member approves the person here (owner, 2026-12-19). */
export function InviteSection({ communityId, isPublic }: { communityId: string; isPublic: boolean }) {
  const [link, setLink] = useState('');
  const [message, setMessage] = useState('');
  const [copiedMessage, setCopiedMessage] = useState(false);
  const [qr, setQr] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [requests, setRequests] = useState<JoinRequest[]>([]);

  const load = useCallback(async () => {
    const r = await fetch(`/api/communities/${encodeURIComponent(communityId)}/invite-links`).catch(() => null);
    if (r?.ok) setRequests((await r.json()).requests ?? []);
  }, [communityId]);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 15_000);
    return () => clearInterval(t);
  }, [load]);

  const create = async () => {
    setBusy(true); setError(''); setCopied(false); setCopiedMessage(false);
    try {
      const r = await fetch(`/api/communities/${encodeURIComponent(communityId)}/invite-links`, { method: 'POST' });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body.error || 'Could not create an invite link.');
      setLink(body.link);
      setMessage(body.message ?? body.link);
      setQr(await QRCode.toDataURL(body.link, { width: 280, margin: 1 }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  };

  const decide = async (token: string, approve: boolean) => {
    setBusy(true); setError('');
    try {
      const r = await fetch(`/api/communities/${encodeURIComponent(communityId)}/invite-links`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, approve }),
      });
      if (!r.ok) throw new Error('Could not save that decision.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  };

  return (
    <section className="space-y-3" aria-labelledby="invite-title">
      <SectionHeader title={<span id="invite-title">Invite people</span>} description={isPublic
        ? 'Anyone with this link or QR code can join this group in demOS. You can share it as often as you like.'
        : 'Each link works once, for one person, and expires after 7 days. You approve the person before they join.'} />
      <div className="surface space-y-3 p-4">
        <Button data-tour="invite-create" onClick={() => void create()} disabled={busy}><UserPlus aria-hidden="true" /> {link ? 'Make another link' : 'Create invite link'}</Button>
        <Tour id="invite" />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {link && (
          <div className="space-y-3">
            {qr && <img src={qr} alt="QR code for this invite link" width={220} height={220} className="rounded-xl bg-white p-2" />}
            <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground" aria-label="How to invite someone">
              <li><span className="font-medium text-foreground">Send the link</span> by message or email. <span className="font-medium text-foreground">Copy message</span> adds simple steps for people new to demOS.</li>
              <li>Or, if they are next to you, they <span className="font-medium text-foreground">scan the QR code with their phone camera</span> and tap the link that appears.</li>
              <li>If demOS is installed, the link opens it. If not, the page that opens shows them how to install it first.</li>
              {!isPublic && <li>Their request appears below. <span className="font-medium text-foreground">Approve</span> it and they join automatically.</li>}
            </ol>
            <div className="flex gap-2">
              <Label htmlFor="invite-link" className="sr-only">Invite link</Label>
              <Input id="invite-link" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
              <Button variant="outline" onClick={() => { void navigator.clipboard.writeText(link).then(() => setCopied(true)).catch(() => {}); }}>
                <Copy aria-hidden="true" /> {copied ? 'Copied' : 'Copy link'}
              </Button>
            </div>
            <Button variant="secondary" onClick={() => { void navigator.clipboard.writeText(message).then(() => setCopiedMessage(true)).catch(() => {}); }}>
              <Copy aria-hidden="true" /> {copiedMessage ? 'Message copied' : 'Copy message with instructions'}
            </Button>
          </div>
        )}
      </div>
      {requests.length > 0 && (
        <div className="surface space-y-2 p-4">
          <h3 className="font-semibold">Requests to join</h3>
          <ul className="space-y-2">
            {requests.map((r) => (
              <li key={r.token} className="flex flex-wrap items-center gap-2">
                <span className="flex-1">{r.request.displayName || 'Someone'} · {r.request.accountId.slice(-6).toUpperCase()}</span>
                {r.request.status === 'pending' ? (
                  <>
                    <Button size="sm" onClick={() => void decide(r.token, true)} disabled={busy}>Approve</Button>
                    <Button size="sm" variant="outline" onClick={() => void decide(r.token, false)} disabled={busy}>Decline</Button>
                  </>
                ) : (
                  <span className="text-sm text-muted-foreground">{r.request.status === 'approved' ? 'Approved. They join automatically when their device next connects.' : 'Declined.'}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

const JOIN_STATUS: Record<string, string> = {
  sending: 'Sending your request… demOS keeps trying until the inviting device answers.',
  pending: 'Request sent. A member will approve it; you then join automatically.',
  approved: 'Approved. You join automatically as soon as the group reaches this device.',
  joined: 'You’re a member now.',
  declined: 'A member declined this request.',
  used: 'This invite link has already been used. Ask for a new one.',
  expired: 'This invite link has expired. Ask for a new one.',
  unknown: 'The inviting device does not recognise this link. Ask for a new one.',
};

interface Join { link: { c: string; n: string; p: boolean; t?: string }; status: string; error?: string }

/** Communities page: join with a pasted invite link. */
export function JoinWithInvite({ onFound }: { onFound: (communityId: string) => void }) {
  const params = useSearchParams();
  const [text, setText] = useState('');
  const fromLink = useRef(false);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [joins, setJoins] = useState<Join[]>([]);
  const load = useCallback(async () => {
    const r = await fetch('/api/invites').catch(() => null);
    if (r?.ok) setJoins((await r.json()).joins ?? []);
  }, []);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 30_000);
    return () => clearInterval(t);
  }, [load]);

  const join = async (e: React.FormEvent | null, value = text) => {
    e?.preventDefault();
    setBusy(true); setMsg('');
    try {
      const r = await fetch('/api/invites', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ link: value }) });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body.error || 'Could not use that invite.');
      setText('');
      if (body.link.p) {
        setMsg(`Connecting to "${body.link.n}"… you join automatically when it appears, usually within a minute or two.`);
        onFound(body.link.c);
      } else {
        setMsg(JOIN_STATUS[body.status] ?? '');
        await load();
      }
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    } finally { setBusy(false); }
  };

  // A link opened from outside (demos:// or the /join page) arrives as ?invite=…
  useEffect(() => {
    const invite = params?.get('invite');
    if (!invite || fromLink.current) return;
    fromLink.current = true;
    setText(invite);
    void join(null, invite);
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const privateJoins = joins.filter((j) => !j.link.p);
  return (
    <section className="space-y-2" aria-labelledby="join-invite-title" data-tour="groups-invite">
      <h2 id="join-invite-title" className="font-display text-lg font-semibold">Join with an invite</h2>
      <p className="max-w-xl text-sm text-muted-foreground">Paste the invite link someone sent you (it starts with https://demos.us.com/join) and choose Join. On a phone you can also scan an invite QR code with the camera.</p>
      <form onSubmit={(e) => void join(e)} className="flex max-w-xl gap-2">
        <Label htmlFor="invite-paste" className="sr-only">Invite link</Label>
        <Input id="invite-paste" placeholder="https://demos.us.com/join#…" value={text} onChange={(e) => setText(e.target.value)} />
        <Button type="submit" disabled={busy || !text.trim()}>Join</Button>
      </form>
      {msg && <p role="status" className="text-sm text-muted-foreground">{msg}</p>}
      {privateJoins.length > 0 && (
        <ul className="space-y-1 text-sm">
          {privateJoins.map((j) => (
            <li key={j.link.t}><span className="font-medium">{j.link.n || 'A private group'}</span> — <span className="text-muted-foreground">{JOIN_STATUS[j.status] ?? ''}</span></li>
          ))}
        </ul>
      )}
    </section>
  );
}
