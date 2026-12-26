'use client';

import { use } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowLeft, ArrowRight, FileText, Info, Pencil, ThumbsUp, Vote } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/use-toast';
import { PageHeader } from '@/components/ds/page-header';
import { StageTracker } from '@/components/ds/stage-tracker';
import { Tour } from '@/components/guidance/tour';
import { Discussion } from '@/components/discussion';
import { ModeratedContent } from '@/components/moderated-content';
import { ReportButton } from '@/components/report-button';
import { Callout } from '@/components/ds/callout';
import { RichTextView } from '@/components/ui/rich-text-view';
import { ProposalRevisionHistory } from '@/components/proposals/proposal-revision-history';
import { SuggestSubmissionDialog } from '@/components/submissions/suggest-submission-dialog';
import { useCommunity } from '@/components/community/use-community';
import { DecisionExtras } from '@/components/decisions/decision-extras';
import { SuggestionsSection } from '@/components/proposals/suggestions-section';
import { PHASE_LABEL, proposalPhase, proposalStages, describeRuleChange } from '@/lib/ui/proposal-stage';
import { discussionEndsAt, linksDecisionRules, resolveCommunityRules, ruleChangeGate } from '@/lib/community-governance';
import type { LinksChange } from '../../../lib/core/records/links';

const formatBytes = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${(bytes / 1024).toFixed(1)} KB`;

interface ProposalAttachment {
  id: string;
  name?: string;
  type?: string;
  size?: number;
  url?: string;
}

interface ProposalSection {
  id?: string;
  title?: string;
  content?: string;
  order?: number;
  attachments?: ProposalAttachment[];
}

interface ProposalDetail {
  id: string;
  title: string;
  description?: string;
  status?: string;
  /** 5b/G: derived decision outcome (stage polls, challenge, review). */
  outcome?: {
    state: string; text: string; effect: string; closedAt?: number;
    responded?: { n: number; of: number };
  } | null;
  communityId?: string | null;
  authorId?: string;
  author?: { name?: string | null };
  ruleProposal?: Record<string, unknown> | null;
  ruleChange?: Record<string, unknown>;
  linksChange?: LinksChange;
  sections?: ProposalSection[];
  seconds?: string[];
  collaborators?: Array<{ id?: string; userId: string; role: string; status?: string; acceptedAt?: string | null }>;
  tags?: Array<{ id: string; name: string }>;
  createdAt?: string;
  updatedAt?: string;
}

interface LinkedPoll {
  id: string;
  title: string;
  status?: string;
  endDate?: string | null;
  ruleSnapshot?: { ruleChangeThresholdPercent?: number } | null;
}

export default function ProposalDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: session, status: sessionStatus } = useSession();
  const router = useRouter();
  const queryClient = useQueryClient();
  const userId = session?.user?.id ?? session?.user?.email;

  const { data: proposal, isLoading, isError, error } = useQuery<ProposalDetail, Error>({
    queryKey: ['proposal', id],
    queryFn: async () => {
      const res = await fetch(`/api/proposals/${id}`);
      if (res.status === 404) throw new Error('not-found');
      if (!res.ok) throw new Error('load-error');
      return res.json();
    },
    enabled: !!session,
    retry: false,
  });
  const { data: community } = useCommunity(proposal?.communityId);

  const secondMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/proposals/${id}/second`, { method: 'POST' });
      if (!res.ok) throw new Error((await res.text()) || 'Failed to second');
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['proposal', id] });
      queryClient.invalidateQueries({ queryKey: ['community'] });
    },
    onError: (err: Error) => toast({ title: 'Error', description: err.message, variant: 'destructive' }),
  });

  const communityRules = resolveCommunityRules(community?.memberCount ?? 0, community?.rules);
  const rules = proposal?.linksChange
    ? linksDecisionRules(communityRules, !!community?.place) : communityRules;
  // Non-classic communities: a rule change needs only `ruleChangeSeconds`
  // and has no discussion period (5a); ordinary proposals follow the
  // method's agenda bar, and only majority/supermajority discuss (5b).
  const flowDriven = !proposal?.ruleChange && rules.decisionMethod !== 'classic';
  const gate = proposal?.ruleChange ? ruleChangeGate(rules)
    : flowDriven
      ? {
          secondsRequired: rules.agendaBar === 'none' ? 0
            : rules.agendaBar === 'one-second' ? 1 : rules.secondsRequired,
          discussionDays: rules.decisionMethod === 'majority' || rules.decisionMethod === 'supermajority'
            ? rules.discussionPeriodDays : 0,
        }
      : { secondsRequired: rules.secondsRequired, discussionDays: rules.discussionPeriodDays };
  // Only unique current members (not the author) count — stored seconds
  // can go stale when members leave.
  const validSeconds = [...new Set(proposal?.seconds ?? [])].filter(
    (s) =>
      s !== proposal?.authorId &&
      (!proposal?.communityId || !community || community.memberIds.includes(s))
  );
  const seconds = validSeconds;
  const hasSeconded = !!userId && validSeconds.includes(userId);
  const discussionEnd = proposal?.createdAt || proposal?.updatedAt
    ? discussionEndsAt(proposal.updatedAt ?? proposal.createdAt!, gate.discussionDays)
    : null;
  const discussionOver = !discussionEnd || Date.now() >= discussionEnd.getTime();
  const communityReady = !proposal?.communityId || !!community;
  // Non-classic communities decide through their method's stage polls,
  // which the devices write themselves — no manual "Put to a vote".
  const readyForVote = !flowDriven && seconds.length >= gate.secondsRequired && discussionOver && communityReady;
  const canSecond = !!userId && proposal?.authorId !== userId;

  // Any vote polls created from this proposal
  const { data: linkedPolls } = useQuery<LinkedPoll[]>({
    queryKey: ['proposal-polls', id],
    queryFn: async () => {
      const res = await fetch(`/api/polls?proposalId=${id}`);
      if (!res.ok) return [];
      const data = await res.json();
      return data.data ?? [];
    },
    enabled: !!proposal,
  });
  const openVote = linkedPolls?.[0];
  // 5b/L: response progress on the open consent poll ("n of N have
  //  responded · closes <time>"), pulled from the poll detail.
  const { data: openPollDetail } = useQuery<{
    pollType?: string; anon?: { ballots: number }; eligibleVoterCount?: number; endDate?: string | null;
  }>({
    queryKey: ['proposal-open-poll', openVote?.id],
    queryFn: async () => (await fetch(`/api/polls/${openVote!.id}`)).json(),
    enabled: !!openVote?.id,
  });
  const frozen = (linkedPolls?.length ?? 0) > 0;

  // 5c: on governed proposals the engine's revision rules decide whether
  // the text can still change — same queryKey as SuggestionsSection so
  // this shares one fetch.
  const { data: suggestData } = useQuery<{ textChangeable?: boolean | 'unknown'; supersededRounds?: number }>({
    queryKey: ['proposal-suggestions', id],
    queryFn: async () => {
      const res = await fetch(`/api/proposals/${id}/suggest`);
      if (!res.ok) return { textChangeable: false, supersededRounds: 0 };
      return res.json();
    },
    enabled: !!proposal && flowDriven,
    refetchInterval: 30_000,
  });

  // A pending collaboration invite addressed to the viewer — they can
  // accept or decline right here. Nothing was "sent"; the invite simply
  // exists on the proposal record.
  const myInvite = (proposal?.collaborators ?? []).find(
    (c) => c.userId === userId && (c.status ?? (c.acceptedAt ? 'accepted' : 'pending')) === 'pending'
  );
  const inviteMutation = useMutation({
    mutationFn: async (status: 'accepted' | 'declined') => {
      const res = await fetch(`/api/proposals/${id}/collaborators/${myInvite?.id ?? userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error((await res.text()) || 'Failed to answer the invitation');
      return res.json();
    },
    onSuccess: (_d, status) => {
      toast({ title: status === 'accepted' ? 'Invitation accepted' : 'Invitation declined' });
      queryClient.invalidateQueries({ queryKey: ['proposal', id] });
    },
    onError: (err: Error) => toast({ title: 'Error', description: err.message, variant: 'destructive' }),
  });
  const editorRole = proposal?.authorId === userId
    ? 'author'
    : proposal?.collaborators?.find((c) => c.userId === userId)?.role ?? null;
  const canEdit = editorRole === 'author' || editorRole === 'admin' || editorRole === 'editor';

  // "Put to a vote": a seconded proposal becomes a real counted decision
  // — a For/Against poll in the same community, linked back here.
  const openVoteMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/polls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: `Vote: ${proposal?.title}`,
          description: `Should we adopt this proposal? See: /proposals/${id}`,
          type: 'SINGLE_CHOICE',
          status: 'PUBLISHED',
          isPublic: true,
          startDate: null,
          endDate: null,
          minSelections: 1,
          maxSelections: 1,
          tags: [],
          communityId: proposal?.communityId ?? null,
          proposalId: id,
          options: [{ text: 'For' }, { text: 'Against' }],
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to open the vote');
      }
      return res.json();
    },
    onSuccess: (poll) => {
      toast({ title: 'Vote opened', description: 'Members can now vote For or Against.' });
      router.push(`/polls/${poll.id}`);
    },
    onError: (err: Error) => toast({ title: 'Error', description: err.message, variant: 'destructive' }),
  });

  if (sessionStatus === 'loading' || (session && isLoading)) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-6">
        <Skeleton className="h-10 w-3/4 rounded-xl" />
        <Skeleton className="h-28 w-full rounded-2xl" />
        <Skeleton className="h-48 w-full rounded-2xl" />
      </div>
    );
  }

  if (!session) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <EmptyState
          icon={AlertCircle}
          title="Sign in required"
          description="Proposals are visible to their authors and the members of their community. Sign in to view this proposal."
          action={<Button asChild><Link href="/login">Sign in</Link></Button>}
        />
      </div>
    );
  }

  if (isError || !proposal) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <EmptyState
          icon={AlertCircle}
          title="Proposal unavailable"
          description={error?.message === 'not-found' ? "This proposal doesn't exist." : "You don't have access to this proposal, or it couldn't be loaded."}
          action={<Button asChild variant="outline"><Link href="/proposals"><ArrowLeft aria-hidden="true" /> Back to proposals</Link></Button>}
        />
      </div>
    );
  }

  const phase = proposalPhase({ seconds, secondsRequired: gate.secondsRequired, votes: linkedPolls });
  const isMember = !!userId && !!community?.memberIds?.includes(userId);
  // A proposal is a submittable source once every linked vote has ended.
  const now = Date.now();
  const votesEnded = !!linkedPolls?.length && linkedPolls.every((p) =>
    p.status === 'CLOSED' || p.status === 'ARCHIVED' || (!!p.endDate && new Date(p.endDate).getTime() <= now));
  const proposalCompleted = votesEnded || ['ACCEPTED', 'PASSED', 'ARCHIVED'].includes(String(proposal.status ?? '').toUpperCase());
  const recordedThreshold = openVote?.ruleSnapshot?.ruleChangeThresholdPercent;
  const hasLegacyRuleCopy = proposal.sections?.some((section) =>
    section.id === 'proposed-change' &&
    section.content?.includes('The final vote adopts it only if at least two-thirds of valid ballots are For.'));
  const back = proposal.communityId
    ? { href: `/communities/${proposal.communityId}?tab=proposals`, label: community?.name ?? 'Community' }
    : { href: '/proposals', label: 'Proposals' };

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-5 sm:px-6 lg:py-8">
      <PageHeader
        back={back}
        eyebrow="Proposal"
        title={proposal.title}
        actions={
          <>
            <ProposalRevisionHistory proposalId={id} />
            {canEdit && !proposal.linksChange && (!frozen || (flowDriven && suggestData?.textChangeable === true)) && (
              <Button asChild variant="outline" size="sm">
                <Link href={`/proposals/${id}/edit`}><Pencil aria-hidden="true" /> Edit proposal</Link>
              </Button>
            )}
            <ReportButton targetId={id} targetType="proposal" />
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <Badge variant={phase === 'voting' ? 'success' : phase === 'ready' ? 'info' : 'neutral'}>{PHASE_LABEL[phase]}</Badge>
          {(proposal.tags ?? []).map((tag) => (
            <Badge key={tag.id} variant="outline">{tag.name}</Badge>
          ))}
          {proposal.author?.name && <span>by {proposal.author.name}</span>}
          {proposal.updatedAt && <span>Updated {new Date(proposal.updatedAt).toLocaleDateString()}</span>}
        </div>
        {proposal.description && (
          <ModeratedContent targetId={id}>
            <RichTextView content={proposal.description} className="text-lg text-muted-foreground" />
          </ModeratedContent>
        )}
      </PageHeader>

      {myInvite && (
        <Callout tone="info" icon={Info} title={`Invitation to collaborate as ${myInvite.role}`}>
          <p>You were invited to collaborate on this proposal. The invitation was recorded on the proposal — nothing was sent to you outside the app.</p>
          <div className="mt-3 flex gap-2">
            <Button size="sm" onClick={() => inviteMutation.mutate('accepted')} disabled={inviteMutation.isPending}>
              Accept invitation
            </Button>
            <Button size="sm" variant="outline" onClick={() => inviteMutation.mutate('declined')} disabled={inviteMutation.isPending}>
              Decline
            </Button>
          </div>
        </Callout>
      )}

      {proposal.ruleProposal && (
        <Callout tone="info" icon={Info} title="Proposed rule change">
          <ul className="list-disc pl-5">
            {describeRuleChange(proposal.ruleProposal).map((line) => <li key={line}>{line}</li>)}
          </ul>
          {linkedPolls && (
            <p className="mt-2">
              {!openVote || openVote.status === 'DRAFT'
                ? 'If members put this to a vote, the community’s rules in effect when voting opens set the approval threshold and quorum.'
                : typeof recordedThreshold === 'number'
                  ? `This vote’s recorded threshold is ${recordedThreshold}%: at least that share of valid ballots must be For, and quorum must also be met.`
                  : 'This vote has no recorded approval threshold to display.'}
            </p>
          )}
          {hasLegacyRuleCopy && (
            <p className="mt-2">The original proposal text below is unchanged. Its two-thirds wording does not set the voting threshold.</p>
          )}
        </Callout>
      )}

      <Card className="space-y-4 p-4 sm:p-5">
        <StageTracker stages={proposalStages(phase)} label="Proposal progress" />
        <div className="flex flex-wrap items-center gap-2 border-t pt-4">
          <span className="mr-auto text-sm text-muted-foreground" aria-live="polite">
            {seconds.length === 0
              ? `Needs ${gate.secondsRequired} second${gate.secondsRequired !== 1 ? "s" : ""} to be ready for a vote`
              : `${seconds.length} of ${gate.secondsRequired} needed second${gate.secondsRequired !== 1 ? "s" : ""}`}
          </span>
          {canSecond && (
            <Button
              data-tour="proposal-second"
              variant={hasSeconded ? 'outline' : 'default'}
              size="sm"
              shape="pill"
              onClick={() => secondMutation.mutate()}
              disabled={secondMutation.isPending}
              aria-pressed={hasSeconded}
            >
              <ThumbsUp aria-hidden="true" />
              {hasSeconded ? 'Withdraw your second' : 'Second this proposal'}
            </Button>
          )}
          {readyForVote && !openVote && userId && (
            <Button size="sm" shape="pill" variant="brand" onClick={() => openVoteMutation.mutate()} disabled={openVoteMutation.isPending}>
              <Vote aria-hidden="true" /> {openVoteMutation.isPending ? 'Opening…' : 'Put to a vote'}
            </Button>
          )}
          {!openVote && seconds.length >= gate.secondsRequired && !discussionOver && discussionEnd && (
            <span className="text-sm text-muted-foreground">
              Ready for a vote from {discussionEnd.toLocaleDateString()}
            </span>
          )}
          {openVote && openPollDetail?.pollType === 'CONSENT' && (
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {openPollDetail.anon?.ballots ?? 0} of {openPollDetail.eligibleVoterCount ?? '?'} have responded
              {openVote.endDate ? ` · closes ${new Date(openVote.endDate).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : ''}
            </p>
          )}
          {openVote && (
            <Button asChild size="sm" shape="pill" variant="outline">
              <Link href={`/polls/${openVote.id}`}>
                {phase === 'voting' ? 'A vote is open, go vote' : 'See the vote'} <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
          )}
        </div>
        {frozen && !(flowDriven && suggestData?.textChangeable === true) && (
          <Callout tone="info" icon={Info}>
            Voting has opened. This proposal is frozen so everyone votes on the same text.
          </Callout>
        )}
        {proposal.outcome && (
          <p className="mt-3 text-sm font-semibold text-foreground" role="status">
            {proposal.outcome.text}
          </p>
        )}
      </Card>

      <SuggestionsSection
        proposalId={id}
        proposalAuthorId={proposal.authorId}
        currentBody={proposal.description}
        currentTitle={proposal.title}
        userId={userId}
        isMember={isMember}
        governed={flowDriven && !proposal.linksChange}
      />

      {isMember && proposal.outcome && (
        <DecisionExtras
          proposalId={id}
          proposalAuthorId={proposal.authorId}
          memberIds={community?.memberIds ?? []}
        />
      )}

      {canSecond && !hasSeconded && phase === 'needs-second' && <Tour id="proposal-page" />}

      {proposalCompleted && isMember && proposal.communityId && (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
          <p className="text-sm text-muted-foreground">
            This decision is complete. Members can suggest sending it to a recorded institution.
          </p>
          <SuggestSubmissionDialog communityId={proposal.communityId} sourceType="proposal" sourceId={id} />
        </Card>
      )}

      <article className="space-y-3" aria-label="Proposal text">
        {proposal.sections && proposal.sections.length > 0 ? (
          proposal.sections
            .slice()
            .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
            .map((section, i) => (
              <section key={section.id ?? i} className="surface p-5">
                <h2 className="font-display text-lg font-bold">{section.title || `Section ${i + 1}`}</h2>
                <RichTextView content={section.content || 'No content yet.'} className="mt-2 leading-relaxed text-foreground/90" />
                {(section.attachments?.length ?? 0) > 0 && (
                  <ul className="mt-3 space-y-1 border-t pt-3" aria-label="Attachments">
                    {section.attachments!.map((a) => (
                      typeof a.id !== 'string' || a.id.length === 0 || a.id.length > 200 || /[/\\\x00-\x1f\x7f]/.test(a.id) ? null : (
                      <li key={a.id}>
                        <a
                          href={`/api/proposals/${id}/attachments/${encodeURIComponent(a.id)}`}
                          className="inline-flex items-center gap-2 text-sm font-medium text-link underline"
                        >
                          <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
                          {a.name || 'Attachment'}
                          <span className="text-xs font-normal text-muted-foreground no-underline">
                            {a.type}{typeof a.size === 'number' ? ` · ${formatBytes(a.size)}` : ''}
                          </span>
                        </a>
                      </li>
                    )))}
                  </ul>
                )}
              </section>
            ))
        ) : !proposal.linksChange && (
          <p className="rounded-2xl border border-dashed p-6 text-center text-muted-foreground">This proposal has no sections yet.</p>
        )}
      </article>

      {proposal.collaborators && proposal.collaborators.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {proposal.collaborators.length} collaborator{proposal.collaborators.length !== 1 ? 's' : ''}
        </p>
      )}

      <Discussion targetId={id} />
    </div>
  );
}
