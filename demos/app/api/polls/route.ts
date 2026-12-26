import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { pollStorage, voteStorage } from '@/lib/hybrid-storage-poll-vote';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { proposalStorage } from '@/lib/hybrid-storage-proposal';
import { canViewPoll } from '@/lib/poll-visibility';
import { discussionEndsAt, resolveCommunityRules, ruleChangeGate, voteWindowMs } from '@/lib/community-governance';
import { effectiveRules } from '@/lib/records/governance';
import { serverView } from '@/lib/records/server-view';
import { anonymousAllowed } from '@/lib/voting/anon-flag';
import { v4 as uuidv4 } from 'uuid';

// Poll status and type enums
enum PollStatus {
  DRAFT = 'DRAFT',
  PUBLISHED = 'PUBLISHED',
  CLOSED = 'CLOSED',
  ARCHIVED = 'ARCHIVED'
}

enum PollType {
  SINGLE_CHOICE = 'SINGLE_CHOICE',
  MULTIPLE_CHOICE = 'MULTIPLE_CHOICE',
  RANKED_CHOICE = 'RANKED_CHOICE'
}

// Poll type definition
interface Poll {
  id: string;
  title: string;
  description?: string;
  type: PollType;
  status: PollStatus;
  isPublic: boolean;
  isAnonymous: boolean;
  startDate: string | null;
  endDate: string | null;
  minSelections: number;
  maxSelections: number;
  tags: string[];
  communityId?: string | null;
  proposalId?: string | null;
  ruleProposal?: Record<string, any> | null;
  eligibleVoterIds?: string[];
  eligibleVoterCount?: number;
  ruleSnapshot?: { secondsRequired: number; quorumPercent: number; votingPeriodDays: number; discussionPeriodDays: number };
  options: PollOption[];
  createdById: string;
  createdAt: string;
  updatedAt: string;
}

interface PollOption {
  id: string;
  text: string;
  description?: string;
  imageUrl?: string;
}

interface PollVote {
  id: string;
  pollId: string;
  optionId: string;
  userId: string;
  createdAt: string;
}

// Validation schemas
const createPollSchema = z.object({
  title: z.string().min(3).max(200),
  description: z.string().max(1000).optional(),
  type: z.enum([PollType.SINGLE_CHOICE, PollType.MULTIPLE_CHOICE, PollType.RANKED_CHOICE]).default(PollType.SINGLE_CHOICE),
  status: z.enum([PollStatus.DRAFT, PollStatus.PUBLISHED, PollStatus.CLOSED, PollStatus.ARCHIVED]).default(PollStatus.DRAFT),
  isPublic: z.boolean().default(true),
  isAnonymous: z.boolean().default(true),
  startDate: z.string().datetime().nullable().default(null),
  endDate: z.string().datetime().nullable().default(null),
  minSelections: z.number().int().min(1).default(1),
  maxSelections: z.number().int().min(1).default(1),
  tags: z.array(z.string()).default([]),
  communityId: z.string().nullable().default(null),
  proposalId: z.string().nullable().default(null),
  ruleProposal: z.record(z.string(), z.any()).nullable().default(null),
  options: z.array(z.object({
    text: z.string().min(1).max(200),
    description: z.string().max(500).optional(),
    imageUrl: z.string().url().optional(),
  })).min(2, 'At least 2 options are required'),
});

const updatePollSchema = z.object({
  title: z.string().min(3).max(200).optional(),
  description: z.string().max(1000).optional(),
  status: z.enum([PollStatus.DRAFT, PollStatus.PUBLISHED, PollStatus.CLOSED, PollStatus.ARCHIVED]).optional(),
  startDate: z.string().datetime().nullable().optional(),
  endDate: z.string().datetime().nullable().optional(),
  isPublic: z.boolean().optional(),
  minSelections: z.number().int().min(1).optional(),
  maxSelections: z.number().int().min(1).optional(),
  tags: z.array(z.string()).optional(),
});

// Helper function to format poll response with all necessary data
async function formatPollResponse(poll: Poll) {
  // Get votes for this poll
  const allVotes = await voteStorage.getAll();
  const pollVotes = allVotes.filter((vote: PollVote) => vote.pollId === poll.id);
  
  // Calculate votes per option
  const optionsWithVotes = poll.options.map((option) => {
    const voteCount = pollVotes.filter((vote: PollVote) => vote.optionId === option.id).length;
    return {
      ...option,
      voteCount
    };
  });

  // Eligible-voter snapshots are used for checks only — never exposed.
  const { eligibleVoterIds: _eligible, ...rest } = poll;
  return {
    ...rest,
    options: optionsWithVotes,
    totalVotes: pollVotes.length,
    // Votes are public but never attributable: strip the voter's identity.
    votes: pollVotes.map(({ userId: _userId, ...vote }: PollVote) => vote)
  };
}

// GET /api/polls - Get all published polls with pagination
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const parsedPage = parseInt(searchParams.get('page') || '1');
    const parsedLimit = parseInt(searchParams.get('limit') || '10');
    const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
    const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 50) : 10;
    const skip = (page - 1) * limit;
    const proposalIdParam = searchParams.get('proposalId');
    const statusParam = searchParams.get('status');
    const createdByParam = searchParams.get('createdById');
    // "Created"/"Participated" relationship filter (mobile tabs). Voter
    // ids are used only for filtering — they are still stripped from
    // the response below.
    const mine = searchParams.get('mine');
    // ?state=ended is the polls-page "Ended" tab: votes that are closed
    // or whose voting window has passed. The default feed hides those,
    // so the tab needs its own server query — filtering the feed
    // client-side could never find them.
    const stateParam = searchParams.get('state');

    // Get session for private polls
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id ?? session?.user?.email;

    // One visibility rule everywhere (lib/poll-visibility): public
    // polls for all; private polls for creator / snapshotted eligible
    // voters / legacy community members; drafts for the creator only.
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

    // Get all polls from hybrid storage
    const allPolls = await pollStorage.getAll();

    // The default feed hides ended votes, but an explicit
    // status/proposalId/createdBy/mine/state query is a lookup — a
    // closed vote must still be findable, otherwise ?status=CLOSED and
    // the proposal "existing vote" check would come back empty.
    const keepEnded = !!(statusParam || proposalIdParam || createdByParam || mine || stateParam);
    const now = Date.now();

    let filteredPolls: Poll[] = [];
    for (const poll of allPolls as Poll[]) {
      if (proposalIdParam && poll.proposalId !== proposalIdParam) continue;
      if (!keepEnded && poll.endDate && new Date(poll.endDate).getTime() < now) continue;
      if (!(await canViewPoll(poll, userId, isCommunityMember))) continue;
      filteredPolls.push(poll);
    }

    // Filter by status if provided
    if (statusParam) {
      filteredPolls = filteredPolls.filter((poll: Poll) => poll.status === statusParam);
    }

    // ?state=ended: closed/archived votes plus any whose window passed —
    // a PUBLISHED poll past its endDate is over even if nobody closed it.
    if (stateParam === 'ended') {
      filteredPolls = filteredPolls.filter((poll: Poll) =>
        poll.status === PollStatus.CLOSED ||
        poll.status === PollStatus.ARCHIVED ||
        (!!poll.endDate && new Date(poll.endDate).getTime() <= now)
      );
    }

    // Filter by creator if provided
    if (createdByParam) {
      filteredPolls = filteredPolls.filter((poll: Poll) => poll.createdById === createdByParam);
    }

    if (mine === 'created') {
      filteredPolls = userId ? filteredPolls.filter((poll: Poll) => poll.createdById === userId) : [];
    } else if (mine === 'voted') {
      const votedIds = new Set(
        (await voteStorage.getAll()).filter((v: PollVote) => v.userId === userId).map((v: PollVote) => v.pollId)
      );
      filteredPolls = filteredPolls.filter((poll: Poll) => votedIds.has(poll.id));
    }

    // Filter by tags if provided
    if (searchParams.has('tag')) {
      const tag = searchParams.get('tag');
      filteredPolls = filteredPolls.filter((poll: Poll) =>
        poll.tags && poll.tags.includes(tag as string)
      );
    }
    
    // Sort by creation date (newest first)
    filteredPolls.sort((a: Poll, b: Poll) => {
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
    
    // Apply pagination
    const total = filteredPolls.length;
    const paginatedPolls = filteredPolls.slice(skip, skip + limit);
    
    // Format each poll with vote counts
    const formattedPolls = await Promise.all(
      paginatedPolls.map((poll: Poll) => formatPollResponse(poll))
    );

    return NextResponse.json({
      data: formattedPolls,
      pagination: {
        total,
        page,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error('Failed to fetch polls:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

// POST /api/polls - Create a new poll
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id ?? session?.user?.email;
  if (!userId) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401 }
    );
  }

  try {
    const body = await request.json();
    
    // Validate input
    const validation = createPollSchema.safeParse(body);
    if (!validation.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: validation.error.format() },
        { status: 400 }
      );
    }
    
    const data = validation.data;
    
    // Check max selections is not less than min selections
    if (data.maxSelections < data.minSelections) {
      return NextResponse.json(
        { error: 'maxSelections must be greater than or equal to minSelections' },
        { status: 400 }
      );
    }

    // A single-choice ballot is exactly one option — a wider selection
    // window would let voters multiply-count a single-choice question.
    if (data.type === PollType.SINGLE_CHOICE && (data.minSelections !== 1 || data.maxSelections !== 1)) {
      return NextResponse.json(
        { error: 'Single-choice votes must have minSelections and maxSelections of 1' },
        { status: 400 }
      );
    }

    // Every poll belongs to a community: its members are the electorate
    // the engine requires on publish.
    if (!data.communityId) {
      return NextResponse.json(
        { error: 'Choose a community for this poll — open the community and start the poll from there.' },
        { status: 400 }
      );
    }

    // Community polls belong to members only, and run under the
    // community's adopted rules.
    const community = data.communityId
      ? await communityStorage.get(data.communityId)
      : null;
    if (data.communityId) {
      if (!community) {
        return NextResponse.json({ error: 'Community not found' }, { status: 404 });
      }
      if (!community.memberIds?.includes(userId) && data.communityId !== 'global') {
        // Global: every account is a member by definition (ADR 021); the
        // engine still checks the published electorate itself.
        return NextResponse.json({ error: 'Only community members can create polls here' }, { status: 403 });
      }
    }
    // Snapshot the rules the engine will enforce: the community's stored
    // book plus any adopted rule changes — not the stored book alone,
    // which still shows pre-adoption values after a rule vote passes.
    const rules = data.communityId
      ? await effectiveRules(serverView, data.communityId).catch(() =>
          resolveCommunityRules(community?.memberIds?.length ?? 0, (community as any)?.rules))
      : resolveCommunityRules(0, undefined);

    // Rule changes can no longer be created as bare polls: they must go
    // through the proposal process (seconds, discussion, then the vote).
    const proposalId = data.proposalId;
    if (proposalId?.startsWith('rules:')) {
      return NextResponse.json({ error: 'Rule changes must start as a proposal' }, { status: 400 });
    }
    // A rule payload may only ever come from the linked proposal — never
    // from the client.
    if (data.ruleProposal) {
      return NextResponse.json({ error: 'Rule changes must start as a proposal' }, { status: 400 });
    }

    // A vote on a real proposal (not a legacy moderation: marker)
    // can only open once the proposal cleared its agenda threshold and
    // discussion period — and only one vote per proposal, ever.
    let ruleProposal: Record<string, any> | null = null;
    let ruleChangeVote = false;
    if (proposalId && !proposalId.startsWith('moderation:')) {
      const proposal = await proposalStorage.get(proposalId);
      if (!proposal) {
        return NextResponse.json({ error: 'Linked proposal not found' }, { status: 404 });
      }
      if (proposal.communityId !== data.communityId) {
        return NextResponse.json({ error: 'The proposal does not belong to this community' }, { status: 400 });
      }
      // Non-classic communities decide every ordinary proposal through
      // their method's deterministic stage polls — the community's own
      // devices write them; nobody opens a vote by hand.
      if (!proposal.ruleChange && (proposal.linksChange || rules.decisionMethod !== 'classic')) {
        return NextResponse.json(
          { error: 'This community decides proposals through its own flow. The deciding response window or vote opens itself.' },
          { status: 400 }
        );
      }
      // Proposal decisions are always the same immutable ballot: one
      // For/Against choice, nothing else.
      const optionTexts = data.options.map((o) => o.text.trim());
      if (
        data.type !== PollType.SINGLE_CHOICE ||
        optionTexts.length !== 2 ||
        !optionTexts.includes('For') ||
        !optionTexts.includes('Against') ||
        data.minSelections !== 1 ||
        data.maxSelections !== 1
      ) {
        return NextResponse.json({ error: 'Proposal votes must be a single-choice For/Against ballot' }, { status: 400 });
      }
      const existing = (await pollStorage.getAll()).filter((p: any) => p.proposalId === proposalId);
      if (existing.length > 0) {
        return NextResponse.json({ error: 'This proposal already has a vote' }, { status: 409 });
      }
      // Only unique, currently eligible members (never the author) count
      // toward the agenda threshold — stored ids can be stale.
      const eligibleSeconds = proposal.communityId
        ? (community?.memberIds ?? [])
        : null;
      const seconds = [...new Set<string>(proposal.seconds ?? [])].filter(
        (s) => s !== proposal.authorId && (!eligibleSeconds || eligibleSeconds.includes(s))
      ).length;
      // Non-classic communities (governance 5a): a rule change needs
      // `ruleChangeSeconds` seconds and has no discussion period.
      const gate = proposal.ruleChange ? ruleChangeGate(rules)
        : { secondsRequired: rules.secondsRequired, discussionDays: rules.discussionPeriodDays };
      if (seconds < gate.secondsRequired) {
        return NextResponse.json(
          { error: `This proposal needs ${gate.secondsRequired} second${gate.secondsRequired === 1 ? '' : 's'} before a vote`, secondsRequired: gate.secondsRequired },
          { status: 409 }
        );
      }
      const discussionEnd = discussionEndsAt(proposal.updatedAt ?? proposal.createdAt ?? new Date().toISOString(), gate.discussionDays);
      if (Date.now() < discussionEnd.getTime()) {
        return NextResponse.json(
          { error: 'The discussion period has not ended yet', discussionEndsAt: discussionEnd.toISOString() },
          { status: 409 }
        );
      }
      // A rule-change proposal carries its payload onto the deciding vote.
      ruleProposal = proposal.ruleProposal ?? null;
      ruleChangeVote = !!proposal.ruleChange;
    }

    // Create the poll with options
    const pollId = uuidv4();
    const now = new Date().toISOString();

    // Opening a vote snapshots who may vote and which rules apply: the
    // electorate, quorum, and voting period are fixed at this moment so
    // they cannot shift mid-vote.
    const publishing = data.status === PollStatus.PUBLISHED;
    const startDate = data.startDate && new Date(data.startDate).getTime() > Date.now()
      ? data.startDate
      : now;
    const snapshot = publishing && community
      ? {
          eligibleVoterIds: [...community.memberIds],
          eligibleVoterCount: community.memberIds.length,
          ruleSnapshot: rules,
          startDate,
          endDate: new Date(new Date(startDate).getTime() + voteWindowMs(rules, { ruleChange: ruleChangeVote })).toISOString(),
        }
      : {};
    
    // Create options with IDs
    const options = data.options.map(option => ({
      id: uuidv4(),
      text: option.text,
      description: option.description,
      imageUrl: option.imageUrl
    }));
    
    // Create the poll object
    const newPoll: Poll = {
      id: pollId,
      title: data.title,
      description: data.description,
      type: data.type,
      status: data.status,
      isPublic: data.isPublic,
      // M4b (ADR 037): user-facing polls are always anonymous — the
      // engine flag gates attributed vs ballot-key records. The client
      // value is honoured only by the test hatch.
      isAnonymous: anonymousAllowed() ? data.isAnonymous : true,
      anonymous: anonymousAllowed() ? data.isAnonymous : true,
      // 5b/E: polls created by 0.1.6 get sealed finality — late ballots
      // never count; 0.1.5 polls (no flag) keep legacy behaviour.
      ...(anonymousAllowed() ? data.isAnonymous : true) ? { finality: 'sealed' } : {},
      startDate: publishing && community ? startDate : data.startDate,
      endDate: publishing && community ? (snapshot as any).endDate : data.endDate,
      minSelections: data.minSelections,
      maxSelections: data.maxSelections,
      tags: data.tags || [],
      communityId: data.communityId,
      proposalId: data.proposalId,
      ruleProposal,
      ...(snapshot as any),
      options,
      createdById: userId,
      createdAt: now,
      updatedAt: now
    };
    
    // Store the poll in hybrid storage
    await pollStorage.put(pollId, newPoll);
    
    // Format the response
    const formattedPoll = await formatPollResponse(newPoll);

    return NextResponse.json(formattedPoll, { status: 201 });
  } catch (error) {
    console.error('Failed to create poll:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

// PUT /api/polls/:id - Update a poll
async function legacyPut(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401 }
    );
  }

  try {
    const body = await request.json();
    const { id } = await params;
    
    // Validate input
    const validation = updatePollSchema.safeParse(body);
    if (!validation.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: validation.error.format() },
        { status: 400 }
      );
    }
    
    const data = validation.data;
    
    // Check if poll exists and user has permission
    const existingPoll = await pollStorage.get(id);
    
    if (!existingPoll) {
      return NextResponse.json(
        { error: 'Poll not found' },
        { status: 404 }
      );
    }
    
    const userId = session?.user?.id ?? session?.user?.email;
    if (existingPoll.createdById !== userId) {
      return NextResponse.json(
        { error: 'You do not have permission to update this poll' },
        { status: 403 }
      );
    }
    
    // Check max selections is not less than min selections
    if (
      data.maxSelections !== undefined &&
      data.minSelections !== undefined &&
      data.maxSelections < data.minSelections
    ) {
      return NextResponse.json(
        { error: 'maxSelections must be greater than or equal to minSelections' },
        { status: 400 }
      );
    }

    // Update the poll
    const updatedPoll: Poll = {
      ...existingPoll,
      title: data.title ?? existingPoll.title,
      description: data.description ?? existingPoll.description,
      status: data.status ?? existingPoll.status,
      startDate: data.startDate ?? existingPoll.startDate,
      endDate: data.endDate ?? existingPoll.endDate,
      isPublic: data.isPublic ?? existingPoll.isPublic,
      minSelections: data.minSelections ?? existingPoll.minSelections,
      maxSelections: data.maxSelections ?? existingPoll.maxSelections,
      tags: data.tags ?? existingPoll.tags,
      updatedAt: new Date().toISOString()
    };
    
    // Store the updated poll
    await pollStorage.put(id, updatedPoll);

    return NextResponse.json(await formatPollResponse(updatedPoll));
  } catch (error) {
    console.error('Failed to update poll:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

// DELETE /api/polls/:id - Delete a poll
async function legacyDelete(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id ?? session?.user?.email;
  if (!userId) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401 }
    );
  }

  try {
    const { id } = await params;
    
    // Check if poll exists and user has permission
    const existingPoll = await pollStorage.get(id);
    
    if (!existingPoll) {
      return NextResponse.json(
        { error: 'Poll not found' },
        { status: 404 }
      );
    }
    
    if (existingPoll.createdById !== userId) {
      return NextResponse.json(
        { error: 'You do not have permission to delete this poll' },
        { status: 403 }
      );
    }
    
    // Delete the poll
    await pollStorage.delete(id);

    return NextResponse.json({ message: 'Poll deleted successfully' });
  } catch (error) {
    console.error('Failed to delete poll:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
