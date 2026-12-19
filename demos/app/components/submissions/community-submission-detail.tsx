'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Check, Download, Landmark, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/use-toast';
import { PageHeader } from '@/components/ds/page-header';
import { Callout } from '@/components/ds/callout';
import { labelDecisionExplanation } from '@/lib/decisions';

const STATUS_BADGE: Record<string, { variant: 'neutral' | 'info' | 'success' | 'warning' | 'secondary'; label: string }> = {
  proposed: { variant: 'neutral', label: 'Proposed' },
  voting: { variant: 'info', label: 'Voting' },
  approved: { variant: 'success', label: 'Approved' },
  rejected: { variant: 'warning', label: 'Rejected' },
  submitted: { variant: 'secondary', label: 'Submitted' },
};

export function CommunitySubmissionDetail({ id }: { id: string }) {
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const userId = session?.user?.id ?? session?.user?.email;
  const [note, setNote] = useState('');

  const { data: submission, isLoading, isError } = useQuery<any>({
    queryKey: ['community-submission', id],
    queryFn: async () => {
      const res = await fetch(`/api/submissions/${id}`);
      if (!res.ok) throw new Error('unavailable');
      return res.json();
    },
    retry: false,
    refetchInterval: (q) => (q.state.data?.status === 'voting' ? 30000 : false),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['community-submission', id] });

  const voteMutation = useMutation({
    mutationFn: async (approve: boolean) => {
      const res = await fetch(`/api/submissions/${id}/vote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approve }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not record your vote');
    },
    onSuccess: () => {
      toast({ title: 'Vote recorded', description: 'You can change it until the vote closes.' });
      refresh();
    },
    onError: (err: Error) => toast({ title: 'Could not vote', description: err.message, variant: 'destructive' }),
  });

  const submitMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/submissions/${id}/mark-submitted`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: note.trim() || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not mark as submitted');
    },
    onSuccess: () => {
      toast({ title: 'Marked as submitted', description: 'The delivery note is recorded on the submission.' });
      refresh();
    },
    onError: (err: Error) => toast({ title: 'Could not mark submitted', description: err.message, variant: 'destructive' }),
  });

  if (isLoading) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-6">
        <Skeleton className="h-10 w-3/4 rounded-xl" />
        <Skeleton className="h-72 w-full rounded-2xl" />
      </div>
    );
  }

  if (isError || !submission) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <EmptyState
          icon={AlertCircle}
          title="Submission unavailable"
          description="This submission doesn't exist, or you're not a member of its community."
          action={<Button asChild variant="outline"><Link href="/communities">Back to communities</Link></Button>}
        />
      </div>
    );
  }

  const badge = STATUS_BADGE[submission.status] ?? STATUS_BADGE.proposed;
  const votes = submission.votes ?? [];
  const approvals = votes.filter((v: any) => v.approve).length;
  const myVote = votes.find((v: any) => v.userId === userId);
  const canVote = !submission.legacyReadOnly && submission.status === 'voting' && !!userId && (submission.electorate ?? []).includes(userId);
  const institution = submission.institution;
  const results = submission.content?.results;
  const isManual = institution?.deliveryType === 'manual';

  return (
    <div className="mx-auto max-w-3xl space-y-5 px-4 py-5 sm:px-6 lg:py-8">
      <PageHeader
        back={{ href: `/communities/${submission.communityId}?tab=submissions`, label: 'Community submissions' }}
        eyebrow={submission.automatic ? 'Automatic submission' : 'Community submission'}
        title={submission.title}
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <Badge variant={badge.variant}>{badge.label}</Badge>
          <span>To {submission.institutionName ?? institution?.name ?? 'a recorded institution'}</span>
          {submission.voteEndsAt && submission.status === 'voting' && (
            <span>Vote closes {new Date(submission.voteEndsAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span>
          )}
        </div>
      </PageHeader>

      {submission.legacyReadOnly && <Callout tone="warning" title="Historical submission">This uses the older embedded-vote format. It is retained read-only; those votes are not converted into other members’ signed approvals. Start a new submission to use the current cross-device workflow.</Callout>}
      {submission.status === 'voting' && (
        <Card className="space-y-4 p-4 sm:p-5">
          <div className="text-sm text-muted-foreground">
            <p>
              {approvals} approve · {votes.length - approvals} reject · {votes.length} of {submission.electorate?.length ?? 0} electorate voted
            </p>
            <p className="mt-1">
              Approving members count as endorsements; the adopted seconds requirement is checked when
              the vote is tallied after it closes.
            </p>
          </div>
          {canVote ? (
            <div className="flex flex-wrap items-center gap-2 border-t pt-4">
              <Button
                variant={myVote?.approve === true ? 'default' : 'outline'}
                size="sm" shape="pill"
                disabled={voteMutation.isPending}
                onClick={() => voteMutation.mutate(true)}
                aria-pressed={myVote?.approve === true}
              >
                <Check aria-hidden="true" /> {myVote?.approve === true ? 'You approve' : 'Approve'}
              </Button>
              <Button
                variant={myVote?.approve === false ? 'default' : 'outline'}
                size="sm" shape="pill"
                disabled={voteMutation.isPending}
                onClick={() => voteMutation.mutate(false)}
                aria-pressed={myVote?.approve === false}
              >
                <X aria-hidden="true" /> {myVote?.approve === false ? 'You reject' : 'Reject'}
              </Button>
              <span className="text-sm text-muted-foreground">You can change your vote until it closes.</span>
            </div>
          ) : (
            !userId && (
              <p className="text-sm text-muted-foreground">
                <Link href="/login" className="font-semibold text-link underline">Sign in</Link> to vote.
              </p>
            )
          )}
        </Card>
      )}

      {submission.status === 'rejected' && (
        <Callout tone="warning" icon={AlertCircle} title="Not approved">
          The community did not approve sending this decision{submission.decidedAt ? ` (decided ${new Date(submission.decidedAt).toLocaleDateString()})` : ''}.
        </Callout>
      )}

      {(submission.status === 'approved' || submission.status === 'submitted') && (
        <Card className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              {submission.status === 'submitted'
                ? `Marked submitted${submission.submittedAt ? ` on ${new Date(submission.submittedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : ''}${submission.submittedById ? ` by ${submission.submittedById}` : ''}.`
                : isManual
                ? 'Approved. A member delivers this package manually; the package creator records the delivery attestation.'
                : 'Approved. Automatic delivery for this destination type is not yet available.'}
            </p>
            <Button asChild variant="outline" size="sm">
              <a href={`/api/submissions/${id}/package`} download>
                <Download aria-hidden="true" /> Download package
              </a>
            </Button>
          </div>
          {submission.status === 'submitted' && submission.deliveryNote && (
            <p className="rounded-xl bg-surface-2 p-3 text-sm text-muted-foreground">
              Delivery note: {submission.deliveryNote}
            </p>
          )}
          {!submission.legacyReadOnly && submission.status === 'approved' && isManual && submission.mine && userId && (
            <form
              className="space-y-2 border-t pt-4"
              onSubmit={(e) => { e.preventDefault(); submitMutation.mutate(); }}
            >
              <Label htmlFor="delivery-note">Delivery note (optional)</Label>
              <Textarea
                id="delivery-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={4000}
                placeholder="How it was delivered, e.g. handed to the clerk on…"
              />
              <Button type="submit" size="sm" disabled={submitMutation.isPending}>
                {submitMutation.isPending ? 'Recording…' : 'Mark as submitted'}
              </Button>
              <p className="text-xs text-muted-foreground">
                Only do this after it was actually delivered — the note becomes part of the record.
              </p>
            </form>
          )}
        </Card>
      )}

      <Card className="space-y-4 p-4 sm:p-5" aria-label="Results package">
        <div>
          <h2 className="font-display text-lg font-bold">Results package</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            A snapshot of the text and results this node held when proposed. Sync before packaging; this does not prove that every network ballot has reached this node.
          </p>
        </div>
        {results && (
          <div className="rounded-xl bg-surface-2 p-4 text-sm">
            <p className="font-semibold">{labelDecisionExplanation(results.outcome, results.options ?? [])}</p>
            <p className="mt-1 text-muted-foreground">
              {results.ballotsCast} ballot{results.ballotsCast === 1 ? '' : 's'} cast
              {results.eligibleCount != null && ` of ${results.eligibleCount} eligible`}
              {results.turnoutPercent != null && ` (${Math.round(results.turnoutPercent)}% turnout)`}
              {results.outcomeDate && ` · ${new Date(results.outcomeDate).toLocaleDateString()}`}
            </p>
            <ul className="mt-2 space-y-0.5">
              {(results.options ?? []).map((o: any) => (
                <li key={o.id}>{o.text}: {o.count}</li>
              ))}
            </ul>
          </div>
        )}
        <p className="whitespace-pre-wrap leading-relaxed text-foreground/90">{submission.content?.fullText ?? ''}</p>
      </Card>
    </div>
  );
}
