import { NextResponse } from 'next/server';
import { writeRecord, RecordRejected } from '@/lib/records/write';
import { withEntries, collaboratorsOf } from '@/lib/records/entries';
import { serverView } from '@/lib/records/server-view';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { proposalStorage, serializeProposalMutation } from '@/lib/hybrid-storage-proposal';
import {
  COLLABORATOR_ROLES,
  PROPOSAL_FROZEN_MESSAGE,
  collaboratorStatus,
  findCollaborator,
  isProposalFrozen,
  roleOf,
} from '@/lib/proposal-collaborators';

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;
const isManager = (role: string | null) => role === 'author' || role === 'admin';

// PATCH /api/proposals/[id]/collaborators/[collaboratorId]
// Body: { role? , status? }.
//  - status 'accepted' | 'declined': the invitee answering their own
//    pending invitation — nobody else can.
//  - status 'revoked': author/admin only.
//  - role: author/admin only; nobody may change their own role, and the
//    last admin cannot be demoted.
export const PATCH = serializeProposalMutation(patch);
async function patch(
  request: Request,
  { params }: { params: Promise<{ id: string; collaboratorId: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return new NextResponse('Unauthorized', { status: 401 });

    const body = await request.json().catch(() => ({}));
    const { role, status } = body ?? {};
    if (role !== undefined && !COLLABORATOR_ROLES.includes(role)) {
      return new NextResponse('Invalid role', { status: 400 });
    }
    if (status !== undefined && !['accepted', 'declined', 'revoked'].includes(status)) {
      return new NextResponse('Invalid status', { status: 400 });
    }
    if (role === undefined && status === undefined) {
      return new NextResponse('Nothing to update', { status: 400 });
    }
    if (role !== undefined && status !== undefined) {
      return new NextResponse('Change the role and respond to an invitation in separate requests', { status: 400 });
    }

    const { id, collaboratorId } = await params;
    const storedP = await proposalStorage.get(id);
    if (!storedP) return new NextResponse('Proposal not found', { status: 404 });
    const proposal = await withEntries(storedP);
    // The owner is never a collaborator — immovable by definition.
    if (collaboratorId === proposal.authorId) {
      return new NextResponse("The author's access cannot be changed", { status: 400 });
    }
    const target = findCollaborator(proposal, collaboratorId);
    if (!target) return new NextResponse('Collaborator not found', { status: 404 });

    if (await isProposalFrozen(id)) {
      return new NextResponse(PROPOSAL_FROZEN_MESSAGE, { status: 409 });
    }

    const callerRole = roleOf(proposal, userId);
    const isSelf = target.userId === userId;
    const updates: Record<string, any> = {};

    if (status !== undefined) {
      if (status === 'accepted' || status === 'declined') {
        // Only the invitee answers their own pending invitation.
        if (!isSelf || collaboratorStatus(target) !== 'pending') {
          return new NextResponse('Only the invited user can respond to their invitation', { status: 403 });
        }
        updates.status = status;
        if (status === 'accepted') updates.acceptedAt = new Date().toISOString();
      } else {
        // 'revoked' — author/admin only, and the author record is immovable.
        if (!isManager(callerRole)) {
          return new NextResponse('Only the author or an admin can revoke collaborators', { status: 403 });
        }
        if (target.userId === proposal.authorId) {
          return new NextResponse('The author cannot be removed as a collaborator', { status: 400 });
        }
        updates.status = 'revoked';
        updates.revokedAt = new Date().toISOString();
        updates.revokedById = userId;
      }
    }

    if (role !== undefined) {
      if (!isManager(callerRole)) {
        return new NextResponse('Only the author or an admin can change roles', { status: 403 });
      }
      if (isSelf) {
        return new NextResponse('You cannot change your own role', { status: 400 });
      }
      if (target.userId === proposal.authorId) {
        return new NextResponse("The author's role cannot be changed", { status: 400 });
      }
      // Never strand the proposal without an admin: demoting the last
      // accepted admin record is blocked (the author's own record may
      // be the one holding it — author rights come from authorId, but
      // the record still counts).
      const otherAdmins = (proposal.collaborators ?? []).filter(
        (c: any) => c !== target && c.role === 'admin' && collaboratorStatus(c) === 'accepted'
      );
      if (target.role === 'admin' && role !== 'admin' && otherAdmins.length === 0) {
        return new NextResponse('The last admin cannot be demoted', { status: 400 });
      }
      updates.role = role;
    }

    // Entry-model write: a new version of proposalId|collaboratorId.
    let entry = await serverView.head('collaboration', `${id}|${target.userId}`);
    const statusMap: Record<string, string> = {
      accepted: 'accepted', declined: 'declined', revoked: 'revoked',
    };
    try {
      if (role !== undefined) {
        if (role === target.role) return NextResponse.json(target);
        if (!entry || !['declined', 'revoked'].includes(entry.data.status)) {
          entry = await writeRecord({
            type: 'collaboration', id: `${id}|${target.userId}`, proposalId: id,
            collaboratorId: target.userId, role: target.role, status: 'revoked',
          }, { previousCid: entry?.cid });
        }
        await writeRecord({
          type: 'collaboration', id: `${id}|${target.userId}`, proposalId: id,
          collaboratorId: target.userId, role, status: 'invited',
        }, { previousCid: entry?.cid });
        return NextResponse.json({ ...target, role, status: 'pending', acceptedAt: null,
          invitedById: userId, invitedAt: new Date().toISOString() });
      }
      await writeRecord({
        type: 'collaboration', id: `${id}|${target.userId}`, proposalId: id,
        collaboratorId: target.userId,
        role: updates.role ?? target.role,
        status: updates.status ? statusMap[updates.status] : 'accepted',
      }, { previousCid: entry?.cid });
    } catch (e) {
      if (e instanceof RecordRejected) return new NextResponse(e.reason, { status: 403 });
      throw e;
    }
    return NextResponse.json({ ...target, ...updates });
  } catch (error) {
    console.error('Error updating collaborator:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}

// DELETE /api/proposals/[id]/collaborators/[collaboratorId] — revoke a
// collaborator (author/admin). Writes a 'revoked' collaboration version.
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string; collaboratorId: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return new NextResponse('Unauthorized', { status: 401 });

    const { id, collaboratorId } = await params;
    const storedP = await proposalStorage.get(id);
    if (!storedP) return new NextResponse('Proposal not found', { status: 404 });
    const proposal = await withEntries(storedP);
    // The owner is never a collaborator — immovable by definition.
    if (collaboratorId === proposal.authorId) {
      return new NextResponse("The author's access cannot be changed", { status: 400 });
    }
    const target = findCollaborator(proposal, collaboratorId);
    if (!target) return new NextResponse('Collaborator not found', { status: 404 });

    if (await isProposalFrozen(id)) {
      return new NextResponse(PROPOSAL_FROZEN_MESSAGE, { status: 409 });
    }
    const callerRole = roleOf(proposal, userId);
    if (callerRole !== 'author' && callerRole !== 'admin') {
      return new NextResponse('Only the author or an admin can revoke collaborators', { status: 403 });
    }
    if (target.userId === proposal.authorId) {
      return new NextResponse('The author cannot be removed as a collaborator', { status: 400 });
    }
    // The last accepted admin can't be removed — someone must stay
    // able to manage collaborators.
    if (target.role === 'admin') {
      const admins = (proposal.collaborators ?? []).filter(
        (c: any) => c.role === 'admin' && c.status === 'accepted');
      if (admins.length === 1 && (admins[0].userId ?? admins[0].id) === target.userId) {
        return new NextResponse('You cannot remove the last admin', { status: 400 });
      }
    }
    const entry = await serverView.head('collaboration', `${id}|${target.userId}`);
    try {
      await writeRecord({
        type: 'collaboration', id: `${id}|${target.userId}`, proposalId: id,
        collaboratorId: target.userId, role: target.role, status: 'revoked',
      }, { previousCid: entry?.cid });
    } catch (e) {
      if (e instanceof RecordRejected) return new NextResponse(e.reason, { status: 403 });
      throw e;
    }
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    console.error('Error removing collaborator:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}
