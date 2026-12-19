import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { proposalStorage } from '@/lib/hybrid-storage-proposal';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { pollStorage } from '@/lib/hybrid-storage-poll-vote';
import { canAccessProposal, roleOf } from '@/lib/proposal-collaborators';

export const FROZEN_MESSAGE = 'This proposal is frozen because voting has opened.';

export type AttachmentAccess =
  | { ok: true; userId: string; userName: string | null; proposal: any }
  | { ok: false; response: NextResponse };

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;

/**
 * Who may read proposal attachments: the author, any collaborator, or a
 * current member of the linked community (same rule as reading the
 * proposal itself). Writers are only author/admin/editor.
 */
export async function checkAttachmentAccess(
  proposalId: string,
  write: boolean
): Promise<AttachmentAccess> {
  const session = await getServerSession(authOptions);
  const userId = userKey(session);
  if (!userId) return { ok: false, response: new NextResponse('Unauthorized', { status: 401 }) };

  const proposal = await proposalStorage.get(proposalId);
  if (!proposal) return { ok: false, response: new NextResponse('Proposal not found', { status: 404 }) };

  const role = roleOf(proposal, userId);
  const userName = session?.user?.name ?? null;
  const canWrite = role === 'author' || role === 'admin' || role === 'editor';
  if (write) {
    if (!canWrite) return { ok: false, response: new NextResponse('Forbidden', { status: 403 }) };
    return { ok: true, userId, userName, proposal };
  }

  // Reading matches the proposal rule (any collaborator record incl.
  // a pending invite, or a community member); writing needs an
  // accepted role — pending/declined/revoked grant nothing.
  if (!canAccessProposal(proposal, userId)) {
    const memberAccess = proposal.communityId
      ? await communityStorage.isMember(proposal.communityId, userId)
      : false;
    if (!memberAccess) return { ok: false, response: new NextResponse('Forbidden', { status: 403 }) };
  }
  return { ok: true, userId, userName, proposal };
}

/** Attachments freeze with the proposal text once a vote exists. */
export async function assertProposalNotFrozen(proposalId: string): Promise<NextResponse | null> {
  const polls = await pollStorage.getAll().catch(() => [] as any[]);
  if ((polls as any[]).some((p) => p.proposalId === proposalId)) {
    return new NextResponse(FROZEN_MESSAGE, { status: 409 });
  }
  return null;
}
