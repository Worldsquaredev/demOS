"use client";

import { useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, BarChart3, FileText, Gavel, RefreshCw, ScrollText, ShieldAlert, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { toast } from "@/components/ui/use-toast";
import { PageHeader } from "@/components/ds/page-header";
import { Callout } from "@/components/ds/callout";
import { BallotOption, ResultBar } from "@/components/ds/ballot";
import { Discussion } from "@/components/discussion";
import { ModeratedContent } from "@/components/moderated-content";
import { ReportButton } from "@/components/report-button";
import { Receipts } from "@/components/polls/receipts";
import { SuggestSubmissionDialog } from "@/components/submissions/suggest-submission-dialog";
import { useCommunity } from "@/components/community/use-community";
import { describeRuleChange, voteKind } from "@/lib/ui/proposal-stage";
import { labelDecisionExplanation } from "../../../lib/core/decisions";


interface PollOption { id: string; text: string; label?: string; description?: string; voteCount?: number; proposerId?: string }
interface Poll {
  id: string;
  title: string;
  description?: string;
  type: string;
  pollType?: string;
  status: string;
  communityId?: string | null;
  createdById?: string;
  proposalId?: string | null;
  ruleProposal?: Record<string, unknown> | null;
  startDate?: string | null;
  endDate?: string | null;
  minSelections: number;
  maxSelections: number;
  totalVotes: number;
  options: PollOption[];
  rankedResult?: { winners: string[]; tied: boolean; explanation?: string; rounds?: any[] } | null;
  eligibleVoterCount?: number;
  ruleSnapshot?: { quorumPercent?: number; votingPeriodDays?: number; discussionPeriodDays?: number; ruleChangeThresholdPercent?: number } | null;
  governanceOutcome?: {
    approvalThresholdPercent?: number;
    quorumRequired: number;
    quorumMet: boolean;
    approvalMet: boolean;
    passed: boolean | null;
    supportPercent: number;
    ended: boolean;
    forCount: number;
    againstCount: number;
    ballotsCast: number;
  } | null;
  ruleApplied?: boolean;
  anonymous?: boolean;
  /** 5b/H: the author's "for" argument plus (on objection votes) the
   *  revealed objection notes, shown in two equal columns. */
  argument?: { for?: { text: string; authorId: string }; reply?: { text: string; authorId: string }; againstNotes: string[]; proposalAuthorId?: string };
  /** 5d: role-removal votes carry the holder's resolved name and the
   *  removal payload so the page can offer the reply form. */
  subjectLabel?: string;
  removal?: { roleId?: string; holderId?: string; seat?: number };
  stage?: string;
  /** 5c/F: choice-poll per-option arguments keyed by option id. */
  optionArguments?: Record<string, { text: string; authorId: string }>;
  choice?: { adopted: boolean; winnerLabel: string | null; decidedRound: number | null; ballots: number; pairwiseVsNeither: number | null };
  anon?: {
    phase: 'open' | 'closed' | 'sealing';
    ballots: number;
    issued: number;
    disputed: boolean;
    unlocked: number;
    locked: number;
    t: number;
    poolSize: number;
    shareholders: number;
    isPanelMember: boolean;
    isShareholder: boolean;
    smallElectorate: boolean;
  };
}

/** Own-vote GET body for an anonymous poll. */
interface AnonMyVote {
  anonymous: true;
  state: 'none' | 'awaiting-token' | 'queued' | 'submitted' | 'revealed' | 'waiting-for-relays' | 'relaying' | 'not-counted' | 'key-lost';
  withdrawn?: boolean;
  tokens: { received: number; needed: number };
  /** First send attempt of the ballot still travelling (ms epoch). */
  relayingSince?: number;
  receipt?: string;
  choice?: { selections?: string[]; ranking?: string[] };
}

const KIND_EYEBROW = { rules: "Rule change vote", removal: "Removal vote", proposal: "Proposal vote", poll: "Poll" };

function formatApprovalThreshold(percent: number): string {
  return percent === (2 / 3) * 100 ? "two-thirds" : `${percent}%`;
}

export function PollVoteBody({ id, bare }: { id: string; bare?: boolean }) {
  const router = useRouter();
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);

  const { data: poll, isLoading, error } = useQuery<Poll, Error>({
    queryKey: ["poll", id],
    queryFn: async () => {
      const res = await fetch(`/api/polls/${id}`);
      if (!res.ok) throw new Error(res.status === 404 ? "Poll not found" : "Couldn't load this poll");
      return res.json();
    },
  });
  const { data: community } = useCommunity(poll?.communityId);

  const { data: myVotesRaw } = useQuery<{ optionId: string; rank?: number | null }[] | AnonMyVote>({
    queryKey: ["poll", id, "myVote"],
    queryFn: async () => {
      const res = await fetch(`/api/polls/${id}/vote`);
      if (!res.ok) return [];
      return res.json();
    },
    enabled: !!session?.user,
    refetchInterval: poll?.anonymous ? 5000 : false,
  });
  // Anonymous polls return a state object; attributed polls a vote list.
  const anonMyVote = !Array.isArray(myVotesRaw) && myVotesRaw?.anonymous ? myVotesRaw : null;
  const myVotes = Array.isArray(myVotesRaw) ? myVotesRaw : [];

  const hasVoted = anonMyVote
    ? anonMyVote.state === 'submitted' || anonMyVote.state === 'revealed' ||
      anonMyVote.state === 'relaying' || anonMyVote.state === 'waiting-for-relays'
    : (myVotes?.length ?? 0) > 0;
  const [receipts, setReceipts] = useState<string[]>([]);
  // After a reload the receipt comes back on each of my votes — or on
  // the anonymous own-vote state.
  const voteReceipts = receipts.length
    ? receipts
    : anonMyVote?.receipt
    ? [anonMyVote.receipt]
    : [...new Set((myVotes ?? []).map((v: any) => v.receipt).filter(Boolean))] as string[];
  const isRanked = poll?.type === "RANKED_CHOICE";
  const [rankOrder, setRankOrder] = useState<string[]>([]);
  // 5b/L: consent polls let 'Object' / 'Agree with changes' carry a
  // reason, revealed with the tally without a name.
  const isConsent = poll?.pollType === 'CONSENT';
  const [reasonNote, setReasonNote] = useState('');
  const [pendingConsentId, setPendingConsentId] = useState<string | null>(null);

  const voteMutation = useMutation({
    mutationFn: async (optionIds: string[]) => {
      const res = await fetch(`/api/polls/${id}/vote`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isRanked ? { optionIds, rank: Object.fromEntries(optionIds.map((oid, i) => [oid, i + 1])) }
            : { optionIds, ...(reasonNote.trim() ? { note: reasonNote.trim() } : {}) }
        ),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Couldn't submit your vote");
      }
      return res.json();
    },
    onSuccess: (data) => {
      if (data?.receipts?.length) setReceipts(data.receipts);
      setChanging(false);
      queryClient.invalidateQueries({ queryKey: ["poll", id] });
      queryClient.invalidateQueries({ queryKey: ["poll", id, "myVote"] });
      toast(data?.anonymous
        ? { title: "Vote saved", description: "demOS will send your anonymous ballot automatically." }
        : { title: "Vote counted", description: "Your vote has been recorded." });
    },
    onError: (err: Error) => toast({ title: "Couldn't vote", description: err.message, variant: "destructive" }),
    onSettled: () => setPendingId(null),
  });

  // Change of mind: withdraw the current vote (allowed while voting is open),
  // then the ballot reopens with the previous choice highlighted.
  const withdrawMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/polls/${id}/vote`, { method: "DELETE" });
      if (!res.ok && res.status !== 204) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Couldn't change your vote");
      }
    },
    onSuccess: () => {
      const previous = [...(myVotes ?? [])].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0)).map((v) => v.optionId);
      setSelected(new Set(previous));
      setRankOrder(isRanked ? previous : []);
      setReceipts([]);
      setChanging(true);
      queryClient.invalidateQueries({ queryKey: ["poll", id] });
    },
    onError: (err: Error) => toast({ title: "Couldn't change your vote", description: err.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/polls/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Couldn't delete this poll");
      }
    },
    onSuccess: () => {
      toast({ title: "Poll deleted" });
      router.push(poll?.communityId ? `/communities/${poll.communityId}` : "/polls");
    },
    onError: (err: Error) => toast({ title: "Couldn't delete", description: err.message, variant: "destructive" }),
  });

  const toggle = (optionId: string) => {
    // Ranked-choice: tap options in order of preference — first tap = rank 1.
    if (isRanked) {
      setRankOrder((prev) => (prev.includes(optionId) ? prev.filter((x) => x !== optionId) : [...prev, optionId]));
      return;
    }
    // One-tap vote on single-choice polls (mobile-first UX): tapping an
    // option submits immediately. Members can change it while voting is open.
    if ((poll?.maxSelections ?? 1) <= 1) {
      if (!session?.user || voteMutation.isPending) return;
      const text = poll?.options.find((o) => o.id === optionId)?.text;
      // Consent responses with a reason submit with the note, not on tap.
      if (isConsent && text !== 'Consent') {
        setSelected(new Set([optionId]));
        setPendingConsentId(optionId);
        return;
      }
      setSelected(new Set([optionId]));
      setPendingId(optionId);
      voteMutation.mutate([optionId]);
      return;
    }
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(optionId)) next.delete(optionId);
      else if (next.size < (poll?.maxSelections ?? 1)) next.add(optionId);
      return next;
    });
  };

  if (isLoading) {
    return (
      <div className={bare ? "space-y-4" : "mx-auto max-w-3xl space-y-4 px-4 py-6"}>
        {!bare && <Skeleton className="h-10 w-3/4 rounded-xl" />}
        <Skeleton className="h-72 w-full rounded-2xl" />
      </div>
    );
  }

  if (error || !poll) {
    return (
      <div className={bare ? "" : "mx-auto max-w-3xl px-4 py-8"}>
        <EmptyState icon={AlertCircle} title={error?.message ?? "Poll not found"} description="It may have been deleted, or the link is wrong." action={<Button asChild variant="outline"><Link href="/polls">Back to polls</Link></Button>} />
      </div>
    );
  }

  const now = Date.now();
  const votingOpen =
    poll.status === "PUBLISHED" && (!poll.endDate || new Date(poll.endDate).getTime() > now) && (!poll.startDate || new Date(poll.startDate).getTime() <= now);
  const showResults = (hasVoted || poll.status !== "PUBLISHED" || !!poll.governanceOutcome?.ended) && !changing;
  const isCreator = !!session?.user?.id && !!poll.createdById && poll.createdById === session.user.id;
  const sessionUserId = session?.user?.id ?? session?.user?.email;
  const isCommunityMember = !!sessionUserId && !!community?.memberIds?.includes(sessionUserId);
  const pollEnded = poll.status === "CLOSED" || poll.status === "ARCHIVED" ||
    (!!poll.endDate && new Date(poll.endDate).getTime() <= now);
  const kind = poll.ruleProposal ? "rules" : voteKind(poll.proposalId);
  const approvalThresholdPercent = kind === "rules"
    ? poll.governanceOutcome?.approvalThresholdPercent ?? poll.ruleSnapshot?.ruleChangeThresholdPercent
    : undefined;
  const isGlobal = poll.communityId === "global";
  // ADR 019 Sybil notice applies to public-community results — the
  // virtual global community is public by definition; an absent
  // visibility field means public (the create default).
  const isPublicCommunity =
    !!poll.communityId && (isGlobal || (community ? (community.visibility ?? "public") !== "private" : false));
  const mode = isRanked ? "ranked" : poll.maxSelections > 1 ? "multi" : "single";
  const mine = anonMyVote?.choice
    ? new Set(anonMyVote.choice.selections ?? anonMyVote.choice.ranking ?? [])
    : new Set((myVotes ?? []).map((v) => v.optionId));
  const leading = Math.max(0, ...poll.options.map((o) => o.voteCount ?? 0));
  const back = poll.communityId
    ? { href: `/communities/${poll.communityId}?tab=polls`, label: community?.name ?? "Community" }
    : { href: "/polls", label: "Polls" };

  return (
    <div className={bare ? "space-y-5" : "mx-auto max-w-3xl space-y-5 px-4 py-5 sm:px-6 lg:py-8"}>
      {!bare && <PageHeader back={back} eyebrow={KIND_EYEBROW[kind]} title={poll.title} actions={<ReportButton targetId={id} targetType="poll" />} />}

      {poll.stage === "election" && (
        <Callout tone="warning" icon={ShieldAlert} title="Available for community decisions · Unverified">
          Candidate identity and results are not independently verified. Do not use for binding public-office elections.
        </Callout>
      )}

      {kind === "rules" && (
        <Callout tone="info" icon={ScrollText} title="Proposed rule change">
          <ul className="list-disc pl-5">
            {describeRuleChange(poll.ruleProposal).map((line) => <li key={line}>{line}</li>)}
          </ul>
          <p className="mt-2">If it passes, the change is adopted automatically when voting closes.</p>
        </Callout>
      )}
      {kind === "removal" && (
        <Callout tone="warning" icon={Gavel} title="Removal vote">
          Members decide whether flagged content is removed: when voting closes, it is removed only if more members vote For than Against and turnout meets the community’s quorum.
        </Callout>
      )}
      {kind === "proposal" && poll.proposalId && (
        <Link href={`/proposals/${poll.proposalId}`} className="inline-flex items-center gap-2 text-sm font-semibold text-link underline">
          <FileText className="h-4 w-4" aria-hidden="true" /> Read the proposal being decided
        </Link>
      )}
      {kind !== "rules" && poll.description && (
        <ModeratedContent targetId={id}>
          <p className="text-lg text-muted-foreground">{poll.description}</p>
        </ModeratedContent>
      )}

      {poll.argument && sessionUserId === poll.argument.proposalAuthorId && !poll.argument.for && (
        <form
          className="rounded-2xl border bg-card p-4 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            const text = new FormData(e.currentTarget).get('argumentText');
            fetch(`/api/polls/${poll.id}/argument`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ text }),
            }).then(async (res) => {
              if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Failed');
              toast({ title: 'Argument published' });
              void queryClient.invalidateQueries({ queryKey: ['poll', id] });
            }).catch((err: Error) =>
              toast({ title: 'Error', description: err.message, variant: 'destructive' }));
          }}
        >
          <label htmlFor="argumentText" className="text-sm font-semibold text-foreground">
            Your argument for the proposal
          </label>
          <textarea
            id="argumentText" name="argumentText" rows={3} maxLength={2000} required
            className="w-full rounded-xl border bg-transparent px-3 py-2 text-sm"
            placeholder="Why this proposal should pass — shown beside the objections, without your name next to theirs."
          />
          <Button type="submit" size="sm" shape="pill" variant="outline">Publish argument</Button>
        </form>
      )}
      {poll.argument && (poll.argument.for || poll.argument.againstNotes.length > 0) && (
        <div className="grid gap-3 sm:grid-cols-2" role="group" aria-label="Arguments">
          <div className="rounded-2xl border bg-card p-4">
            <p className="text-sm font-semibold text-foreground">For the proposal</p>
            {poll.argument.for
              ? <p className="mt-1.5 break-words text-sm text-muted-foreground">{poll.argument.for.text}</p>
              : <p className="mt-1.5 text-sm text-muted-foreground">The author has not published an argument.</p>}
          </div>
          <div className="rounded-2xl border bg-card p-4">
            <p className="text-sm font-semibold text-foreground">Against the proposal</p>
            {poll.argument.againstNotes.length > 0 ? (
              <ul className="mt-1.5 space-y-1.5 text-sm text-muted-foreground">
                {poll.argument.againstNotes.map((n, i) => (
                  <li key={i} className="break-words">{n}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-1.5 text-sm text-muted-foreground">
                No objections on record{poll.argument ? '.' : ''}
              </p>
            )}
          </div>
        </div>
      )}
      {poll.stage === 'removal' && (
        <div className="space-y-3" role="group" aria-label="Removal case">
          {poll.subjectLabel && (
            <p className="text-sm text-muted-foreground">
              This vote decides whether {poll.subjectLabel} keeps the role.
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border bg-card p-4">
              <p className="text-sm font-semibold text-foreground">For removal</p>
              {poll.argument?.for
                ? <p className="mt-1.5 break-words text-sm text-muted-foreground">{poll.argument.for.text}</p>
                : <p className="mt-1.5 text-sm text-muted-foreground">No argument published.</p>}
            </div>
            <div className="rounded-2xl border bg-card p-4">
              <p className="text-sm font-semibold text-foreground">The holder's reply</p>
              {poll.argument?.reply
                ? <p className="mt-1.5 break-words text-sm text-muted-foreground">{poll.argument.reply.text}</p>
                : <p className="mt-1.5 text-sm text-muted-foreground">No reply yet.</p>}
            </div>
          </div>
          {poll.removal?.holderId === sessionUserId && !poll.argument?.reply && poll.status === 'PUBLISHED' && (
            <form
              className="rounded-2xl border bg-card p-4 space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                const text = new FormData(e.currentTarget).get('replyText');
                fetch(`/api/polls/${poll.id}/argument`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ text, side: 'reply' }),
                }).then(async (res) => {
                  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Failed');
                  toast({ title: 'Reply published' });
                  void queryClient.invalidateQueries({ queryKey: ['poll', id] });
                }).catch((err: Error) =>
                  toast({ title: 'Error', description: err.message, variant: 'destructive' }));
              }}
            >
              <label htmlFor="replyText" className="text-sm font-semibold text-foreground">
                Your reply to the removal vote
              </label>
              <textarea
                id="replyText" name="replyText" rows={3} maxLength={2000} required
                className="w-full rounded-xl border bg-transparent px-3 py-2 text-sm"
                placeholder="Your side, shown next to the case for removal at the same length."
              />
              <Button type="submit" size="sm" shape="pill" variant="outline">Publish reply</Button>
            </form>
          )}
        </div>
      )}
      {/* 5c/F: on a choice poll every option's proposer may publish one
          argument; they render at equal width and identical styling. */}
      {poll.stage === 'choice' && (poll.optionArguments || poll.options.some((o) => o.proposerId === sessionUserId)) && (
        <div className="grid gap-3 sm:grid-cols-2" role="group" aria-label="Option arguments">
          {poll.options.filter((o) => o.id !== `${poll.id}|neither`).map((o) => {
            const arg = poll.optionArguments?.[o.id];
            const mine = o.proposerId === sessionUserId;
            return (
              <div key={o.id} className="rounded-2xl border bg-card p-4">
                <p className="text-sm font-semibold text-foreground">{o.label ?? o.text}</p>
                {arg ? (
                  <p className="mt-1.5 break-words text-sm text-muted-foreground">{arg.text}</p>
                ) : mine ? (
                  <form
                    className="mt-1.5 space-y-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const text = new FormData(e.currentTarget).get(`arg-${o.id}`);
                      fetch(`/api/polls/${poll.id}/argument`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ text, side: o.id }),
                      }).then(async (res) => {
                        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Failed');
                        toast({ title: 'Argument published' });
                        void queryClient.invalidateQueries({ queryKey: ['poll', id] });
                      }).catch((err: Error) =>
                        toast({ title: 'Error', description: err.message, variant: 'destructive' }));
                    }}
                  >
                    <textarea
                      name={`arg-${o.id}`} rows={2} maxLength={2000} required
                      className="w-full rounded-xl border bg-transparent px-3 py-2 text-sm"
                      placeholder="Why this option deserves the top rank."
                    />
                    <Button type="submit" size="sm" shape="pill" variant="outline">Publish argument</Button>
                  </form>
                ) : (
                  <p className="mt-1.5 text-sm text-muted-foreground">No argument published.</p>
                )}
              </div>
            );
          })}
        </div>
      )}
      <Card className="space-y-5 p-4 sm:p-6">
        <div className="space-y-1 text-xs text-muted-foreground">
          {(poll.startDate || poll.endDate) && (
            <p>
              Voting {poll.startDate ? `opened ${new Date(poll.startDate).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}` : "is open"}
              {poll.endDate ? ` and closes ${new Date(poll.endDate).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}` : ""}.
            </p>
          )}
          {(poll.governanceOutcome || approvalThresholdPercent !== undefined) && (
            <p>
              {poll.governanceOutcome && (poll.governanceOutcome.quorumRequired > 0
                ? `Quorum: at least ${poll.governanceOutcome.quorumRequired} of ${poll.eligibleVoterCount ?? "the eligible"} members must vote. `
                : "No turnout quorum. ")}
              {kind === "rules"
                ? approvalThresholdPercent !== undefined && `Adopting this change needs at least ${formatApprovalThreshold(approvalThresholdPercent)} of valid ballots For.`
                : "This passes if more ballots are For than Against."}
              {!pollEnded && " The result is decided when voting closes."}
            </p>
          )}
          {isConsent && !poll.governanceOutcome?.ended && poll.anon && (
            <p aria-live="polite">
              {poll.anon.ballots} of {poll.eligibleVoterCount ?? '?'} have responded
              {poll.endDate ? ` · closes ${new Date(poll.endDate).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}` : ''}
            </p>
          )}
        </div>

        {poll.governanceOutcome?.ended && (
          <div className="rounded-xl bg-surface-2 p-4 text-sm" aria-live="polite">
            <p className="font-semibold">
              {poll.governanceOutcome.passed
                ? kind === "rules" ? "Adopted" : "Passed"
                : kind === "rules" ? "Not adopted" : "Did not pass"}
            </p>
            <p className="mt-1 text-muted-foreground">
              {poll.governanceOutcome.forCount} For · {poll.governanceOutcome.againstCount} Against · {poll.governanceOutcome.ballotsCast} ballot{poll.governanceOutcome.ballotsCast === 1 ? "" : "s"}
              {poll.governanceOutcome.quorumRequired > 0 &&
                ` · quorum ${poll.governanceOutcome.quorumMet ? "met" : "not met"} (${poll.governanceOutcome.quorumRequired} needed)`}
            </p>
            {kind === "rules" && poll.ruleApplied && (
              <p className="mt-2 text-xs text-muted-foreground">These rules are now in effect for the community.</p>
            )}
          </div>
        )}

        {poll.anonymous && poll.anon && (
          <div className="space-y-2 text-sm" aria-live="polite">
            {poll.anon.isPanelMember && (
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-muted-foreground">
                You&apos;re on this vote&apos;s panel. While demOS runs it issues anonymous voting
                tokens for other members automatically.
              </p>
            )}
            {poll.anon.smallElectorate && (
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-muted-foreground">
                With fewer than 5 eligible voters, the result can reveal how individuals voted.
              </p>
            )}
            {poll.anon.disputed && (
              <Callout tone="warning" title="Disputed result">
                More ballots than voting tokens were issued, so this result is disputed.
              </Callout>
            )}
          </div>
        )}

        {showResults ? (
          poll.anonymous && poll.anon && poll.anon.phase === 'open' ? (
            // Anonymous, still open: no counts or bars at all.
            <div className="space-y-4" aria-live="polite">
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <BarChart3 className="h-4 w-4" aria-hidden="true" />
                Results appear when voting closes. Ballots so far: {poll.anon.ballots}
                {" · "}Voting tokens issued: {poll.anon.issued}.
              </p>
            </div>
          ) : poll.anonymous && poll.anon && poll.anon.phase === 'sealing' ? (
            // Sealed poll still counting: no results until the panel
            // devices confirm the ballots they held at the close.
            <div className="space-y-4" aria-live="polite">
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <BarChart3 className="h-4 w-4" aria-hidden="true" />
                Counting is in progress. The result appears once the panel devices
                confirm which ballots they held when voting closed; at least one
                of them needs to open demOS.
              </p>
            </div>
          ) : (
          <div className="space-y-4" aria-live="polite">
            {poll.anonymous && poll.anon && poll.anon.locked > 0 && (
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted-foreground">
                Unlocking ballots: {poll.anon.unlocked} of {poll.anon.ballots}
              </p>
            )}
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <BarChart3 className="h-4 w-4" aria-hidden="true" />
              {poll.totalVotes} vote{poll.totalVotes === 1 ? "" : "s"} counted{!poll.anonymous && poll.totalVotes > 0 && hasVoted ? ", including yours" : ""}
            </p>
            {poll.choice && (
              <p className="text-sm font-semibold text-foreground" role="status">
                {poll.choice.adopted
                  ? `Adopted: ${poll.choice.winnerLabel} · ${community?.rules?.decisionEffect ?? 'binding'} · ranked choice, ${poll.choice.ballots} ballots${poll.choice.decidedRound ? `, decided in round ${poll.choice.decidedRound}` : ''}`
                  : `Not adopted · ranked choice, ${poll.choice.ballots} ballots`}
              </p>
            )}
            {poll.rankedResult && (
              <div className="space-y-1.5 rounded-xl bg-surface-2 p-4 text-sm">
                <p className="font-semibold">
                  {poll.rankedResult.tied ? "Tie between" : "Winner"}:{" "}
                  {poll.rankedResult.winners.map((w) => { const o = poll.options.find((x) => x.id === w); return o ? (o.label ?? o.text) : w; }).join(", ")}
                </p>
                {poll.rankedResult.explanation && <p className="text-xs text-muted-foreground">{labelDecisionExplanation(poll.rankedResult.explanation, poll.options.map((o) => ({ id: o.id, text: o.label ?? o.text })))}</p>}
                {(poll.rankedResult.rounds?.length ?? 0) > 0 && (
                  <ol className="space-y-0.5 pt-1 text-xs text-muted-foreground">
                    {poll.rankedResult.rounds!.map((r: any, i: number) => (
                      <li key={i}>
                        Round {r.round ?? i + 1}: {(r.results ?? []).map((x: any) => { const o = poll.options.find((z) => z.id === x.candidateId); return `${o ? (o.label ?? o.text) : x.candidateId} ${x.votes}`; }).join(" · ")}
                        {r.eliminatedCandidateId && ` (eliminated: ${(() => { const o = poll.options.find((z) => z.id === r.eliminatedCandidateId); return o ? (o.label ?? o.text) : r.eliminatedCandidateId; })()})`}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}
            <div className="space-y-3.5">
              {poll.options.map((o) => (
                <ResultBar
                  key={o.id}
                  label={o.label ?? o.text}
                  count={o.voteCount ?? 0}
                  total={poll.totalVotes}
                  mine={mine.has(o.id)}
                  showPercentage={kind !== "rules"}
                  note={!isRanked && poll.totalVotes > 0 && (o.voteCount ?? 0) === leading ? "Most votes so far" : undefined}
                />
              ))}
            </div>
            {community?.place && (
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-xs text-muted-foreground">{community.place.notice}</p>
            )}
            {isPublicCommunity && (
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-xs text-muted-foreground">
                Public communities are open to join — results can include duplicate or fake accounts.
              </p>
            )}
            {hasVoted && votingOpen && (
              <div className="flex flex-wrap items-center gap-3 border-t pt-4">
                <Button variant="outline" size="sm" shape="pill" onClick={() => withdrawMutation.mutate()} disabled={withdrawMutation.isPending}>
                  <RefreshCw aria-hidden="true" /> {withdrawMutation.isPending ? "Opening your ballot…" : "Change my vote"}
                </Button>
                <span className="text-sm text-muted-foreground">
                  {poll.anonymous
                    ? "Change your vote from this device — your anonymous ballot key lives only here."
                    : "You can change your vote until voting closes."}
                </span>
              </div>
            )}
          </div>
          )
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {isRanked
                ? "Tap options in order of preference: 1st, 2nd, 3rd… Tap again to remove."
                : poll.maxSelections > 1
                ? `Choose up to ${poll.maxSelections} options.`
                : "Tap an option to cast your vote."}{" "}
              {votingOpen && "You can change it until voting closes."}
            </p>
            {changing && (
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted-foreground">
                Your previous vote was withdrawn. Choose again; your new vote gets a new receipt.
              </p>
            )}
            {poll.anonymous && anonMyVote && anonMyVote.state === 'awaiting-token' && (
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted-foreground">
                Getting your anonymous voting token — {anonMyVote.tokens.received} of{" "}
                {anonMyVote.tokens.needed} panel signatures. You can close this page; demOS sends your
                ballot automatically once the token arrives, while it is running.
              </p>
            )}
            {poll.anonymous && anonMyVote && anonMyVote.state === 'queued' && (
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted-foreground">
                {poll.anon?.phase === 'sealing'
                  ? "Voting has closed and the result is being counted. Your ballot counts only if a panel device received it before the close. demOS keeps sending it while it is running."
                  : <>Your ballot is ready. demOS sends it at a random time before voting closes, so
                    the timing doesn&apos;t point to you.</>}
              </p>
            )}
            {poll.anonymous && anonMyVote && anonMyVote.state === 'relaying' && (
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted-foreground">
                {poll.anon?.phase === 'sealing'
                  ? "Voting has closed and the result is being counted. Your ballot counts only if a panel device received it before the close. demOS keeps sending it while it is running."
                  : anonMyVote.relayingSince && Date.now() - anonMyVote.relayingSince > 30 * 60_000
                    ? <>Still trying to deliver your ballot (since{" "}
                      {new Date(anonMyVote.relayingSince).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}).
                      It counts only if it arrives before voting closes{poll.endDate
                        ? ` at ${new Date(poll.endDate).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`
                        : ""}.</>
                    : <>Your ballot is travelling through two relay devices before it is stored, so no
                      directly connected peer — or the node that publishes it — can tell it came from
                      yours. This can take a little while.</>}
              </p>
            )}
            {poll.anonymous && anonMyVote && anonMyVote.state === 'key-lost' && (
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted-foreground">
                This device can no longer vote on this vote. Its anonymous voting key was lost,
                so no ballot can be sent from it.
              </p>
            )}
            {poll.anonymous && anonMyVote && anonMyVote.state === 'not-counted' && (
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted-foreground">
                Your ballot was not counted. It did not arrive before voting closed.
              </p>
            )}
            {poll.anonymous && anonMyVote && anonMyVote.state === 'waiting-for-relays' && (
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted-foreground">
                {poll.anon?.phase === 'sealing'
                  ? "Voting has closed and the result is being counted. Your ballot counts only if a panel device received it before the close. demOS keeps sending it while it is running."
                  : <>Waiting for relay devices: demOS never sends an anonymous ballot directly, so it
                    stays on this device until two other nodes are reachable to relay it. Keep demOS
                    running — if relays stay unavailable until the vote closes, your ballot is not cast.</>}
              </p>
            )}
            <div className="space-y-2.5" role="group" aria-label="Options">
              {poll.options.map((o) => (
                <BallotOption
                  key={o.id}
                  label={o.label ?? o.text}
                  description={o.description}
                  mode={mode}
                  selected={isRanked ? rankOrder.includes(o.id) : selected.has(o.id)}
                  rank={isRanked ? rankOrder.indexOf(o.id) + 1 || undefined : undefined}
                  busy={pendingId === o.id}
                  disabled={!session?.user || !votingOpen || voteMutation.isPending}
                  onSelect={() => toggle(o.id)}
                />
              ))}
            </div>
            {isConsent && pendingConsentId && !hasVoted && (
              <div className="space-y-2">
                <label htmlFor="consent-reason" className="text-sm font-semibold text-foreground">
                  {poll.options.find((o) => o.id === pendingConsentId)?.text === 'Object'
                    ? 'Your objection (optional, shown with the result without your name)'
                    : 'What would make it acceptable? (optional, shown without your name)'}
                </label>
                <textarea
                  id="consent-reason" rows={3} maxLength={1500}
                  value={reasonNote} onChange={(e) => setReasonNote(e.target.value)}
                  className="w-full rounded-xl border bg-transparent px-3 py-2 text-sm"
                  placeholder={poll.options.find((o) => o.id === pendingConsentId)?.text === 'Object'
                    ? 'Why this proposal cannot go ahead as it is'
                    : 'The change that would let you agree'}
                />
                <div className="flex gap-2">
                  <Button size="sm" shape="pill" disabled={voteMutation.isPending || !votingOpen}
                    onClick={() => voteMutation.mutate([pendingConsentId])}>
                    {voteMutation.isPending ? 'Submitting…' : 'Send response'}
                  </Button>
                  <Button size="sm" shape="pill" variant="outline"
                    onClick={() => { setPendingConsentId(null); setSelected(new Set()); setReasonNote(''); }}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}
            {!session?.user ? (
              <p className="text-sm text-muted-foreground">
                <Link href="/login" className="font-semibold text-link underline">Sign in</Link> to vote on this poll.
              </p>
            ) : (
              mode !== "single" && (
                <Button
                  disabled={(isRanked ? rankOrder.length === 0 : selected.size === 0) || voteMutation.isPending || !votingOpen}
                  onClick={() => voteMutation.mutate(isRanked ? rankOrder : Array.from(selected))}
                >
                  {voteMutation.isPending ? "Submitting…" : isRanked ? "Submit ranked ballot" : "Submit vote"}
                </Button>
              )
            )}
          </div>
        )}

        <p className="flex gap-2 border-t pt-4 text-xs text-muted-foreground">
          <Users className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {poll.anonymous
            ? "Your vote is anonymous: a one-time ballot key, authorized by blind signatures from a panel of members, carries your choice. Nothing in the ballot identifies you or this device."
            : "Only the latest valid vote from each account is counted. Multiple accounts can still belong to the same person. During the alpha, attributed ballots are linked to accounts: anyone holding this community's records can see how each account voted."}
        </p>

        {voteReceipts.length > 0 && <Receipts receipts={voteReceipts} anonymous={!!poll.anonymous} />}

        {pollEnded && isCommunityMember && poll.communityId && (
          <div className="border-t pt-4">
            <SuggestSubmissionDialog communityId={poll.communityId} sourceType="poll" sourceId={id} />
            <p className="mt-2 text-xs text-muted-foreground">
              Voting has ended. Members can suggest sending this result to a recorded institution.
            </p>
          </div>
        )}

        {/* A decision vote stays on the record once voting opens —
            the API refuses the delete too. */}
        {isCreator && !(poll.proposalId && poll.status !== "DRAFT") && (
          <div className="border-t pt-4">
            <Button
              variant="destructive"
              size="sm"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (window.confirm("Delete this poll? This can't be undone.")) deleteMutation.mutate();
              }}
            >
              <Trash2 aria-hidden="true" /> {deleteMutation.isPending ? "Deleting…" : "Delete poll"}
            </Button>
            <p className="mt-2 text-xs text-muted-foreground">Only you can delete this poll.</p>
          </div>
        )}
      </Card>

      <Discussion targetId={id} />
    </div>
  );
}
