import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { electionStorage } from '@/lib/hybrid-storage-election';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { effectiveElectionStatus, SUPPORTED_COMMUNITY_ELECTION_TYPES } from '@/lib/community-election';
import { electionTerms } from '../../../lib/core/records/views';
import { countedBallotCount } from '@/lib/election-results';
import { canViewElection } from '@/lib/election-visibility';
import { anonymousAllowed } from '@/lib/voting/anon-flag';
import { v4 as uuidv4 } from 'uuid';

const createElectionSchema = z.object({
  title: z.string().min(3).max(100),
  description: z.string().min(10).max(5000),
  type: z.enum(SUPPORTED_COMMUNITY_ELECTION_TYPES as [string, ...string[]]),
  startDate: z.string().datetime(),
  endDate: z.string().datetime(),
  isPublic: z.boolean().default(true),
  isAnonymous: z.boolean().default(true),
  terms: z.array(z.string().min(1).max(1000)).min(1).max(20),
  communityId: z.string().min(1),
}).strict();

/** Public election shape: never electorate ids, candidate userIds,
    pending nomination details (creator-only, same as the detail route),
    or the actor ids inside the status history. */
const sanitizeElection = (e: any, userId: string | null, now: number) => {
  const { eligibleVoterIds: _e, cid: _c, vectorClock: _v, timestamp: _t, statusHistory: _h, ...rest } = e;
  const isCreator = !!userId && e.createdBy === userId;
  return {
    ...rest,
    status: effectiveElectionStatus(e, now),
    // Canonical terms are the string list; 0.1.5 records carry
    // {id, content, version} objects — normalize on the way out.
    terms: electionTerms(e.terms),
    ...(Array.isArray(e.statusHistory)
      ? { statusHistory: e.statusHistory.map(({ by: _b, ...h }: any) => h) }
      : {}),
    candidates: (e.candidates ?? [])
      .filter((c: any) => c.approved || isCreator)
      .map(({ userId: _u, approvedBy: _a, ...c }: any) => ({
        ...c,
        isMine: !!userId && (e.candidates ?? []).find((x: any) => x.id === c.id)?.userId === userId,
      })),
  };
};

// GET /api/elections - List elections the caller may see
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const type = searchParams.get('type');
    const search = (searchParams.get('search') ?? '').toLowerCase();
    const parsedPage = parseInt(searchParams.get('page') || '1');
    const parsedLimit = parseInt(searchParams.get('limit') || '10');
    const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
    const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(50, parsedLimit) : 10;

    const session = await getServerSession(authOptions);
    const userId = session?.user?.id ?? session?.user?.email ?? null;
    const now = Date.now();

    // One visibility rule everywhere (lib/election-visibility): drafts
    // for creator/community members, public for all, private non-draft
    // for creator / snapshotted electorate / legacy members.
    const membershipCache = new Map<string, Promise<boolean>>();
    const isCommunityMember = (communityId: string) => {
      if (!membershipCache.has(communityId)) {
        membershipCache.set(
          communityId,
          userId
            ? communityStorage.isMember(communityId, userId).catch(() => false)
            : Promise.resolve(false)
        );
      }
      return membershipCache.get(communityId)!;
    };

    let elections = await electionStorage.getAll();
    const visible: any[] = [];
    for (const e of elections) {
      if (await canViewElection(e, userId, isCommunityMember, now)) visible.push(e);
    }
    elections = visible;

    if (status) elections = elections.filter((e: any) => effectiveElectionStatus(e, now) === status);
    if (type) elections = elections.filter((e: any) => e.electionType === type);
    if (search) elections = elections.filter((e: any) => `${e.title} ${e.description ?? ''}`.toLowerCase().includes(search));
    elections.sort((a: any, b: any) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime());

    const total = elections.length;
    const pageElections = elections.slice((page - 1) * limit, page * limit);
    // The card's "Votes" is the counted count — anonymous elections hold
    // no election-ballot records, so the raw count would read 0.
    const counts = await Promise.all(pageElections.map((e: any) => countedBallotCount(e).catch(() => 0)));
    const items = pageElections.map((e: any, i: number) => ({
      ...sanitizeElection(e, userId, now),
      _count: { candidates: (e.candidates ?? []).length, votes: counts[i] },
    }));

    return NextResponse.json({ items, total, page, limit, hasMore: page * limit < total });
  } catch (error) {
    console.error('Failed to fetch elections:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// POST /api/elections - Create a community election draft
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id ?? session?.user?.email;
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const validation = createElectionSchema.safeParse(body);
    if (!validation.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: validation.error.format() },
        { status: 400 }
      );
    }

    const data = validation.data;
    const now = new Date();
    const startDate = new Date(data.startDate);
    const endDate = new Date(data.endDate);
    if (startDate <= now) {
      return NextResponse.json({ error: 'Start date must be in the future' }, { status: 400 });
    }
    if (endDate <= startDate) {
      return NextResponse.json({ error: 'End date must be after start date' }, { status: 400 });
    }

    const community = await communityStorage.get(data.communityId);
    if (!community) {
      return NextResponse.json({ error: 'Community not found' }, { status: 404 });
    }
    if (!community.memberIds?.includes(userId) && data.communityId !== 'global') {
      return NextResponse.json(
        { error: 'Only community members can create elections here' },
        { status: 403 }
      );
    }

    const election = {
      id: uuidv4(),
      type: 'election',
      title: data.title,
      description: data.description,
      electionType: data.type,
      status: 'DRAFT',
      startDate: startDate.toISOString(),
      endDate: endDate.toISOString(),
      isPublic: data.isPublic,
      // M4b (ADR 037): user-facing elections are always anonymous; the
      // client value applies only via the test hatch.
      isAnonymous: anonymousAllowed() ? data.isAnonymous : true,
      anonymous: anonymousAllowed() ? data.isAnonymous : true,
      ...(anonymousAllowed() ? data.isAnonymous : true) ? { finality: 'sealed' } : {},
      createdBy: userId,
      communityId: data.communityId,
      nominationOpen: true,
      terms: data.terms,
      candidates: [],
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };

    await electionStorage.put(election.id, election);
    return NextResponse.json(sanitizeElection(election, userId, now.getTime()), { status: 201 });
  } catch (error) {
    console.error('Failed to create election:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
