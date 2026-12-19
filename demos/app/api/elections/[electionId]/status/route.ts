import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { electionStorage } from '@/lib/hybrid-storage-election';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { effectiveElectionStatus } from '@/lib/community-election';

// Creator-coordinated lifecycle. Only the creator may move an election:
// DRAFT → SCHEDULED snapshots the electorate and approved candidates so
// they can never change mid-vote; DRAFT/SCHEDULED → CANCELLED before the
// end; COMPLETED is derived by time but may be recorded explicitly.
const ALLOWED = ['SCHEDULED', 'CANCELLED', 'COMPLETED'] as const;

const sanitize = (e: any) => {
  const { eligibleVoterIds: _e, cid: _c, vectorClock: _v, timestamp: _t, statusHistory: _h, ...rest } = e;
  return {
    ...rest,
    status: effectiveElectionStatus(e),
    candidates: (rest.candidates ?? []).map(({ userId: _u, approvedBy: _a, ...c }: any) => c),
    ...(Array.isArray(e.statusHistory)
      ? { statusHistory: e.statusHistory.map(({ by: _b, ...h }: any) => h) }
      : {}),
  };
};

export async function PATCH(request: Request, { params }: { params: Promise<{ electionId: string }> }) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id ?? session?.user?.email;
    if (!userId) {
      return NextResponse.json({ message: 'You must be logged in to update the election status' }, { status: 401 });
    }

    const { status } = await request.json();
    if (!ALLOWED.includes(status)) {
      return NextResponse.json({ message: 'Invalid status value' }, { status: 400 });
    }

    const { electionId } = await params;
    const election = await electionStorage.get(electionId);
    if (!election) {
      return NextResponse.json({ message: 'Election not found' }, { status: 404 });
    }
    if (election.createdBy !== userId) {
      return NextResponse.json({ message: 'Only the creator can change election status' }, { status: 403 });
    }
    if (election.status === 'COMPLETED' || election.status === 'CANCELLED') {
      return NextResponse.json({ message: 'This election is finished' }, { status: 400 });
    }

    const now = Date.now();
    const community = election.communityId
      ? await communityStorage.get(election.communityId).catch(() => null)
      : null;

    if (status === 'CANCELLED') {
      if (!['DRAFT', 'SCHEDULED', 'IN_PROGRESS', 'PENDING_APPROVAL'].includes(election.status)) {
        return NextResponse.json({ message: `Cannot cancel from ${election.status}` }, { status: 400 });
      }
      if (election.endDate && now >= new Date(election.endDate).getTime()) {
        return NextResponse.json({ message: 'Voting has already ended' }, { status: 400 });
      }
      const updated = { ...election, status: 'CANCELLED', updatedAt: new Date().toISOString() };
      await electionStorage.put(electionId, updated);
      return NextResponse.json(sanitize(updated));
    }

    if (status === 'COMPLETED') {
      if (!election.endDate || now < new Date(election.endDate).getTime()) {
        return NextResponse.json({ message: 'Voting has not ended yet' }, { status: 400 });
      }
      const updated = { ...election, status: 'COMPLETED', updatedAt: new Date().toISOString() };
      await electionStorage.put(electionId, updated);
      return NextResponse.json(sanitize(updated));
    }

    // DRAFT -> SCHEDULED: snapshot the electorate and the approved
    // candidate set. From here the ballot and voter list are immutable.
    if (election.status !== 'DRAFT') {
      return NextResponse.json(
        { message: `Cannot schedule from ${election.status}` },
        { status: 400 }
      );
    }
    if (!community) {
      return NextResponse.json({ message: 'Community not found' }, { status: 404 });
    }
    if (!community.memberIds?.includes(userId)) {
      return NextResponse.json({ message: 'You are no longer a member of this community' }, { status: 403 });
    }
    const start = new Date(election.startDate).getTime();
    const end = new Date(election.endDate).getTime();
    if (!Number.isFinite(start) || start <= now) {
      return NextResponse.json({ message: 'Start date must be in the future' }, { status: 400 });
    }
    if (!Number.isFinite(end) || end <= start) {
      return NextResponse.json({ message: 'End date must be after start date' }, { status: 400 });
    }

    const approved = (election.candidates ?? []).filter((c: any) => c.approved);
    const memberSet = new Set(community.memberIds);
    const eligibleCandidates = approved.filter(
      (c: any) => typeof c.userId === 'string' && memberSet.has(c.userId)
    );
    const uniqueCandidateUserIds = new Set(eligibleCandidates.map((c: any) => c.userId));
    if (eligibleCandidates.length < 2 || uniqueCandidateUserIds.size !== eligibleCandidates.length) {
      return NextResponse.json(
        { message: 'Scheduling needs at least two approved candidates who are current community members' },
        { status: 400 }
      );
    }

    const scheduled = {
      ...election,
      status: 'SCHEDULED',
      nominationOpen: false,
      eligibleVoterIds: [...memberSet],
      eligibleVoterCount: memberSet.size,
      candidateSnapshotIds: eligibleCandidates.map((c: any) => c.id),
      candidates: (election.candidates ?? []).map((c: any) => ({ ...c })),
      scheduledAt: new Date().toISOString(),
      statusHistory: [
        ...(election.statusHistory ?? []),
        { from: 'DRAFT', to: 'SCHEDULED', by: userId, at: new Date().toISOString() },
      ],
      updatedAt: new Date().toISOString(),
    };
    await electionStorage.put(electionId, scheduled);
    return NextResponse.json(sanitize(scheduled));
  } catch (error) {
    console.error('Failed to update election status:', error);
    return NextResponse.json({ message: 'Internal server error' }, { status: 500 });
  }
}
