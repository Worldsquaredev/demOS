import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { proposalStorage } from '@/lib/hybrid-storage-proposal';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { pollStorage } from '@/lib/hybrid-storage-poll-vote';
import { resolveCommunityRules, ruleChangeGate } from '@/lib/community-governance';
import { roleOf, PROPOSAL_FROZEN_MESSAGE } from '@/lib/proposal-collaborators';
import { writeRecord, RecordRejected } from '@/lib/records/write';
import { withEntries, secondsOf } from '@/lib/records/entries';
import { serverView } from '@/lib/records/server-view';
import { effectiveRules, activeSeconds } from '@/lib/records/governance';

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;

// POST /api/proposals/[id]/second - Toggle the caller's second on a proposal
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return new NextResponse('Unauthorized', { status: 401 });

    const { id } = await params;
    const stored = await proposalStorage.get(id);
    if (!stored) return new NextResponse('Proposal not found', { status: 404 });
    const proposal = await withEntries(stored);
    if (proposal.authorId === userId) {
      return new NextResponse("You can't second your own proposal", { status: 400 });
    }

    // Community-linked proposals may only be seconded by current
    // community members; unlinked proposals may be seconded by
    // collaborators. A pending invite does not count — only accepted
    // collaborator roles do.
    const isCollaborator = !!roleOf(proposal, userId);
    const community = proposal.communityId
      ? await communityStorage.get(proposal.communityId)
      : null;
    if (proposal.communityId) {
      if (proposal.communityId !== 'global' && !community?.memberIds?.includes(userId)) {
        return new NextResponse('Forbidden', { status: 403 });
      }
    } else if (!isCollaborator) {
      return new NextResponse('Forbidden', { status: 403 });
    }

    // Seconds lock in the moment a vote exists: the text and support the
    // electorate saw must not shift mid-vote.
    const linkedPolls = (await pollStorage.getAll().catch(() => [])).filter(
      (p: any) => p.proposalId === id
    );
    if (linkedPolls.length > 0) {
      return new NextResponse('This proposal is frozen because voting has opened.', { status: 409 });
    }

    // Agenda threshold comes from the community's adopted rules: default
    // 2% of members (min 1), overridable by a rule change.
    const rules = proposal.communityId
      ? await effectiveRules(serverView, proposal.communityId)
      : resolveCommunityRules(0);
    const secondsRequired = (proposal as any).ruleChange
      ? ruleChangeGate(rules).secondsRequired
      : rules.secondsRequired;

    const entry = await serverView.head('second', `${id}|${userId}`);
    const nextActive = entry?.data.active !== true;
    try {
      await writeRecord({
        type: 'second', id: `${id}|${userId}`, proposalId: id, active: nextActive,
      }, { previousCid: entry?.cid });
    } catch (e) {
      if (e instanceof RecordRejected) {
        const status = e.reason === 'frozen' ? 409 : e.reason === 'owner-second' ? 400 : 403;
        return new NextResponse(e.reason === 'frozen' ? PROPOSAL_FROZEN_MESSAGE : e.reason, { status });
      }
      throw e;
    }
    const next = nextActive ? [...await secondsOf(id)] : (await secondsOf(id)).filter((s) => s !== userId);
    const act = await activeSeconds(serverView, id);
    return NextResponse.json({
      seconds: [...act.keys()],
      seconded: nextActive,
      readyForVote: act.size >= secondsRequired,
      secondsRequired,
      proposal,
    });
  } catch (error) {
    console.error('Error seconding proposal:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}
