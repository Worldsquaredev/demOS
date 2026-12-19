import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { electionStorage, electionVoteQuery } from '@/lib/hybrid-storage-election';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { effectiveElectionStatus } from '@/lib/community-election';
import { electionTerms } from '../../../../lib/core/records/views';
import { canViewElection } from '@/lib/election-visibility';
import { countedBallotCount } from '@/lib/election-results';

// GET /api/elections/[electionId] - Get a specific election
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

    const eff = effectiveElectionStatus(election);
    const community = election.communityId
      ? await communityStorage.get(election.communityId).catch(() => null)
      : null;
    const isMember = !!userId && !!community?.memberIds?.includes(userId);

    // Same visibility as the list endpoint: drafts are workspace-only;
    // private votes only for creator / snapshotted voter / (legacy)
    // current member. Invisible elections are indistinguishable from
    // missing ones.
    if (!(await canViewElection(election, userId, async () => isMember))) {
      return NextResponse.json({ error: 'Election not found' }, { status: 404 });
    }

    const isCreator = election.createdBy === userId;
    // Creators see pending candidates too; everyone else sees approved.
    // userId and approvedBy never leave the server.
    const candidates = (election.candidates ?? [])
      .filter((c: any) => c.approved || isCreator)
      .sort((a: any, b: any) => (a.name ?? '').localeCompare(b.name ?? ''))
      .map(({ userId: candUserId, approvedBy: _a, ...c }: any) => ({
        ...c,
        isMine: candUserId === userId,
      }));
    // Canonical terms are the string list; 0.1.5 records carry
    // {id, content, version} objects — normalize on the way out.
    const terms = electionTerms(election.terms);
    // "Ballots cast" is the counted count — anonymous elections hold no
    // election-ballot records, so the raw count would read 0.
    const voteCount = await countedBallotCount(election);
    const alreadyCandidate = !!userId && (election.candidates ?? []).some((c: any) => c.userId === userId);
    const viewerEligible = Array.isArray(election.eligibleVoterIds)
      ? !!userId && election.eligibleVoterIds.includes(userId)
      : isMember;

    const { eligibleVoterIds: _e, cid: _c, vectorClock: _v, timestamp: _t, statusHistory: _h, ...rest } = election;
    return NextResponse.json({
      ...rest,
      status: eff,
      candidates,
      terms,
      // Lifecycle audit trail is internal — strip the actor id from
      // every entry before it leaves the server.
      ...(Array.isArray(election.statusHistory)
        ? { statusHistory: election.statusHistory.map(({ by: _b, ...h }: any) => h) }
        : {}),
      _count: { votes: voteCount },
      canManage: isCreator,
      canNominate: !!userId && isMember && election.status === 'DRAFT' && !alreadyCandidate,
      viewerEligible,
      eligibleVoterCount: election.eligibleVoterCount ?? (community?.memberIds?.length ?? null),
    });
  } catch (error) {
    console.error('Failed to fetch election:', error);
    return NextResponse.json(
      { error: 'Internal server error', details: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}

// PATCH /api/elections/[electionId] - Update an election
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ electionId: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const schema = z.object({
      title: z.string().min(3).max(100).optional(),
      description: z.string().min(10).max(5000).optional(),
      electionType: z.enum(['FIRST_PAST_THE_POST', 'MAJORITY', 'RANKED_CHOICE']).optional(),
      startDate: z.string().datetime().optional(),
      endDate: z.string().datetime().optional(),
      isPublic: z.boolean().optional(),
      isAnonymous: z.boolean().optional(),
      terms: z.array(z.string().min(1).max(1000)).min(1).max(20).optional(),
    }).strict();
    const validation = schema.safeParse(body);
    if (!validation.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: validation.error.format() },
        { status: 400 }
      );
    }

    const data = validation.data;
    const now = new Date();

    const { electionId } = await params;
    const existing = await electionStorage.get(electionId);
    if (!existing) {
      return NextResponse.json({ error: 'Election not found' }, { status: 404 });
    }
    if (existing.createdBy !== (session.user.id ?? session.user.email)) {
      return NextResponse.json({ error: 'You can only update elections you created' }, { status: 403 });
    }

    // All edits freeze once scheduled — only DRAFT elections change.
    if (existing.status !== 'DRAFT') {
      return NextResponse.json(
        { error: 'Cannot update an election after it has been scheduled' },
        { status: 400 }
      );
    }

    // Date edits validate the EFFECTIVE window — a partial PATCH must
    // not be able to persist end-before-start or a window already past.
    if (data.startDate || data.endDate) {
      const effectiveStart = new Date(data.startDate ?? existing.startDate);
      const effectiveEnd = new Date(data.endDate ?? existing.endDate);
      if (effectiveStart <= now) {
        return NextResponse.json({ error: 'Start date must be in the future' }, { status: 400 });
      }
      if (effectiveEnd <= effectiveStart) {
        return NextResponse.json({ error: 'End date must be after start date' }, { status: 400 });
      }
    }

    const { cid, ...stored } = existing;
    const updated = {
      ...stored,
      ...data,
      ...(data.startDate && { startDate: new Date(data.startDate).toISOString() }),
      ...(data.endDate && { endDate: new Date(data.endDate).toISOString() }),
      updatedAt: now.toISOString(),
    };
    await electionStorage.put(electionId, updated);
    return NextResponse.json(updated);
  } catch (error) {
    console.error('Failed to update election:', error);
    return NextResponse.json(
      { error: 'Internal server error', details: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}

// DELETE /api/elections/[electionId] - Delete an election
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ electionId: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { electionId } = await params;
    const existing = await electionStorage.get(electionId);
    if (!existing) {
      return NextResponse.json({ error: 'Election not found' }, { status: 404 });
    }
    if (existing.createdBy !== session.user.id) {
      return NextResponse.json({ error: 'You can only delete elections you created' }, { status: 403 });
    }
    if (!['DRAFT', 'CANCELLED'].includes(existing.status)) {
      return NextResponse.json(
        { error: 'Cannot delete an election that is not in DRAFT or CANCELLED state' },
        { status: 400 }
      );
    }

    // Cascade: terms/candidates are embedded; votes are separate objects.
    await electionVoteQuery.deleteAll(electionId);
    await electionStorage.delete(electionId);
    return new Response(null, { status: 204 });
  } catch (error) {
    console.error('Failed to delete election:', error);
    return NextResponse.json(
      { error: 'Internal server error', details: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
