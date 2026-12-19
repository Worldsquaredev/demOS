import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { proposalStorage, appendProposalRevision, serializeProposalMutation } from '@/lib/hybrid-storage-proposal';
import { communityStorage } from '@/lib/hybrid-storage-community';
import {
  canAccessProposal,
  roleOf,
  isProposalFrozen,
  PROPOSAL_FROZEN_MESSAGE,
} from '@/lib/proposal-collaborators';

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;
const findSection = (p: any, sid: string) =>
  (p?.sections ?? []).find((s: any) => s.id === sid);

const canReadProposal = async (proposal: any, userId: string) => {
  if (canAccessProposal(proposal, userId)) return true;
  return !!(proposal.communityId && (await communityStorage.isMember(proposal.communityId, userId)));
};

const canEdit = (proposal: any, userId: string) => {
  const role = roleOf(proposal, userId);
  return role === 'author' || role === 'admin' || role === 'editor';
};

// GET /api/proposals/[id]/sections/[sectionId] - Get a section by ID
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; sectionId: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return new NextResponse('Unauthorized', { status: 401 });

    const { id, sectionId } = await params;
    const proposal = await proposalStorage.get(id);
    if (!proposal) return new NextResponse('Proposal not found', { status: 404 });
    if (!(await canReadProposal(proposal, userId))) return new NextResponse('Forbidden', { status: 403 });

    const section = findSection(proposal, sectionId);
    if (!section) return new NextResponse('Section not found', { status: 404 });
    return NextResponse.json(section);
  } catch (error) {
    console.error('Error fetching section:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}

// PUT /api/proposals/[id]/sections/[sectionId] - Update a section
export const PUT = serializeProposalMutation(put);
async function put(
  request: Request,
  { params }: { params: Promise<{ id: string; sectionId: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return new NextResponse('Unauthorized', { status: 401 });

    const { title, content, order, isLocked } = await request.json();
    const { id, sectionId } = await params;
    const proposal = await proposalStorage.get(id);
    if (!proposal) return new NextResponse('Proposal not found', { status: 404 });

    if (!canEdit(proposal, userId)) {
      return new NextResponse('Forbidden', { status: 403 });
    }

    const current = findSection(proposal, sectionId);
    if (!current) return new NextResponse('Section not found', { status: 404 });

    // Editing freezes the moment a poll is linked — section text is
    // ballot text.
    if (await isProposalFrozen(id)) {
      return new NextResponse(PROPOSAL_FROZEN_MESSAGE, { status: 409 });
    }

    // Lock check: lockedBy another user → 423
    if (current.lockedById && current.lockedById !== userId) {
      return NextResponse.json(
        { error: 'Section is locked', message: 'This section is currently being edited by another user.' },
        { status: 423 }
      );
    }

    if (title !== undefined && (typeof title !== 'string' || title.length > 200)) {
      return new NextResponse('Invalid title', { status: 400 });
    }
    if (content !== undefined && (typeof content !== 'string' || content.length > 100_000)) {
      return new NextResponse('Invalid content', { status: 400 });
    }

    const updatedSection = {
      ...current,
      title: title ?? current.title,
      content: content ?? current.content,
      order: order ?? current.order,
      isLocked: isLocked ?? false,
      lockedById: isLocked ? userId : null,
      lockedAt: isLocked ? new Date().toISOString() : null,
    };
    // proposalStorage.update carries a dominating vector clock — plain
    // puts could lose to a prior revision and return 200 with no effect.
    const updated = await proposalStorage.update(id, {
      sections: (proposal.sections ?? []).map((s: any) => (s.id === sectionId ? updatedSection : s)),
    });
    if (!updated) return new NextResponse('Internal Server Error', { status: 500 });
    await appendProposalRevision(id, proposal, updated, userId);
    return NextResponse.json(updatedSection);
  } catch (error) {
    console.error('Error updating section:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}

// DELETE /api/proposals/[id]/sections/[sectionId] - Delete a section
export const DELETE = serializeProposalMutation(remove);
async function remove(
  request: Request,
  { params }: { params: Promise<{ id: string; sectionId: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return new NextResponse('Unauthorized', { status: 401 });

    const { id, sectionId } = await params;
    const proposal = await proposalStorage.get(id);
    if (!proposal) return new NextResponse('Proposal not found', { status: 404 });

    if (!canEdit(proposal, userId)) {
      return new NextResponse('Forbidden', { status: 403 });
    }
    if ((proposal.sections ?? []).length <= 1) {
      return new NextResponse('Cannot delete the last section of a proposal', { status: 400 });
    }
    if (!findSection(proposal, sectionId)) {
      return new NextResponse('Section not found', { status: 404 });
    }

    if (await isProposalFrozen(id)) {
      return new NextResponse(PROPOSAL_FROZEN_MESSAGE, { status: 409 });
    }

    const updated = await proposalStorage.update(id, {
      sections: proposal.sections.filter((s: any) => s.id !== sectionId),
    });
    if (!updated) return new NextResponse('Internal Server Error', { status: 500 });
    await appendProposalRevision(id, proposal, updated, userId);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    console.error('Error deleting section:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}
