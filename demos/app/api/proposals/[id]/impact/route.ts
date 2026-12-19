import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { impactScoreService } from '@/lib/gamification/impact-score.service';
import { proposalStorage } from '@/lib/hybrid-storage-proposal';
import { viewLogStorage } from '@/lib/hybrid-storage-user';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { canAccessProposal } from '@/lib/proposal-collaborators';
import hybridStorage from '@/lib/hybrid-storage';
import { DEFAULT_IMPACT_WEIGHTS } from '@/types/impact-score';

const proposalViews = viewLogStorage.make('proposalView');
const related = async (type: string, field: string, id: string) =>
  ((await hybridStorage.query<any>({ type })) as any[])
    .map(o => o.data ?? o)
    .filter((x: any) => x[field] === id);

// GET /api/proposals/[id]/impact - Get impact score for a proposal
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: proposalId } = await params;

    const proposal = await proposalStorage.get(proposalId);
    if (!proposal) {
      return NextResponse.json({ error: 'Proposal not found' }, { status: 404 });
    }

    // Relations → object queries: views/comments/shares record their
    // target as `targetId`; signatures use `proposalId`.
    const [views, signatures, comments, shares] = await Promise.all([
      related('proposalView', 'targetId', proposalId),
      related('proposalSignature', 'proposalId', proposalId),
      related('comment', 'targetId', proposalId),
      related('share', 'targetId', proposalId),
    ]);

    const uniqueVisitors = new Set(views.map((v: any) => v.userId)).size;
    const returnVisitors = views.filter((v: any) => (v.duration ?? 0) > 0).length;
    const completionRate = views.length > 0
      ? views.filter((v: any) => v.completed).length / views.length
      : 0;
    const discussionDepth = comments.length > 0
      ? comments.reduce((s: number, c: any) => s + (c.replies?.length ?? 0), 0) / comments.length
      : 0;

    const metrics = {
      views: views.length,
      uniqueVisitors,
      signatures: signatures.filter((s: any) => !s.revoked).length,
      comments: comments.length,
      shares: shares.length,
      edits: 0, // edits unmigrated
      timeSpent: views.reduce((s: number, v: any) => s + (v.duration || 0), 0),
      returnVisitors,
      discussionDepth,
      completionRate,
      firstSeen: proposal.createdAt,
      lastUpdated: proposal.updatedAt,
    };

    // calculateProposalImpactScore returns { score, metrics } — keep the scalar
    const { score } = await impactScoreService.calculateProposalImpactScore(proposalId);

    // Rank against recent history entries
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const history = ((await hybridStorage.query<any>({ type: 'impactScoreHistory' })) as any[])
      .map(o => o.data ?? o)
      .filter((h: any) => h.proposalId !== proposalId && new Date(h.createdAt).getTime() >= cutoff);
    const latestByProposal = new Map<string, number>();
    for (const h of history.sort((a: any, b: any) => (b.score ?? 0) - (a.score ?? 0))) {
      if (!latestByProposal.has(h.proposalId)) latestByProposal.set(h.proposalId, h.score);
    }
    const allScores = [...latestByProposal.values(), score].sort((a, b) => b - a);
    const rank = allScores.findIndex((s: number) => s <= score) + 1;
    const percentile = Math.round((1 - rank / (allScores.length || 1)) * 100);

    return NextResponse.json({
      score,
      metrics,
      weights: DEFAULT_IMPACT_WEIGHTS,
      normalizedScores: Object.fromEntries(
        Object.entries(metrics).map(([k, v]) => [k, (v as number) * 100])
      ),
      rank,
      percentile,
      totalProposals: allScores.length,
    });
  } catch (error) {
    console.error('Error calculating impact score:', error);
    return NextResponse.json({ error: 'Failed to calculate impact score' }, { status: 500 });
  }
}

// POST /api/proposals/[id]/impact - Track a view/visit to a proposal
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id ?? session?.user?.email;
  const { id: proposalId } = await params;

  if (!userId) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  try {
    // View tracking mutates the proposal's updatedAt — only someone who
    // can actually read the proposal may bump its activity clock.
    const proposal = await proposalStorage.get(proposalId);
    if (!proposal) {
      return NextResponse.json({ error: 'Proposal not found' }, { status: 404 });
    }
    if (!canAccessProposal(proposal, userId)) {
      const memberAccess = proposal.communityId
        ? await communityStorage.isMember(proposal.communityId, userId)
        : false;
      if (!memberAccess) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    }

    const { duration = 0, completed = false } = await request.json();
    if (typeof duration !== 'number' || !Number.isFinite(duration) || duration < 0) {
      return NextResponse.json({ error: 'Invalid duration' }, { status: 400 });
    }

    // Upsert semantics: find existing view for (userId, proposalId)
    const existing = (await proposalViews.getForUser(userId))
      .find((v: any) => v.targetId === proposalId);
    if (existing) {
      await proposalViews.update(existing.id, {
        duration: (existing.duration ?? 0) + duration,
        completed: completed || existing.completed,
        viewedAt: new Date().toISOString(),
      });
    } else {
      await proposalViews.create(userId, proposalId, {
        duration, completed, viewedAt: new Date().toISOString(),
      });
    }

    // Touch proposal updatedAt through the clock-carrying update path —
    // a plain put can lose to an existing revision (and update() already
    // refreshes updatedAt with a dominating clock).
    await proposalStorage.update(proposalId, {});

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error tracking proposal view:', error);
    return NextResponse.json({ error: 'Failed to track proposal view' }, { status: 500 });
  }
}
