import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { proposalStorage, appendProposalRevision, serializeProposalMutation } from '@/lib/hybrid-storage-proposal';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { v4 as uuidv4 } from 'uuid';
import {
  canAccessProposal,
  roleOf,
  isProposalFrozen,
  PROPOSAL_FROZEN_MESSAGE,
} from '@/lib/proposal-collaborators';

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;

// Community members may read a proposal (and therefore its sections)
// even without a collaborator record — same fallback as proposal GET.
const canReadProposal = async (proposal: any, userId: string) => {
  if (canAccessProposal(proposal, userId)) return true;
  return !!(proposal.communityId && (await communityStorage.isMember(proposal.communityId, userId)));
};

// GET /api/proposals/[id]/sections - List all sections for a proposal
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return new NextResponse('Unauthorized', { status: 401 });

    const { id } = await params;
    const proposal = await proposalStorage.get(id);
    if (!proposal) return new NextResponse('Proposal not found', { status: 404 });
    if (!(await canReadProposal(proposal, userId))) return new NextResponse('Forbidden', { status: 403 });

    const sections = (proposal.sections ?? []).sort((a: any, b: any) => (a.order ?? 0) - (b.order ?? 0));
    return NextResponse.json(sections);
  } catch (error) {
    console.error('Error fetching sections:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}

// POST /api/proposals/[id]/sections - Create a new section
export const POST = serializeProposalMutation(post);
async function post(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return new NextResponse('Unauthorized', { status: 401 });

    const { title, content, order } = await request.json();
    const { id } = await params;
    const proposal = await proposalStorage.get(id);
    if (!proposal) return new NextResponse('Proposal not found', { status: 404 });

    const role = roleOf(proposal, userId);
    if (!role || (role !== 'author' && role !== 'admin' && role !== 'editor')) {
      return new NextResponse('Forbidden', { status: 403 });
    }

    // Editing freezes the moment a poll is linked — the ballot text must
    // stay exactly what voters saw (same guard as the main PUT).
    if (await isProposalFrozen(id)) {
      return new NextResponse(PROPOSAL_FROZEN_MESSAGE, { status: 409 });
    }

    if (title !== undefined && (typeof title !== 'string' || title.length > 200)) {
      return new NextResponse('Invalid title', { status: 400 });
    }
    if (content !== undefined && (typeof content !== 'string' || content.length > 100_000)) {
      return new NextResponse('Invalid content', { status: 400 });
    }
    if ((proposal.sections ?? []).length >= 50) {
      return new NextResponse('Too many sections', { status: 400 });
    }

    const section = {
      id: uuidv4(),
      title: title ?? '',
      content: content || '',
      order: order ?? (proposal.sections?.length ?? 0),
    };
    // proposalStorage.update carries a dominating vector clock — plain
    // puts can lose to an existing revision and silently drop the edit.
    const updated = await proposalStorage.update(id, {
      sections: [...(proposal.sections ?? []), section],
    });
    if (!updated) return new NextResponse('Internal Server Error', { status: 500 });
    await appendProposalRevision(id, proposal, updated, userId);
    return NextResponse.json(section, { status: 201 });
  } catch (error) {
    console.error('Error creating section:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}
