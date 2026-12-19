import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { proposalStorage, proposalVersionStorage } from '@/lib/hybrid-storage-proposal';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { v4 as uuidv4 } from 'uuid';

import { canAccessProposal, roleOf } from '@/lib/proposal-collaborators';

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;

// GET /api/proposals/[id]/versions - List all versions of a proposal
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
    // Same read access as the proposal itself: author, accepted or
    // pending collaborator (read-only preview), or a member of the
    // linked community. Declined/revoked records grant nothing.
    if (!canAccessProposal(proposal, userId)) {
      const memberAccess = proposal.communityId
        ? await communityStorage.isMember(proposal.communityId, userId)
        : false;
      if (!memberAccess) return new NextResponse('Forbidden', { status: 403 });
    }

    const versions = await proposalVersionStorage.getAll(id);
    return NextResponse.json(versions);
  } catch (error) {
    console.error('Error fetching versions:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}

// POST /api/proposals/[id]/versions - Snapshot the current proposal as a new version
export async function POST(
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

    const role = roleOf(proposal, userId);
    if (!role || (role !== 'author' && role !== 'admin' && role !== 'editor')) {
      return new NextResponse('Forbidden', { status: 403 });
    }

    // Sections used to be a separate table snapshotted via $transaction;
    // they already live inside the proposal object, so a version is a
    // single self-contained SignedObject — including each section's
    // attachment metadata, or a restore would silently drop files.
    const existing = await proposalVersionStorage.getAll(id);
    const version = {
      id: uuidv4(),
      proposalId: id,
      version: (existing[0]?.version ?? 0) + 1,
      title: proposal.title,
      description: proposal.description ?? '',
      content: proposal.content ?? {},
      sections: (proposal.sections ?? []).map((s: any) => ({
        id: s.id, title: s.title, content: s.content, order: s.order,
        attachments: s.attachments ?? [],
      })),
      authorId: userId,
      createdAt: new Date().toISOString(),
    };

    await proposalVersionStorage.put(version.id, version);
    return NextResponse.json(version, { status: 201 });
  } catch (error) {
    console.error('Error creating version:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}
