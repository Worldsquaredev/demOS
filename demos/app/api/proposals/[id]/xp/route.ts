import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { proposalStorage } from '@/lib/hybrid-storage-proposal';
import { proposalXPService } from '@/lib/gamification/proposal-xp.service';
import { activityLogStorage } from '@/lib/hybrid-storage-user';

// Track a view/visit to a proposal — POST /api/proposals/[id]/xp
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { duration = 0, completed = false } = await request.json();
    const { id: proposalId } = await params;

    const proposal = await proposalStorage.get(proposalId);
    if (!proposal) {
      return NextResponse.json({ error: 'Proposal not found' }, { status: 404 });
    }

    const result = await proposalXPService.trackProposalView(session.user.id, proposalId, duration, completed);
    return NextResponse.json({
      success: !!result,
      xpEarned: result?.xpAwarded ?? 0,
    });
  } catch (error) {
    console.error('Error tracking proposal view:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// Get XP stats for a proposal — GET /api/proposals/[id]/xp
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id: proposalId } = await params;
    const TYPES = new Set(['VIEWED_PROPOSAL', 'SIGNED_PROPOSAL', 'COMMENTED_ON_PROPOSAL', 'SHARED_PROPOSAL']);
    const mine = (await activityLogStorage.getForUser(session.user.id))
      .filter((a: any) => a.metadata?.proposalId === proposalId && TYPES.has(a.activityType));

    return NextResponse.json({
      totalXPEarned: mine.reduce((s: number, a: any) => s + (a.xpEarned ?? 0), 0),
      totalActivities: mine.length,
    });
  } catch (error) {
    console.error('Error fetching proposal XP stats:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
