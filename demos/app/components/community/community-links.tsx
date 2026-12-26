'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Link2, MessageCircle, MessagesSquare, Plus, Slack, X, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { toast } from '@/components/ui/use-toast';
import type { CommunityDetail } from '@/components/community/use-community';
import {
  diffLinks, isLinkUrl, linkLabel, linkService, normalizeLinkUrl,
  MAX_LINKS_PER_CHANGE, MAX_LINK_LABEL, MAX_LINK_URL, type CommunityLink, type LinksChange,
} from '../../../lib/core/records/links';

const ICONS: Record<string, LucideIcon> = {
  Slack, 'Microsoft Teams': MessagesSquare, Discord: MessageCircle,
};

interface Props {
  communityId: string;
  links?: CommunityDetail['links'];
  isMember: boolean;
  readOnly?: boolean;
  /** Whether the group decides link changes by consent (the default). */
  byConsent: boolean;
}

interface Row { url: string; label: string }

export function CommunityLinks({ communityId, links, isMember, readOnly = false, byConsent }: Props) {
  const queryClient = useQueryClient();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState('');

  const propose = useMutation({
    mutationFn: async (change: LinksChange) => {
      const res = await fetch(`/api/communities/${communityId}/links`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(change),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Could not send the change');
    },
    onSuccess: () => {
      setRows(null);
      queryClient.invalidateQueries({ queryKey: ['community', communityId] });
      toast({ title: 'Sent to the group to decide' });
    },
    onError: (err: Error) => setError(err.message),
  });

  if (communityId === 'global' || !links || (!isMember && links.links.length === 0)) return null;
  const current = links.links;
  const decidedBy = byConsent ? 'group consent' : 'a group vote';

  const open = () => {
    setError('');
    setRows(current.length
      ? current.map((l) => ({ url: l.url, label: l.label ?? '' }))
      : [{ url: '', label: '' }]);
  };
  const edit = (i: number, patch: Partial<Row>) =>
    setRows((r) => r && r.map((row, j) => (j === i ? { ...row, ...patch } : row)));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const next: CommunityLink[] = (rows ?? [])
      .filter((r) => r.url.trim())
      .map((r) => ({ url: normalizeLinkUrl(r.url), ...(r.label.trim() ? { label: r.label.trim() } : {}) }));
    const change = diffLinks(current, next);
    if (next.some((l) => !isLinkUrl(l.url))) return setError('Each link needs a web address starting with https://');
    if (new Set(next.map((l) => l.url)).size !== next.length) return setError('The same address is listed twice');
    if (!change) return setError('Nothing has changed yet');
    if ((change.set?.length ?? 0) + (change.remove?.length ?? 0) > MAX_LINKS_PER_CHANGE) {
      return setError(`Change at most ${MAX_LINKS_PER_CHANGE} links at a time`);
    }
    setError('');
    propose.mutate(change);
  };

  return (
    <section className="mt-5 space-y-2 py-1" aria-label="Where we talk">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Where we talk</p>
      {current.length === 0 ? (
        <p className="text-sm text-muted-foreground">No links yet.</p>
      ) : (
        <ul className="flex flex-wrap items-center gap-2">
          {current.map((link) => {
            const Icon = ICONS[linkService(link.url) ?? ''] ?? Link2;
            return (
              <li key={link.url} className="max-w-full">
                <Button asChild variant="outline" size="sm" shape="pill" className="max-w-full">
                  <a href={link.url} target="_blank" rel="noopener noreferrer" title={link.url}>
                    <Icon aria-hidden="true" />
                    <span className="truncate">{linkLabel(link)}</span>
                    <ExternalLink className="opacity-50" aria-hidden="true" />
                  </a>
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {links.pending.map((p) => (
        <p key={p.proposalId} className="text-xs text-muted-foreground">
          A change is waiting for the group.{' '}
          <Link href={`/proposals/${p.proposalId}`} className="font-medium text-primary underline">See it</Link>
        </p>
      ))}
      {isMember && !readOnly && (
        <p className="text-xs text-muted-foreground">
          Adding or changing a link is decided by {decidedBy}.{' '}
          <button type="button" className="focus-ring font-medium text-primary underline" onClick={open}>
            Propose a change
          </button>
        </p>
      )}

      <Dialog open={!readOnly && rows !== null} onOpenChange={(o) => { if (!o) setRows(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Change where we talk</DialogTitle>
            <DialogDescription>
              Your change goes to the group and is decided by {decidedBy}. The links stay as they are until it passes.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} noValidate className="space-y-4">
            {(rows ?? []).map((row, i) => (
              <fieldset key={i} className="flex items-start gap-2">
                <legend className="sr-only">Link {i + 1}</legend>
                <div className="min-w-0 flex-1 space-y-2">
                  <Input
                    aria-label={`Link ${i + 1} address`} type="url" inputMode="url" maxLength={MAX_LINK_URL}
                    placeholder="https://your-group.slack.com" value={row.url}
                    onChange={(e) => edit(i, { url: e.target.value })}
                  />
                  <Input
                    aria-label={`Link ${i + 1} name`} maxLength={MAX_LINK_LABEL}
                    placeholder="Name (optional)" value={row.label}
                    onChange={(e) => edit(i, { label: e.target.value })}
                  />
                </div>
                <Button
                  type="button" variant="ghost" size="icon" aria-label={`Remove link ${i + 1}`}
                  onClick={() => setRows((r) => r && r.filter((_, j) => j !== i))}
                >
                  <X aria-hidden="true" />
                </Button>
              </fieldset>
            ))}
            <Button
              type="button" variant="outline" size="sm" shape="pill"
              onClick={() => setRows((r) => [...(r ?? []), { url: '', label: '' }])}
            >
              <Plus aria-hidden="true" /> Add another link
            </Button>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={() => setRows(null)}>Cancel</Button>
              <Button type="submit" disabled={propose.isPending}>
                {propose.isPending ? 'Sending…' : 'Send to the group'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
