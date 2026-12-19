import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { electionStorage, electionVoteQuery } from '@/lib/hybrid-storage-election';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { canViewElection } from '@/lib/election-visibility';
import { electionTerms, candidateName } from '../../../../../lib/core/records/views';
import { v4 as uuidv4 } from 'uuid';

// No free-text name: a candidate's display name always comes from the
// nominee's account profile (shared candidateName on read).
const createCandidateSchema = z.object({
  bio: z.string().max(2000).optional(),
  imageUrl: z.string().url().max(2000).optional(),
}).strict();

const sanitizeCandidate = (c: any, userId: string | null) => {
  const { userId: candUserId, approvedBy: _a, ...rest } = c;
  return { ...rest, isMine: candUserId === userId };
};

// GET /api/elections/[electionId]/candidates - Get all candidates for an election
export async function GET(
  request: Request,
  { params }: { params: Promise<{ electionId: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id ?? session?.user?.email ?? null;

    const { electionId } = await params;
    const election = await electionStorage.get(electionId);
    if (!election) {
      return NextResponse.json({ error: 'Election not found' }, { status: 404 });
    }

    // Same visibility as the election itself (lib/election-visibility).
    const isMember = !!userId && !!(await communityStorage.isMember(election.communityId, userId).catch(() => false));
    if (!(await canViewElection(election, userId, async () => isMember))) {
      return NextResponse.json({ error: 'Election not found' }, { status: 404 });
    }

    // Pending candidates are the creator's review queue; an owner may
    // also see their own pending nomination.
    let candidates = (election.candidates ?? []);
    if (election.createdBy !== userId) {
      candidates = candidates.filter((c: any) => c.approved || c.userId === userId);
    }
    candidates = [...candidates].sort((a: any, b: any) => (a.name ?? '').localeCompare(b.name ?? ''));

    // No live per-candidate tallies — results are computed at close.
    return NextResponse.json(candidates.map((c: any) => sanitizeCandidate(c, userId)));
  } catch (error) {
    console.error('Failed to fetch candidates:', error);
    return NextResponse.json(
      { error: 'Internal server error', details: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}

// POST /api/elections/[electionId]/candidates - Nominate a candidate for an election
export async function POST(
  request: Request,
  { params }: { params: Promise<{ electionId: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { electionId } = await params;
    const election = await electionStorage.get(electionId);
    if (!election) {
      return NextResponse.json({ error: 'Election not found' }, { status: 404 });
    }
    if (election.status !== 'DRAFT') {
      return NextResponse.json(
        { error: 'This election is not accepting nominations at this time' },
        { status: 400 }
      );
    }
    // Nominations are self-nominations by current community members only.
    const member = await communityStorage.isMember(election.communityId, session.user.id).catch(() => false);
    if (!member) {
      return NextResponse.json({ error: 'Only community members can be candidates' }, { status: 403 });
    }
    if ((election.candidates ?? []).some((c: any) => c.userId === session.user.id)) {
      return NextResponse.json(
        { error: 'You are already a candidate in this election' },
        { status: 400 }
      );
    }

    const body = await request.json();
    const validation = createCandidateSchema.safeParse(body);
    if (!validation.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: validation.error.format() },
        { status: 400 }
      );
    }

    const data = validation.data;
    // Terms are the canonical string list (0.1.5 object terms normalize
    // to their content) — the first term is the approval target.
    const latestTerm = electionTerms(election.terms)[0];

    // candidateApproval records → embedded termApprovals on the candidate
    // ADR 033: the candidate id is the nominee's account id (one candidacy
    // entry per account per election).
    const candidate = {
      id: session.user.id,
      electionId,
      userId: session.user.id,
      bio: data.bio,
      imageUrl: data.imageUrl,
      approved: false,
      termApprovals: latestTerm ? [{ termId: latestTerm, approved: false }] : [],
      createdAt: new Date().toISOString(),
    };

    // Written as the nominee's own candidacy entry — the election document
    // (owned by its creator) is not rewritten.
    try {
      await electionStorage.putCandidates(electionId, [...(election.candidates ?? []), candidate]);
    } catch (e: any) {
      if (e?.name === 'RecordRejected') {
        return NextResponse.json({ error: e.reason ?? 'rejected' }, { status: 403 });
      }
      throw e;
    }
    const { serverView } = await import('@/lib/records/server-view');
    const displayName = await candidateName(serverView, session.user.id);
    return NextResponse.json({ ...sanitizeCandidate(candidate, session.user.id), name: displayName }, { status: 201 });
  } catch (error) {
    console.error('Failed to create candidate:', error);
    return NextResponse.json(
      { error: 'Internal server error', details: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
