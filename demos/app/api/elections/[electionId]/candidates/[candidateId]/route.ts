import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { electionStorage } from '@/lib/hybrid-storage-election';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { effectiveElectionStatus } from '@/lib/community-election';

// No free-text name: the display name comes from the nominee's account
// profile. Owners edit bio/imageUrl; the election creator approves.
const updateCandidateSchema = z.object({
  bio: z.string().max(2000).optional(),
  imageUrl: z
    .string()
    .url('Invalid URL format')
    .max(2000)
    .refine((u) => u.startsWith('https://'), 'Image URL must use https')
    .optional()
    .or(z.literal('')),
  approved: z.boolean().optional(),
}).strict();

const findCandidate = (election: any, cid: string) =>
  (election?.candidates ?? []).find((c: any) => c.id === cid);

const sanitizeCandidate = (c: any, userId: string | null) => {
  const { userId: candUserId, approvedBy: _a, ...rest } = c;
  return { ...rest, isMine: !!userId && candUserId === userId };
};

// ADR 033: candidate changes are entries (nominee's candidacy, owner's
// approval); the election document itself is never rewritten here.
const putCandidates = async (_election: any, electionId: string, candidates: any[]) => {
  await electionStorage.putCandidates(electionId, candidates);
};

/** Same visibility rules as the election itself (see the collection route). */
const canSeeElection = async (election: any, userId: string | null): Promise<boolean> => {
  const eff = effectiveElectionStatus(election);
  const isMember =
    !!userId &&
    !!(await communityStorage.isMember(election.communityId, userId).catch(() => false));
  if (eff === 'DRAFT') {
    return election.createdBy === userId || isMember;
  }
  if (election.isPublic || election.createdBy === userId) return true;
  return Array.isArray(election.eligibleVoterIds)
    ? election.eligibleVoterIds.includes(userId)
    : isMember;
};

// GET /api/elections/[electionId]/candidates/[candidateId]
export async function GET(
  request: Request,
  { params }: { params: Promise<{ electionId: string; candidateId: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id ?? session?.user?.email ?? null;

    const { electionId, candidateId } = await params;
    const election = await electionStorage.get(electionId);
    if (!election || !(await canSeeElection(election, userId))) {
      return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });
    }
    const candidate = findCandidate(election, candidateId);
    if (!candidate) {
      return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });
    }
    // A pending nomination is visible only to the election creator and
    // the candidate themselves.
    if (!candidate.approved && election.createdBy !== userId && candidate.userId !== userId) {
      return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });
    }
    return NextResponse.json(sanitizeCandidate(candidate, userId));
  } catch (error) {
    console.error('Failed to fetch candidate:', error);
    return NextResponse.json(
      { error: 'Internal server error', details: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}

// PATCH /api/elections/[electionId]/candidates/[candidateId]
// Two distinct permissions: the candidate owner edits their profile
// (name/bio/imageUrl); the election creator approves or withdraws
// approval ({approved}) — and nothing else, unless they are also the
// candidate owner.
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ electionId: string; candidateId: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const validation = updateCandidateSchema.safeParse(body);
    if (!validation.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: validation.error.format() },
        { status: 400 }
      );
    }
    const data = validation.data;

    const { electionId, candidateId } = await params;
    const election = await electionStorage.get(electionId);
    const candidate = findCandidate(election, candidateId);
    if (!candidate) {
      return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });
    }
    // Candidate management freezes when the election is scheduled.
    if (election.status !== 'DRAFT') {
      return NextResponse.json(
        { error: 'Candidate changes are only allowed before scheduling' },
        { status: 400 }
      );
    }

    const isElectionCreator = election.createdBy === session.user.id;
    const isCandidateOwner = candidate.userId === session.user.id;
    if (!isElectionCreator && !isCandidateOwner) {
      return NextResponse.json({ error: 'You are not authorized to update this candidate' }, { status: 403 });
    }
    if ('approved' in data && !isElectionCreator) {
      return NextResponse.json({ error: 'Only the election creator can approve candidates' }, { status: 403 });
    }
    const editsProfile = data.bio !== undefined || data.imageUrl !== undefined;
    if (editsProfile && !isCandidateOwner) {
      return NextResponse.json(
        { error: 'Only the candidate can edit their own profile' },
        { status: 403 }
      );
    }
    // Approving requires both parties to still be community members.
    if (data.approved === true) {
      const [creatorOk, candOk] = await Promise.all([
        communityStorage.isMember(election.communityId, session.user.id).catch(() => false),
        communityStorage.isMember(election.communityId, candidate.userId).catch(() => false),
      ]);
      if (!creatorOk || !candOk) {
        return NextResponse.json(
          { error: 'Approval requires both the creator and candidate to be current members' },
          { status: 403 }
        );
      }
    }

    const updated = {
      ...candidate,
      ...(isCandidateOwner && {
        bio: data.bio ?? candidate.bio,
        imageUrl: data.imageUrl === '' ? null : (data.imageUrl ?? candidate.imageUrl),
      }),
      ...(isElectionCreator && 'approved' in data && {
        approved: data.approved,
        ...(data.approved
          ? { approvedAt: new Date().toISOString(), approvedBy: session.user.id }
          : { approvedAt: null, approvedBy: null }),
      }),
    };
    const candidates = election.candidates.map((c: any) => (c.id === candidateId ? updated : c));
    await putCandidates(election, electionId, candidates);
    const { serverView } = await import('@/lib/records/server-view');
    const { candidateName } = await import('../../../../../../lib/core/records/views');
    const displayName = await candidateName(serverView, candidate.userId ?? candidate.id, candidate.name);
    return NextResponse.json({ ...sanitizeCandidate(updated, session.user.id), name: displayName });
  } catch (error) {
    console.error('Failed to update candidate:', error);
    return NextResponse.json(
      { error: 'Internal server error', details: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}

// DELETE /api/elections/[electionId]/candidates/[candidateId]
// Only the election creator or the candidate themselves may remove a
// nomination, and only while the election is still a draft.
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ electionId: string; candidateId: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { electionId, candidateId } = await params;
    const election = await electionStorage.get(electionId);
    const candidate = findCandidate(election, candidateId);
    if (!candidate) {
      return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });
    }

    const isElectionCreator = election.createdBy === session.user.id;
    const isCandidateOwner = candidate.userId === session.user.id;
    if (!isElectionCreator && !isCandidateOwner) {
      return NextResponse.json({ error: 'You are not authorized to remove this candidate' }, { status: 403 });
    }
    if (election.status !== 'DRAFT') {
      return NextResponse.json(
        { error: 'Candidates can only be removed before the election is scheduled' },
        { status: 400 }
      );
    }

    // candidateApproval cascade → termApprovals die with the candidate
    await putCandidates(
      election, electionId,
      election.candidates.filter((c: any) => c.id !== candidateId)
    );
    return new Response(null, { status: 204 });
  } catch (error) {
    console.error('Failed to delete candidate:', error);
    return NextResponse.json(
      { error: 'Internal server error', details: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
