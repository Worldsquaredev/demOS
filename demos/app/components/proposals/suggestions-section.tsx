'use client';

// 5c/B+C: the suggestion workflow on a governed proposal — members
// suggest replacement text, the author accepts or declines, declined
// suggestions may be put forward as ranked-choice alternatives before
// the cutoff. Also renders the superseded-round notice and the round
// list (5c/A + G).
import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { GitBranch, Info, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Callout } from '@/components/ds/callout';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from '@/components/ui/use-toast';

interface Suggestion {
  id: string;
  title: string | null;
  body: string;
  note: string | null;
  authorId: string;
  createdAt: number;
  response: { accepted: boolean; reason: string | null; createdAt: number } | null;
  declined: boolean;
  alternative: { id: string; counted: boolean } | null;
}

interface SuggestData {
  suggestions: Suggestion[];
  cutoff: number | null;
  textChangeable: boolean | 'unknown';
  supersededRounds: number;
  rounds?: { id: string; stage: string; round?: number; superseded: boolean; closed: boolean }[];
}

const STAGE_LABELS: Record<string, string> = {
  consent: 'Consent round',
  'objection-vote': 'Objection vote',
  vote: 'Decision vote',
  choice: 'Ranked choice',
  'challenge-vote': 'Challenge vote',
};

export function SuggestionsSection({
  proposalId, proposalAuthorId, currentBody, currentTitle, userId, isMember,
  governed,
}: {
  proposalId: string;
  proposalAuthorId?: string;
  currentBody?: string;
  currentTitle?: string;
  userId?: string;
  isMember: boolean;
  governed: boolean;
}) {
  const queryClient = useQueryClient();
  const [editorOpen, setEditorOpen] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [draftNote, setDraftNote] = useState('');

  const { data } = useQuery<SuggestData>({
    queryKey: ['proposal-suggestions', proposalId],
    queryFn: async () => {
      const res = await fetch(`/api/proposals/${proposalId}/suggest`);
      if (!res.ok) return { suggestions: [], cutoff: null, textChangeable: false, supersededRounds: 0 };
      return res.json();
    },
    enabled: governed,
    refetchInterval: 30_000,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['proposal-suggestions', proposalId] });
  const onError = (err: Error) => toast({ title: 'Error', description: err.message, variant: 'destructive' });

  const suggestMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/proposals/${proposalId}/suggest`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: draftTitle || undefined, body: draftBody, note: draftNote || undefined }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Could not record the suggestion');
      return res.json();
    },
    onSuccess: () => {
      toast({ title: 'Suggestion recorded', description: 'The author can accept or decline it.' });
      setEditorOpen(false); setDraftTitle(''); setDraftBody(''); setDraftNote('');
      invalidate();
    },
    onError,
  });

  const respondMutation = useMutation({
    mutationFn: async ({ sugId, accepted }: { sugId: string; accepted: boolean }) => {
      const res = await fetch(`/api/proposals/${proposalId}/suggest/${sugId}/respond`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accepted }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Could not record the answer');
      return res.json();
    },
    onSuccess: (_d, v) => {
      toast({ title: v.accepted ? 'Accepted' : 'Declined',
        description: v.accepted ? 'The proposal text was revised and responses start again.' : undefined });
      invalidate();
      queryClient.invalidateQueries({ queryKey: ['proposal', proposalId] });
    },
    onError,
  });

  const altMutation = useMutation({
    mutationFn: async (sugId: string) => {
      const res = await fetch(`/api/proposals/${proposalId}/suggest/${sugId}/alternative`, { method: 'POST' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Could not record the alternative');
      return res.json();
    },
    onSuccess: () => { toast({ title: 'On the ballot', description: 'It joins the ranked choice when the cutoff passes.' }); invalidate(); },
    onError,
  });

  if (!governed) return null;
  const isAuthor = userId === proposalAuthorId;
  const suggestions = data?.suggestions ?? [];
  const cutoff = data?.cutoff;
  const rounds = data?.rounds ?? [];

  return (
    <div className="space-y-4">
      {(data?.supersededRounds ?? 0) > 0 && (
        <Callout tone="info" icon={Info}>
          The text changed, so responses started again.
        </Callout>
      )}

      {rounds.length > 1 && (
        <Card className="p-4 sm:p-5">
          <h2 className="font-display text-base font-bold">Rounds</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {rounds.map((r) => (
              <li key={r.id} className="flex items-center gap-2">
                <Link href={`/polls/${r.id}`} className="text-link underline">
                  {STAGE_LABELS[r.stage] ?? r.stage}{r.round ? ` ${r.round}` : ''}
                </Link>
                <span className="text-muted-foreground">
                  {r.superseded ? 'superseded' : r.closed ? 'closed' : 'open'}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="space-y-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold">Suggested changes</h2>
          {isMember && !isAuthor && data?.textChangeable === true && (
            <Button size="sm" variant="outline" onClick={() => {
              setDraftTitle(currentTitle ?? ''); setDraftBody(currentBody ?? '');
              setEditorOpen(true);
            }}>
              <Pencil aria-hidden="true" /> Suggest a change
            </Button>
          )}
        </div>
        {cutoff ? (
          <p className="text-xs text-muted-foreground">
            Suggestions and alternatives close {new Date(cutoff).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.
          </p>
        ) : null}
        {suggestions.length === 0 && (
          <p className="text-sm text-muted-foreground">No suggested changes yet.</p>
        )}
        <ul className="space-y-3">
          {suggestions.map((s) => (
            <li key={s.id} className="rounded-xl border p-3">
              {s.title && <p className="text-sm font-semibold">{s.title}</p>}
              <p className="mt-1 whitespace-pre-wrap text-sm text-foreground/90">{s.body}</p>
              {s.note && <p className="mt-1 text-xs italic text-muted-foreground">{s.note}</p>}
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {s.response ? (
                  <span>{s.response.accepted ? 'Accepted and applied' : 'Declined'}{s.response.reason ? ` — ${s.response.reason}` : ''}</span>
                ) : s.declined ? (
                  <span>Declined (no answer within 48 hours)</span>
                ) : (
                  <span>Awaiting the author's answer — counts as declined after 48 hours</span>
                )}
                {isAuthor && !s.response && !s.declined && (
                  <span className="flex gap-2">
                    <Button size="sm" variant="outline" disabled={respondMutation.isPending}
                      onClick={() => respondMutation.mutate({ sugId: s.id, accepted: true })}>Accept</Button>
                    <Button size="sm" variant="outline" disabled={respondMutation.isPending}
                      onClick={() => respondMutation.mutate({ sugId: s.id, accepted: false })}>Decline</Button>
                  </span>
                )}
                {isMember && !isAuthor && s.declined && !s.alternative && (
                  <Button size="sm" variant="outline" disabled={altMutation.isPending}
                    onClick={() => altMutation.mutate(s.id)}>
                    <GitBranch aria-hidden="true" /> Put forward as an alternative
                  </Button>
                )}
                {s.alternative && (
                  <span>{s.alternative.counted ? 'On the ranked-choice ballot' : 'Recorded as an alternative (not on the ballot: the 3 earliest count)'}</span>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Suggest a change</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <Input placeholder="Title (optional)" value={draftTitle} onChange={(e) => setDraftTitle(e.target.value)} />
            <Textarea rows={10} value={draftBody} onChange={(e) => setDraftBody(e.target.value)}
              placeholder="The full replacement text" />
            <Input placeholder="A note for the author (optional)" value={draftNote} onChange={(e) => setDraftNote(e.target.value)} />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setEditorOpen(false)}>Cancel</Button>
              <Button disabled={!draftBody.trim() || suggestMutation.isPending}
                onClick={() => suggestMutation.mutate()}>
                {suggestMutation.isPending ? 'Recording…' : 'Record suggestion'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
