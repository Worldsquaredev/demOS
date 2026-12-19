'use client';

import Link from 'next/link';
import { ArrowRight, MessageSquare, ThumbsUp } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { StageTracker } from '@/components/ds/stage-tracker';
import { PHASE_LABEL, proposalPhase, proposalStages, type ProposalPhase } from '@/lib/ui/proposal-stage';
import { useCommentCount, type CommunityDetail, type CommunityProposal } from './use-community';
import { richTextToPlain } from '@/components/ui/rich-text-view';

const PHASE_RANK: Record<ProposalPhase, number> = { voting: 0, ready: 1, 'needs-second': 2, closed: 3 };
const PHASE_BADGE: Record<ProposalPhase, 'success' | 'info' | 'neutral' | 'warning'> = {
  voting: 'success',
  ready: 'info',
  'needs-second': 'neutral',
  closed: 'neutral',
};

const time = (p: CommunityProposal) => new Date(p.updatedAt ?? p.createdAt ?? 0).getTime();

/** The proposal most in need of attention: an open vote, then ready, then new. */
export function pickSpotlight(community: Pick<CommunityDetail, 'proposals' | 'polls'>) {
  const votesFor = (id: string) => community.polls.filter((p) => p.proposalId === id);
  const ranked = community.proposals
    .map((p) => ({ proposal: p, votes: votesFor(p.id), phase: proposalPhase({ seconds: p.seconds, votes: votesFor(p.id) }) }))
    .sort((a, b) => PHASE_RANK[a.phase] - PHASE_RANK[b.phase] || time(b.proposal) - time(a.proposal));
  return ranked[0] ?? null;
}

export function Spotlight({ community }: { community: CommunityDetail }) {
  const pick = pickSpotlight(community);
  const { data: comments } = useCommentCount(pick?.proposal.id);
  if (!pick) return null;
  const { proposal, phase, votes } = pick;
  const seconds = proposal.seconds?.length ?? 0;
  const openVote = phase === 'voting' ? votes[0] : null;

  return (
    <Card variant="spotlight" className="p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <Badge variant={PHASE_BADGE[phase]}>{PHASE_LABEL[phase]}</Badge>
        <span className="text-xs font-medium text-muted-foreground">In the spotlight</span>
      </div>
      <Link href={`/proposals/${proposal.id}`} className="mt-3 block rounded-lg focus-ring">
        <h2 className="font-display text-lg font-bold leading-snug text-foreground hover:underline">{proposal.title}</h2>
        {proposal.description && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{richTextToPlain(proposal.description)}</p>}
      </Link>
      <StageTracker stages={proposalStages(phase)} label="Proposal progress" className="mt-4" />
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-xs font-medium text-muted-foreground">
          <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" /> {comments ?? 0} comment{comments === 1 ? '' : 's'}
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-xs font-medium text-muted-foreground">
          <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" /> {seconds} second{seconds === 1 ? '' : 's'}
        </span>
        {openVote && (
          <Link
            href={`/polls/${openVote.id}`}
            className="ml-auto inline-flex items-center gap-1 rounded-full bg-success/12 px-3 py-1 text-xs font-semibold text-success focus-ring"
          >
            Go to the vote <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        )}
      </div>
    </Card>
  );
}
