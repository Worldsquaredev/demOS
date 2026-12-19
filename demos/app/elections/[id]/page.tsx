'use client';

import { use, useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckSquare, RefreshCw, ShieldAlert } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/use-toast';
import { PageHeader } from '@/components/ds/page-header';
import { SectionHeader } from '@/components/ds/section-header';
import { Callout } from '@/components/ds/callout';
import { BallotOption, ResultBar } from '@/components/ds/ballot';
import { Discussion } from '@/components/discussion';
import { Receipts } from '@/components/polls/receipts';
import { useCommunity } from '@/components/community/use-community';
import { labelDecisionExplanation } from '@/lib/decisions';

interface Candidate {
  id: string;
  name: string;
  bio?: string;
  imageUrl?: string | null;
  approved?: boolean;
  isMine?: boolean;
}
interface Election {
  id: string;
  title: string;
  description?: string;
  electionType?: string;
  status?: string;
  communityId?: string | null;
  candidates: Candidate[];
  terms?: string[];
  startDate?: string;
  endDate?: string;
  canManage?: boolean;
  canNominate?: boolean;
  viewerEligible?: boolean;
  eligibleVoterCount?: number | null;
  _count?: { votes?: number };
}

const METHOD_LABEL: Record<string, string> = {
  FIRST_PAST_THE_POST: 'First past the post',
  MAJORITY: 'Majority',
  RANKED_CHOICE: 'Ranked choice',
};

const STATUS_LABEL: Record<string, string> = {
  DRAFT: 'Draft',
  PENDING_APPROVAL: 'Pending approval',
  SCHEDULED: 'Scheduled',
  IN_PROGRESS: 'Voting open',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  REJECTED: 'Rejected',
};

const fmtDate = (iso?: string) =>
  iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';

export default function ElectionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);
  const [rankOrder, setRankOrder] = useState<string[]>([]);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const [nomBio, setNomBio] = useState('');
  const [nomError, setNomError] = useState<string | null>(null);
  const [manageError, setManageError] = useState<string | null>(null);

  const { data: election, isLoading, error } = useQuery<Election>({
    queryKey: ['election', id],
    queryFn: async () => {
      const res = await fetch(`/api/elections/${id}`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Election not found');
      return res.json();
    },
  });
  const { data: community } = useCommunity(election?.communityId);

  const { data: myVoteRaw } = useQuery<any>({
    queryKey: ['election-vote', id],
    queryFn: async () => {
      const res = await fetch(`/api/elections/${id}/votes`);
      if (!res.ok) return null;
      return res.json();
    },
    enabled: !!session?.user,
    refetchInterval: 5000,
  });
  // Anonymous elections return a state object; attributed ones a vote record.
  const anonMyVote = myVoteRaw?.anonymous ? myVoteRaw : null;
  const myVote = myVoteRaw?.anonymous ? null : myVoteRaw;

  // The API only answers once the election has closed, so `results`
  // existing at all means counting is allowed.
  const { data: results } = useQuery<any>({
    queryKey: ['election-results', id],
    queryFn: async () => {
      const res = await fetch(`/api/elections/${id}/results`);
      if (!res.ok) return null;
      return res.json();
    },
    refetchInterval: 15000,
  });

  const isRanked = election?.electionType === 'RANKED_CHOICE';
  const hasVoted = anonMyVote
    ? anonMyVote.state === 'submitted' || anonMyVote.state === 'revealed' ||
      anonMyVote.state === 'relaying' || anonMyVote.state === 'waiting-for-relays'
    : !!myVote;

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['election', id] });
    queryClient.invalidateQueries({ queryKey: ['election-vote', id] });
    queryClient.invalidateQueries({ queryKey: ['election-results', id] });
  };

  const voteMutation = useMutation({
    mutationFn: async () => {
      const body = isRanked
        ? { rankedChoices: rankOrder.map((candidateId, i) => ({ candidateId, rank: i + 1 })) }
        : { candidateIds: selected ? [selected] : [] };
      const res = await fetch(`/api/elections/${id}/votes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to cast vote');
      return data;
    },
    onSuccess: (data) => {
      if (data?.receipt) setReceipt(data.receipt);
      setChanging(false);
      refresh();
      toast(data?.anonymous
        ? { title: 'Vote saved', description: 'demOS will send your anonymous ballot automatically.' }
        : { title: 'Vote cast', description: 'Your ballot was recorded.' });
    },
    onError: (err: Error) => toast({ title: 'Error', description: err.message, variant: 'destructive' }),
  });

  // Withdraw (allowed inside the voting window), then reopen the ballot.
  const withdrawMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/elections/${id}/votes`, { method: 'DELETE' });
      if (!res.ok && res.status !== 204) throw new Error((await res.json().catch(() => ({}))).error || "Couldn't change your vote");
    },
    onSuccess: () => {
      const ranked = [...(myVote?.rankedChoices ?? [])].sort((a: any, b: any) => a.rank - b.rank).map((r: any) => r.candidateId);
      setRankOrder(isRanked ? ranked : []);
      setSelected(isRanked ? null : myVote?.candidateIds?.[0] ?? ranked[0] ?? null);
      setReceipt(null);
      setChanging(true);
      refresh();
    },
    onError: (err: Error) => toast({ title: "Couldn't change your vote", description: err.message, variant: 'destructive' }),
  });

  const nominateMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/elections/${id}/candidates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bio: nomBio.trim() || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to submit your nomination');
      return data;
    },
    onSuccess: () => {
      setNomBio('');
      setNomError(null);
      refresh();
      toast({ title: 'Nomination submitted', description: 'The election creator reviews it before the ballot is set.' });
    },
    onError: (err: Error) => setNomError(err.message),
  });

  const approveMutation = useMutation({
    mutationFn: async (candidateId: string) => {
      const res = await fetch(`/api/elections/${id}/candidates/${candidateId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approved: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to approve candidate');
    },
    onSuccess: () => { setManageError(null); refresh(); },
    onError: (err: Error) => setManageError(err.message),
  });

  const declineMutation = useMutation({
    mutationFn: async (candidateId: string) => {
      const res = await fetch(`/api/elections/${id}/candidates/${candidateId}`, { method: 'DELETE' });
      if (!res.ok && res.status !== 204) {
        throw new Error((await res.json().catch(() => ({}))).error || 'Failed to decline candidate');
      }
    },
    onSuccess: () => { setManageError(null); refresh(); },
    onError: (err: Error) => setManageError(err.message),
  });

  const scheduleMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/elections/${id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'SCHEDULED' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || data.message || 'Failed to schedule the election');
    },
    onSuccess: () => { setManageError(null); refresh(); },
    onError: (err: Error) => setManageError(err.message),
  });

  const toggleRank = (candidateId: string) =>
    setRankOrder((prev) => (prev.includes(candidateId) ? prev.filter((c) => c !== candidateId) : [...prev, candidateId]));

  if (isLoading) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-6">
        <Skeleton className="h-10 w-3/4 rounded-xl" />
        <Skeleton className="h-72 w-full rounded-2xl" />
      </div>
    );
  }
  if (error || !election) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <EmptyState icon={AlertCircle} title={error instanceof Error ? error.message : 'Election not found'} description="It may have been removed, or the link is wrong." action={<Button asChild variant="outline"><Link href="/elections">Back to elections</Link></Button>} />
      </div>
    );
  }

  const status = election.status ?? 'DRAFT';
  const allCandidates = election.candidates ?? [];
  const candidates = allCandidates.filter((c) => c.approved !== false);
  const pending = allCandidates.filter((c) => c.approved === false);
  const approvedCount = allCandidates.filter((c) => c.approved).length;
  const myPending = allCandidates.find((c) => c.isMine && c.approved === false);
  const nameOf = (cid: string) => allCandidates.find((c) => c.id === cid)?.name || cid;
  // Explanations carry raw candidate ids; project them onto names like
  // the phone does (shared labelDecisionExplanation).
  const nameOptions = allCandidates.map((c) => ({ id: c.id, text: c.name || c.id }));

  const now = Date.now();
  const inWindow =
    (!election.startDate || new Date(election.startDate).getTime() <= now) &&
    (!election.endDate || new Date(election.endDate).getTime() > now);
  const votingOpen = status === 'IN_PROGRESS' && inWindow;
  const ballotOpen = votingOpen && !!election.viewerEligible && approvedCount >= 2;
  const showBallot = !hasVoted || changing;
  const back = election.communityId
    ? { href: `/communities/${election.communityId}?tab=elections`, label: community?.name ?? 'Community' }
    : { href: '/elections', label: 'Elections' };
  const isGlobal = election.communityId === 'global';
  // ADR 019: Sybil notice on public-community results; global is public
  // by definition, and an absent visibility means public.
  const isPublicCommunity =
    !!election.communityId && (isGlobal || (community ? (community.visibility ?? 'public') !== 'private' : false));
  const total = results?.totalVotes ?? 0;

  const stateMessage = (() => {
    if (status === 'DRAFT') return 'This election is still being drafted — nominations aren’t on the ballot yet.';
    if (status === 'CANCELLED') return 'This election was cancelled.';
    if (status === 'COMPLETED') return 'Voting has closed.';
    if (status === 'SCHEDULED' || !inWindow) return `Voting opens ${fmtDate(election.startDate)}.`;
    if (approvedCount < 2) return 'This election doesn’t have enough approved candidates to run.';
    if (!session?.user) return null;
    if (!election.viewerEligible) return 'You weren’t in the electorate when this election was scheduled.';
    return null;
  })();

  return (
    <div className="mx-auto max-w-3xl space-y-5 px-4 py-5 sm:px-6 lg:py-8">
      <PageHeader back={back} eyebrow="Community election" title={election.title} description={election.description} />

      <Callout tone="warning" icon={ShieldAlert} title="Available for community decisions · Unverified">
        Candidate identity and results are not independently verified. Do not use for binding public-office
        elections.
      </Callout>

      <Card className="space-y-3 p-4 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="neutral">{STATUS_LABEL[status] ?? status}</Badge>
          <span className="text-sm text-muted-foreground">
            {METHOD_LABEL[election.electionType ?? ''] ?? election.electionType?.replaceAll('_', ' ').toLowerCase() ?? 'Plurality'}
          </span>
        </div>
        <dl className="grid gap-1.5 text-sm sm:grid-cols-2">
          <div className="flex gap-2"><dt className="text-muted-foreground">Opens</dt><dd className="font-medium">{fmtDate(election.startDate)}</dd></div>
          <div className="flex gap-2"><dt className="text-muted-foreground">Closes</dt><dd className="font-medium">{fmtDate(election.endDate)}</dd></div>
          {election.eligibleVoterCount != null && (
            <div className="flex gap-2"><dt className="text-muted-foreground">Eligible voters</dt><dd className="font-medium">{election.eligibleVoterCount}</dd></div>
          )}
          {(results?.totalVotes ?? election._count?.votes) != null && (
            <div className="flex gap-2"><dt className="text-muted-foreground">Ballots cast</dt><dd className="font-medium">{results?.totalVotes ?? election._count!.votes}</dd></div>
          )}
        </dl>
        {(election.terms ?? []).length > 0 && (
          <div className="space-y-1.5 border-t pt-3">
            <p className="text-sm font-semibold">Terms</p>
            <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              {(election.terms ?? []).map((t) => <li key={t}>{t}</li>)}
            </ul>
          </div>
        )}
      </Card>

      {status === 'DRAFT' && (election.canManage || election.canNominate || myPending) && (
        <Card className="space-y-5 p-4 sm:p-6">
          {election.canManage && (
            <div className="space-y-3">
              <SectionHeader title="Candidate review" description="Approve at least two candidates, then schedule the election." />
              {pending.length === 0 ? (
                <p className="text-sm text-muted-foreground">No nominations waiting for review.</p>
              ) : (
                <ul className="space-y-2">
                  {pending.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center gap-3 rounded-2xl border p-3">
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold">{c.name}</p>
                        {c.bio && <p className="text-sm text-muted-foreground">{c.bio}</p>}
                      </div>
                      <div className="flex gap-2">
                        <Button
                          size="sm" variant="outline" shape="pill"
                          disabled={approveMutation.isPending || declineMutation.isPending}
                          onClick={() => approveMutation.mutate(c.id)}
                        >
                          Approve
                        </Button>
                        <Button
                          size="sm" variant="outline" shape="pill"
                          disabled={approveMutation.isPending || declineMutation.isPending}
                          onClick={() => { if (window.confirm(`Decline ${c.name}’s nomination?`)) declineMutation.mutate(c.id); }}
                        >
                          Decline
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <div className="space-y-2 border-t pt-3">
                <Button
                  onClick={() => scheduleMutation.mutate()}
                  disabled={approvedCount < 2 || scheduleMutation.isPending}
                >
                  {scheduleMutation.isPending ? 'Scheduling…' : 'Schedule election'}
                </Button>
                <p className="text-sm text-muted-foreground">
                  {approvedCount} approved candidate{approvedCount === 1 ? '' : 's'} — at least 2 are required.
                  Scheduling snapshots the candidate list and the current community members as the electorate.
                </p>
              </div>
            </div>
          )}

          {election.canNominate && (
            <form
              className="space-y-3"
              onSubmit={(e) => { e.preventDefault(); setNomError(null); nominateMutation.mutate(); }}
            >
              <SectionHeader title="Nominate yourself" description="The election creator reviews every nomination before the ballot is set." />
              <p className="text-sm text-muted-foreground">
                Voters see the name on your account. Set it in Settings before nominating.
              </p>
              <label className="block text-sm font-medium">
                Bio <span className="font-normal text-muted-foreground">(optional)</span>
                <Textarea
                  value={nomBio}
                  onChange={(e) => setNomBio(e.target.value)}
                  maxLength={2000}
                  className="mt-1 min-h-[90px]"
                  placeholder="A short statement for voters"
                />
              </label>
              {nomError && <p role="alert" className="text-sm text-destructive">{nomError}</p>}
              <Button type="submit" variant="outline" disabled={nominateMutation.isPending}>
                {nominateMutation.isPending ? 'Submitting…' : 'Submit nomination'}
              </Button>
            </form>
          )}

          {myPending && (
            <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted-foreground">
              Your nomination as <span className="font-semibold text-foreground">{myPending.name}</span> is waiting for the creator’s review.
            </p>
          )}

          {manageError && <p role="alert" className="text-sm text-destructive">{manageError}</p>}
        </Card>
      )}

      <Card className="space-y-5 p-4 sm:p-6">
        {hasVoted && !changing ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">Your ballot is recorded. Thank you.</p>
            {votingOpen && (
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="outline" size="sm" shape="pill" onClick={() => withdrawMutation.mutate()} disabled={withdrawMutation.isPending}>
                  <RefreshCw aria-hidden="true" /> {withdrawMutation.isPending ? 'Opening your ballot…' : 'Change my vote'}
                </Button>
                <span className="text-sm text-muted-foreground">
                  {anonMyVote
                    ? 'Change your vote from this device — your anonymous ballot key lives only here.'
                    : 'You can change it until voting closes.'}
                </span>
              </div>
            )}
            {(receipt || anonMyVote?.receipt) && (
              <Receipts receipts={[receipt ?? anonMyVote!.receipt!]} noun="ballot" anonymous={!!anonMyVote} />
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {stateMessage && <p className="text-sm text-muted-foreground">{stateMessage}</p>}
            <p className="text-sm text-muted-foreground">
              {isRanked ? 'Tap candidates in order of preference.' : 'Choose one candidate, then cast your vote.'}
            </p>
            {anonMyVote?.state === 'awaiting-token' && (
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted-foreground">
                Getting your anonymous voting token — {anonMyVote.tokens.received} of{' '}
                {anonMyVote.tokens.needed} panel signatures. You can close this page; demOS sends your
                ballot automatically once the token arrives, while it is running.
              </p>
            )}
            {anonMyVote?.state === 'queued' && (
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted-foreground">
                Your ballot is ready. demOS sends it at a random time before voting closes, so the
                timing doesn&apos;t point to you.
              </p>
            )}
            {anonMyVote?.state === 'relaying' && (
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted-foreground">
                {anonMyVote.relayingSince && Date.now() - anonMyVote.relayingSince > 30 * 60_000
                  ? <>Still trying to deliver your ballot (since {fmtDate(new Date(anonMyVote.relayingSince).toISOString())}).
                      It counts only if it arrives before voting closes{election.endDate ? ` at ${fmtDate(election.endDate)}` : ''}.</>
                  : <>Your ballot is travelling through two relay devices before it is stored, so no
                    directly connected peer — or the node that publishes it — can tell it came from
                    yours. This can take a little while.</>}
              </p>
            )}
            {anonMyVote?.state === 'key-lost' && (
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted-foreground">
                This device can no longer vote in this election. Its anonymous voting key was
                lost, so no ballot can be sent from it.
              </p>
            )}
            {anonMyVote?.state === 'not-counted' && (
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted-foreground">
                Your ballot was not counted. It did not arrive before voting closed.
              </p>
            )}
            {anonMyVote?.state === 'waiting-for-relays' && (
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted-foreground">
                Waiting for relay devices: demOS never sends an anonymous ballot directly, so it
                stays on this device until two other nodes are reachable to relay it. Keep demOS
                running — if relays stay unavailable until the election closes, your ballot is not cast.
              </p>
            )}
            {anonMyVote?.receipt && (
              <Receipts receipts={[anonMyVote.receipt]} noun="ballot" anonymous />
            )}
            {changing && (
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted-foreground">
                Your previous ballot was withdrawn. Choose again; your new ballot gets a new receipt.
              </p>
            )}
            {candidates.length === 0 ? (
              <p className="text-sm text-muted-foreground">No candidates on the ballot yet.</p>
            ) : (
              <div className="space-y-2.5" role="group" aria-label="Candidates">
                {candidates.map((c) => (
                  <BallotOption
                    key={c.id}
                    label={c.name}
                    description={c.bio}
                    mode={isRanked ? 'ranked' : 'single'}
                    selected={isRanked ? rankOrder.includes(c.id) : selected === c.id}
                    rank={isRanked ? rankOrder.indexOf(c.id) + 1 || undefined : undefined}
                    disabled={!ballotOpen || !session?.user || voteMutation.isPending}
                    onSelect={() => (isRanked ? toggleRank(c.id) : setSelected(c.id))}
                  />
                ))}
              </div>
            )}
            {votingOpen && !session?.user ? (
              <p className="text-sm text-muted-foreground">
                <Link href="/login" className="font-semibold text-link underline">Sign in</Link> to vote.
              </p>
            ) : ballotOpen ? (
              <Button disabled={(isRanked ? rankOrder.length === 0 : !selected) || voteMutation.isPending} onClick={() => voteMutation.mutate()}>
                {voteMutation.isPending ? 'Casting…' : isRanked ? 'Cast ranked ballot' : 'Cast vote'}
              </Button>
            ) : null}
          </div>
        )}

        {results?.anon && (
          <div className="space-y-2 border-t pt-4 text-sm" aria-live="polite">
            {results.anon.isPanelMember && (
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-muted-foreground">
                You&apos;re on this vote&apos;s panel. While demOS runs it issues anonymous voting
                tokens for other members automatically.
              </p>
            )}
            {results.anon.smallElectorate && (
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-muted-foreground">
                With fewer than 5 eligible voters, the result can reveal how individuals voted.
              </p>
            )}
            {results.anon.locked > 0 && (
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-muted-foreground">
                Unlocking ballots: {results.anon.unlocked} of {results.anon.ballots}
              </p>
            )}
            {results.anon.disputed && (
              <Callout tone="warning" title="Disputed result">
                More ballots than voting tokens were issued, so this result is disputed.
              </Callout>
            )}
          </div>
        )}

        {results && (
          <div className="space-y-3.5 border-t pt-4" aria-live="polite">
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <CheckSquare className="h-4 w-4" aria-hidden="true" /> {total} ballot{total === 1 ? '' : 's'} counted
            </p>
            {results.winners?.length > 0 && (
              <p className="text-sm font-semibold">
                {results.tied ? 'Tie between' : 'Winner'}: {results.winners.map(nameOf).join(', ')}
              </p>
            )}
            {results.explanation && <p className="text-xs text-muted-foreground">{labelDecisionExplanation(results.explanation, nameOptions)}</p>}
            {(results.results ?? []).map((r: any) => (
              <ResultBar key={r.candidateId ?? r.id} label={nameOf(r.candidateId ?? r.id)} count={r.votes ?? 0} total={total} />
            ))}
            {results.rounds?.length > 0 && (
              <ol className="space-y-0.5 rounded-xl bg-surface-2 p-3 text-xs text-muted-foreground">
                <li className="font-semibold text-foreground">Round by round</li>
                {results.rounds.map((r: any, i: number) => (
                  <li key={i}>
                    Round {r.round ?? i + 1}: {(r.results ?? []).map((x: any) => `${nameOf(x.candidateId)} ${x.votes}`).join(' · ')}
                    {r.eliminatedCandidateId && ` (eliminated: ${nameOf(r.eliminatedCandidateId)})`}
                  </li>
                ))}
              </ol>
            )}
            {isPublicCommunity && (
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-xs text-muted-foreground">
                Public communities are open to join — results can include duplicate or fake accounts.
              </p>
            )}
          </div>
        )}
      </Card>

      <Discussion targetId={id} />
    </div>
  );
}
