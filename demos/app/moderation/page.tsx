'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

function AccountReview() {
  const [target, setTarget] = useState('');
  const [state, setState] = useState<any>(null);
  const [body, setBody] = useState('');
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  async function load(id = target) {
    const res = await fetch(`/api/reports?targetType=account&targetId=${encodeURIComponent(id)}`);
    const data = await res.json(); if (!res.ok) throw new Error(data.error); setState(data);
  }
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('account');
    if (id) { setTarget(id); load(id).catch(e => setError(e.message)); }
    const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer);
  }, []);
  async function act(action: string, reviewId?: string, choice?: string) {
    setError('');
    try {
      const res = await fetch('/api/reports', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetId: target, targetType: 'account', action: action === 'flag' ? undefined : action, reviewId, body, choice, category: 'spam', reason: body }) });
      const data = await res.json(); if (!res.ok) throw new Error(data.error); await load();
    } catch (e) { setError((e as Error).message); }
  }
  const button = 'rounded border border-input px-3 py-2 text-sm';
  return <section className="space-y-3 rounded border p-4" aria-label="Account review">
    <h2 className="text-xl font-semibold">Account review</h2>
    <p>Human accounts must never be removed. Flag only suspected non-human accounts, with behavior evidence. A response is evidence for the panel, not a veto. Panel ballots are attributed.</p>
    <label className="block">Account ID<input className="block w-full rounded border border-input p-2" value={target} onChange={e => { setTarget(e.target.value); setState(null); }} /></label>
    <label className="block">Behavior evidence or response<textarea className="block w-full rounded border border-input p-2" maxLength={5000} value={body} onChange={e => setBody(e.target.value)} /></label>
    <div className="flex flex-wrap gap-2"><button className={button} onClick={() => load().catch(e => setError(e.message))}>View review</button><button className={button} onClick={() => act('flag')}>Flag account</button></div>
    {error && <p role="alert">{error}</p>}
    {state && <>{state.status === 'removed' && <Badge variant="outline">Removed account</Badge>}<p role="status">{state.status === 'removed' ? 'Removed account — new writes blocked; history retained.' : 'Account not removed.'}</p>
      {state.reviews?.map((r: any) => <article key={r.id} className="space-y-2 border-t pt-3">
        <h3 className="font-semibold">{r.appealOf ? 'Appeal review' : 'Initial review'}</h3>
        <p>Challenge closes {new Date(r.challengeEndsAt).toLocaleString()}. Voting closes {new Date(r.voteEndsAt).toLocaleString()}.</p>
        <p>Voting time remaining: {Math.max(0, Math.ceil((Date.parse(r.voteEndsAt) - now) / 1000))} seconds</p>
        <p>Outcome: {r.outcome.pending ? 'Pending' : r.outcome.passed ? 'Passed' : 'Not passed'}. {r.outcome.forCount} For / {r.outcome.againstCount} Against. Turnout required: {r.outcome.quorumRequired}; For required: {r.outcome.approvalRequired}.</p>
        <h4>Behavior evidence</h4>{r.evidence.map((e: any, i: number) => <p key={i}>{e?.reason || e?.category}</p>)}
        <h4>Accused response</h4>{r.responses.map((e: any) => <p key={e.id}>{e.body}</p>)}
        <h4>Attributed panel ballots</h4>{r.outcome.panel.map((id: string) => <p key={id} className="break-all">{id}: {r.ballots.find((b: any) => b.authorId === id)?.choice ?? 'Not cast'}</p>)}
        <div className="flex flex-wrap gap-2"><button className={button} onClick={() => act('response', r.id)}>Submit response</button>{['for', 'against'].map(choice => <button key={choice} className={button} onClick={() => act('ballot', r.id, choice)}>{choice === 'for' ? 'For' : 'Against'}</button>)}
          {!r.appealOf && <><button className={button} onClick={() => act('appeal', r.id)}>Appeal</button><button className={button} onClick={() => act('review2', r.id)}>Start appeal review</button></>}</div>
        <p>Appeal closes {new Date(r.appealEndsAt).toLocaleString()}. A fresh draw can include previous panel members.</p>
      </article>)}
      {state.removalAllowed && state.status !== 'removed' && <button className={button} onClick={() => act('remove')}>Record passed removal</button>}
    </>}
  </section>;
}
import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Flag, ShieldCheck, Trash2 } from 'lucide-react';

const LABELS: Record<string, string> = {
  hate: 'Hate speech',
  violence: 'Calls for violence',
  illegal: 'Illegal content',
  harassment: 'Harassment',
  spam: 'Spam',
  'community-rule': 'Community rules',
  'place-claim': 'Claims to speak for a place',
};

// The public moderation ledger — every flag, every outcome, in the open.
// Who flagged stays private; what was done is everyone's business.
export default function ModerationPage() {
  const { data, isLoading } = useQuery<{ data: any[] }>({
    queryKey: ['reports-ledger'],
    queryFn: async () => {
      const res = await fetch('/api/reports?all=1');
      if (!res.ok) throw new Error('Failed to load');
      return res.json();
    },
  });

  const reports = data?.data ?? [];

  return (
    <div className="container mx-auto max-w-3xl px-4 py-12 space-y-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-bold flex items-center gap-3">
          <ShieldCheck className="h-8 w-8 text-primary" /> Moderation ledger
        </h1>
        <p className="text-muted-foreground">
          Every report and its outcome — in the open. What gets flagged, hidden,
          or removed is decided by members, and visible to everyone.
        </p>
      </div>

      <AccountReview />
      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : reports.length === 0 ? (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            Nothing has been flagged yet. That can mean healthy conversation —
            or that nobody knows they can. The flag button lives on every
            proposal, poll, and comment.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {reports.map((r: any) => (
            <Card key={r.id}>
              <CardHeader className="py-4">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <CardTitle className="text-sm flex items-center gap-2 font-medium">
                    {r.kind === 'purge'
                      ? <Trash2 className="h-4 w-4 text-destructive" />
                      : <Flag className="h-4 w-4 text-amber-500" />}
                    {r.kind === 'purge'
                      ? 'Content purge'
                      : `${LABELS[r.category] ?? r.category} report`}
                  </CardTitle>
                  <span className="text-xs text-muted-foreground">
                    {r.createdAt ? new Date(r.createdAt).toLocaleString() : ''}
                  </span>
                </div>
                <CardDescription className="text-xs space-x-2">
                  <Badge variant="outline">{r.targetType ?? 'content'}</Badge>
                  {r.kind === 'purge' ? (
                    // ADR 043: purge rows are attributed to the purging
                    // node account; the fingerprint is all that is ever
                    // published — the content is never shown.
                    <span>
                      purged by {r.authorId} — content withheld by fingerprint
                      {r.sealed ? ' (sealed)' : ''}
                    </span>
                  ) : (
                    <Link
                      href={r.targetType === 'account' ? `/moderation?account=${encodeURIComponent(r.targetId)}` : r.targetType === 'poll' ? `/polls/${r.targetId}` : r.targetType === 'community' ? `/communities/${r.targetId}` : `/proposals/${r.targetId}`}
                      className="underline"
                    >
                      View flagged content
                    </Link>
                  )}
                  {r.targetType === 'account' && r.kind !== 'purge' && <span>{r.status}: {r.outcomes?.map((o: any) => o.pending ? 'Pending' : o.passed ? 'Passed' : 'Not passed').join(' / ')}</span>}
                  {r.reason && <span>— “{r.reason}”</span>}
                </CardDescription>
              </CardHeader>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
