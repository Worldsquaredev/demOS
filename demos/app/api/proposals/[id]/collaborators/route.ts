import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { proposalStorage, serializeProposalMutation } from '@/lib/hybrid-storage-proposal';
import { prisma } from '@/lib/prisma';
import { writeRecord, RecordRejected } from '@/lib/records/write';
import { collaboratorsOf, withEntries } from '@/lib/records/entries';
import { serverView } from '@/lib/records/server-view';
import {
  COLLABORATOR_ROLES,
  PROPOSAL_FROZEN_MESSAGE,
  collaboratorStatus,
  canAccessProposal,
  isProposalFrozen,
  roleOf,
} from '@/lib/proposal-collaborators';
import { v4 as uuidv4 } from 'uuid';

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;

// GET /api/proposals/[id]/collaborators - List collaborators.
// Author and anyone holding a collaborator record may read the list —
// including a pending invitee, who needs it to see their own invite.
export async function GET(
  request: Request,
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
    if (!canAccessProposal(proposal, userId)) return new NextResponse('Forbidden', { status: 403 });

    return NextResponse.json(proposal.collaborators ?? []);
  } catch (error) {
    console.error('Error fetching collaborators:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}

// POST /api/proposals/[id]/collaborators - Invite a collaborator.
// Body: { userId, role } — userId is an account DID. The target must be
// an existing account; the invite is recorded as pending — nothing is
// "delivered", the invitee sees it when they open the proposal.
export const POST = serializeProposalMutation(post);
async function post(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return new NextResponse('Unauthorized', { status: 401 });

    const body = await request.json().catch(() => ({}));
    const { userId: targetUserId, role = 'viewer' } = body ?? {};
    if (!COLLABORATOR_ROLES.includes(role)) {
      return new NextResponse('Invalid role', { status: 400 });
    }
    if (typeof targetUserId !== 'string' || !targetUserId) {
      return new NextResponse('userId is required', { status: 400 });
    }

    const { id } = await params;
    const stored = await proposalStorage.get(id);
    if (!stored) return new NextResponse('Proposal not found', { status: 404 });
    const proposal = await withEntries(stored);

    const callerRole = roleOf(proposal, userId);
    if (callerRole !== 'author' && callerRole !== 'admin') {
      return new NextResponse('Only the author or an admin can invite collaborators', { status: 403 });
    }

    if (await isProposalFrozen(id)) {
      return new NextResponse(PROPOSAL_FROZEN_MESSAGE, { status: 409 });
    }

    // The invitee must be a real account — resolve the account DID
    // against the user store.
    const target: any = await prisma.user
      .findUnique({ where: { id: targetUserId } })
      .catch(() => null);
    if (!target?.id) {
      return new NextResponse('User not found', { status: 404 });
    }
    if (target.id === proposal.authorId) {
      return new NextResponse('The author is already the proposal owner', { status: 400 });
    }
    if (target.id === userId) {
      return new NextResponse('You cannot invite yourself', { status: 400 });
    }

    const existing = (proposal.collaborators ?? []).find((c: any) => c.userId === target.id);
    const now = new Date().toISOString();
    const prior = collaboratorStatus(existing);
    if (existing && (prior === 'pending' || prior === 'accepted')) {
      return new NextResponse('This user has already been invited', { status: 400 });
    }
    // declined/revoked may be re-invited — a new entry version.
    const prev = await serverView.head('collaboration', `${id}|${target.id}`);
    try {
      await writeRecord({
        type: 'collaboration', id: `${id}|${target.id}`, proposalId: id,
        collaboratorId: target.id, role, status: 'invited',
      }, { previousCid: prev?.cid });
    } catch (e) {
      if (e instanceof RecordRejected) return new NextResponse(e.reason, { status: 403 });
      throw e;
    }
    const collaborator = {
      id: `${id}|${target.id}`, userId: target.id, name: target.name ?? null,
      role, status: 'pending', invitedById: userId, invitedAt: now, acceptedAt: null,
    };
    return NextResponse.json(collaborator, { status: existing ? 200 : 201 });
  } catch (error) {
    console.error('Error adding collaborator:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}