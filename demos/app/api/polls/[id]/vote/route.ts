import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { pollStorage } from '@/lib/hybrid-storage-poll-vote';
import { communityStorage } from '@/lib/hybrid-storage-community';
const userKey = (session: any) => session?.user?.id ?? session?.user?.email;

type PollStatus = 'DRAFT' | 'PUBLISHED' | 'CLOSED';

interface PollVote {
  id: string;
  pollId: string;
  optionId: string;
  userId: string;
  rank: number | null;
  weight: number;
  createdAt: Date;
  updatedAt: Date;
  option: {
    id: string;
    text: string;
    description?: string;
    imageUrl?: string;
  };
}

interface PollOption {
  id: string;
  text: string;
  description?: string;
  imageUrl?: string;
  _count: {
    votes: number;
  };
}

interface Poll {
  id: string;
  title: string;
  description: string | null;
  status: PollStatus;
  type: string;
  minSelections: number;
  maxSelections: number;
  startDate: Date | null;
  endDate: Date | null;
  createdAt: Date;
  updatedAt: Date;
  options: PollOption[];
  _count: {
    votes: number;
  };
}

// Validation schemas
const voteSchema = z.object({
  optionIds: z.array(z.string().min(1)).min(1, 'At least one option is required'),
  rank: z.record(z.string(), z.number().int().positive()).optional(),
  weight: z.number().min(0).max(1).optional(),
  /** Consent responses may carry a sealed reason (5b). */
  note: z.string().max(5000).optional(),
});

type VotePayload = z.infer<typeof voteSchema>;

// Helper function to format poll with votes.
// Reads votes from HybridStorage and counts per option.
async function formatPollWithVotes(pollId: string): Promise<any | null> {
  const poll = await pollStorage.get(pollId);
  if (!poll) return null;

  const { pollBallots } = await import('@/lib/records/governance');
  const { serverView } = await import('@/lib/records/server-view');
  const ballots = await pollBallots(serverView, pollId);
  const pollVotes = [...ballots.values()];

  const { eligibleVoterIds: _eligible, ...safePoll } = poll;
  const picks = (b: any): string[] => b.data?.selections ?? b.data?.ranking ?? [];
  return {
    ...safePoll,
    totalVotes: pollVotes.length,
    options: (poll.options ?? []).map((option: any) => ({
      ...option,
      voteCount: pollVotes.filter((b: any) => picks(b).includes(option.id)).length,
    })),
  };
}

/** The caller's current ballot head (undefined when none or withdrawn). */
async function currentBallot(pollId: string, userId: string) {
  const { serverView } = await import('@/lib/records/server-view');
  const head = await serverView.head('ballot', `${pollId}|${userId}`);
  return head && !head.data.withdrawn ? head : undefined;
}

/** Ballot head → the legacy per-option votes shape the UI renders. */
function ballotAsVotes(ballot: any, poll: any, userId: string) {
  const d = ballot.data;
  const ids: string[] = d.ranking ?? d.selections ?? [];
  return ids.map((optionId, index) => ({
    id: d.id,
    pollId: d.pollId,
    optionId,
    userId,
    rank: d.ranking ? index + 1 : null,
    weight: 1,
    // M4a: the receipt IS the stored ballot version's cid (envelope when
    // ballot is sealed into a private-community envelope).
    receipt: ballot.cid,
    createdAt: ballot.timestamp,
    option: { id: optionId, text: (poll?.options ?? []).find((o: any) => o.id === optionId)?.text },
  }));
}

// POST /api/polls/[id]/vote - Submit a vote on a poll
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  const userId = userKey(session);
  if (!userId) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401 }
    );
  }

  try {
    const body = await request.json();
    
    // Validate request
    const validation = voteSchema.safeParse(body);
    if (!validation.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: validation.error.format() },
        { status: 400 }
      );
    }
    
    const { optionIds, rank, weight, note } = validation.data as VotePayload;
    const pollId = (await params).id;

    // Get the poll with options
    const poll = await pollStorage.get(pollId);

    if (!poll) {
      return NextResponse.json(
        { error: 'Poll not found' },
        { status: 404 }
      );
    }

    // Check if poll is active
    const now = new Date();
    if (poll.status !== 'PUBLISHED') {
      return NextResponse.json(
        { error: 'This poll is not currently accepting votes' },
        { status: 400 }
      );
    }
    
    if (poll.startDate && new Date(poll.startDate) > now) {
      return NextResponse.json(
        { error: 'Voting has not started yet' },
        { status: 400 }
      );
    }
    
    if (poll.endDate && new Date(poll.endDate) < now) {
      return NextResponse.json(
        { error: 'Voting has ended' },
        { status: 400 }
      );
    }

    // One selection per option — duplicate ids would otherwise be
    // stored as duplicate votes for a single choice.
    if (new Set(optionIds).size !== optionIds.length) {
      return NextResponse.json(
        { error: 'Each option can only be selected once' },
        { status: 400 }
      );
    }

    // A single-choice ballot is exactly one option, whatever
    // maxSelections a malformed record claims.
    if (poll.type === 'SINGLE_CHOICE' && optionIds.length > 1) {
      return NextResponse.json(
        { error: 'This vote allows only one option' },
        { status: 400 }
      );
    }

    // Ranked ballots must give each selected option a distinct rank.
    if (poll.type === 'RANKED_CHOICE' && rank) {
      const ranks = optionIds.map((id: string) => rank[id]).filter((r: number | undefined) => r !== undefined);
      if (new Set(ranks).size !== ranks.length) {
        return NextResponse.json(
          { error: 'Each option must have a distinct rank' },
          { status: 400 }
        );
      }
    }

    // Validate option IDs — a choice-stage poll stores only the fixed
    // options; counted alternatives are derived (5c/D).
    let validOptionIds = (poll.options ?? []).map((option: any) => option.id);
    if (poll.stage === 'choice' && poll.proposalId) {
      const { serverView } = await import('@/lib/records/server-view');
      const flow = await import('../../../../../lib/core/governance/flow');
      const { effectiveRules } = await import('../../../../../lib/core/records/views');
      const proposal = await serverView.head('proposal', poll.proposalId);
      const signedPoll = await serverView.head('poll', pollId);
      if (proposal && signedPoll) {
        const rules = await effectiveRules(serverView, poll.communityId, Date.now());
        const cutoff = (await flow.suggestionCutoffMs(serverView, poll.proposalId, rules)
          .catch(() => undefined)) ?? Date.now();
        validOptionIds = (await flow.choiceBallotOptions(serverView, proposal, signedPoll, cutoff))
          .map((o: any) => o.id);
      }
    }
    const invalidOptions = optionIds.filter((id: string) => !validOptionIds.includes(id));
    
    if (invalidOptions.length > 0) {
      return NextResponse.json(
        { error: `Invalid option IDs: ${invalidOptions.join(', ')}` },
        { status: 400 }
      );
    }

    // Validate number of selections
    if (optionIds.length < poll.minSelections) {
      return NextResponse.json(
        { error: `You must select at least ${poll.minSelections} option${poll.minSelections > 1 ? 's' : ''}` },
        { status: 400 }
      );
    }
    
    if (optionIds.length > poll.maxSelections) {
      return NextResponse.json(
        { error: `You can select at most ${poll.maxSelections} option${poll.maxSelections > 1 ? 's' : ''}` },
        { status: 400 }
      );
    }

    // One live ballot per voter: changing a vote means withdrawing first.
    if (await currentBallot(pollId, userId)) {
      return NextResponse.json(
        { error: 'You have already voted on this poll' },
        { status: 400 }
      );
    }

    // A private poll without a community is still restricted — anyone
    // knowing the id must not be able to vote on it.
    if (!poll.communityId && !poll.isPublic) {
      const eligible = Array.isArray(poll.eligibleVoterIds)
        ? poll.eligibleVoterIds.includes(userId)
        : poll.createdById === userId;
      if (!eligible) {
        return NextResponse.json(
          { error: 'This vote is restricted to its invited electorate' },
          { status: 403 }
        );
      }
    }

    // Community votes use the electorate snapshotted when voting opened;
    // joining later does not make you eligible for a vote already open.
    if (poll.communityId) {
      if (Array.isArray(poll.eligibleVoterIds)) {
        if (!poll.eligibleVoterIds.includes(userId)) {
          return NextResponse.json(
            { error: 'You were not eligible when this vote opened.' },
            { status: 403 }
          );
        }
      } else if (!(await communityStorage.isMember(poll.communityId, userId))) {
        return NextResponse.json(
          { error: 'Community members only' },
          { status: 403 }
        );
      }
    }

    // M4b (ADR 037): an anonymous poll never stores an attributed ballot —
    // the choice goes into local encrypted secrets, the duty loop mints a
    // blinded token and submits a ballot-key-signed record. 202: accepted,
    // token collection in progress.
    if (poll.anonymous === true) {
      const { updateVoteSecrets } = await import('@/lib/voting/secrets');
      const { runVotingDuty } = await import('@/lib/voting/duty');
      const { newBallotKey } = await import('../../../../../lib/core/voting/anon');
      // A consent reason travels sealed inside the choice, capped at the
      // community's argument length — the engine cannot see inside the
      // seal, so the write side clamps it.
      const noteCap = (poll as any).pollType === 'CONSENT' && typeof note === 'string' && note.trim()
        ? note.trim().slice(0, (poll as any).ruleSnapshot?.argumentMaxChars ?? 1500)
        : undefined;
      const choice = poll.type === 'RANKED_CHOICE'
        ? {
            ranking: optionIds
              .map((o: string, i: number) => ({ o, r: rank?.[o] ?? optionIds.length + i + 1 }))
              .sort((a: { r: number }, b: { r: number }) => a.r - b.r)
              .map((x: { o: string }) => x.o),
          }
        : { selections: optionIds, ...(noteCap ? { note: noteCap } : {}) };
      {
        // The double-vote guard forbids re-requesting a token: when the
        // published token-requests no longer pair with this device's
        // secrets, the voting key is lost — refuse plainly instead of
        // queueing a vote that can never be sent.
        const { getVoteSecrets } = await import('@/lib/voting/secrets');
        const { serverView } = await import('@/lib/records/server-view');
        const { votingKeyLost } = await import('../../../../../lib/core/voting/anon');
        const prior = (await getVoteSecrets('poll', pollId))?.voter;
        if (prior?.keyLost === true ||
            await votingKeyLost(serverView, 'poll', pollId, userId, prior?.requests)) {
          return NextResponse.json(
            { anonymous: true, state: 'key-lost' }, { status: 409 });
        }
      }
      const secrets = await updateVoteSecrets('poll', pollId, (cur) => {
        const v: import('@/lib/voting/secrets').VoterSecrets =
          cur.voter ?? (() => {
            const bk = newBallotKey();
            return {
              ballotPrivKey: bk.privateKey, ballotKey: bk.ballotKey,
              requests: [], issued: [], pending: true,
              ballotCids: [], keyByCid: {},
            };
          })();
        v.choice = choice;
        v.withdraw = false;
        v.pending = true;
        v.choiceRev = (v.choiceRev ?? 0) + 1;
        // A fresh ballot may still count — the not-counted flag belonged
        // to the previous, now superseded ballot.
        delete v.notCounted;
        // A vote change re-queues with the same token — the previous
        // submitAfter stays so the change doesn't reset the timing mix.
        delete v.submitAfter;
        cur.voter = v;
        return cur;
      });
      const { votePanel } = await import('../../../../../lib/core/voting/anon');
      const { serverView } = await import('@/lib/records/server-view');
      const panel = await votePanel(serverView, 'poll', pollId).catch(() => undefined);
      // ADR 076: seal the choice NOW so a locked tick can submit it.
      const { ensureSealedBallot } = await import('@/lib/voting/duty');
      await ensureSealedBallot('poll', pollId).catch(() => {});
      void runVotingDuty().catch(() => {});
      return NextResponse.json({
        anonymous: true,
        state: (secrets.voter?.issued.length ?? 0) > 0 || secrets.voter?.token ? 'queued' : 'awaiting-token',
        tokens: { received: secrets.voter?.issued.length ?? 0, needed: panel?.t ?? 3 },
      }, { status: 202 });
    }

    // ADR 033: one versioned `ballot` entry per voter — the per-option
    // `vote` records are gone. M4a: the receipt is the signed version's
    // cid — no data-level receipt field is written.
    const { writeRecord, RecordRejected } = await import('@/lib/records/write');
    const { serverView } = await import('@/lib/records/server-view');
    const prev = await serverView.head('ballot', `${pollId}|${userId}`);
    const ballotData: Record<string, any> = {
      type: 'ballot', id: `${pollId}|${userId}`, pollId,
    };
    if (poll.type === 'RANKED_CHOICE') {
      // Order options by their given rank (ties impossible — checked
      // above); unranked options keep submission order after ranked ones.
      ballotData.ranking = optionIds
        .map((o: string, i: number) => ({ o, r: rank?.[o] ?? optionIds.length + i + 1 }))
        .sort((a: { r: number }, b: { r: number }) => a.r - b.r)
        .map((x: { o: string }) => x.o);
    } else {
      ballotData.selections = optionIds;
    }
    let receipt: string;
    try {
      const signed = await writeRecord(ballotData, { previousCid: prev?.cid });
      receipt = signed.cid;
    } catch (e) {
      if (e instanceof RecordRejected) {
        return NextResponse.json({ error: e.reason }, { status: 403 });
      }
      throw e;
    }

    const updatedPoll = await formatPollWithVotes(pollId);
    if (!updatedPoll) {
      throw new Error('Failed to fetch updated poll');
    }
    // Response keeps the legacy per-option votes shape for the UI.
    const votes = optionIds.map((optionId: string, index: number) => ({
      id: `${pollId}|${userId}`,
      pollId,
      optionId,
      userId,
      rank: poll.type === 'RANKED_CHOICE' ? (rank?.[optionId] ?? index + 1) : null,
      weight: weight ?? 1,
      receipt,
      createdAt: Date.now(),
      option: { id: optionId, text: (poll.options ?? []).find((o: any) => o.id === optionId)?.text },
    }));

    return NextResponse.json({
      success: true,
      votes,
      poll: updatedPoll,
      receipts: [receipt],
    });
  } catch (error) {
    console.error('Failed to submit vote:', error);
    if ((error as Error)?.message === 'secrets-unreadable') {
      return NextResponse.json({ error: 'secrets-unreadable' }, { status: 503 });
    }
    return NextResponse.json(
      { error: 'Internal server error', details: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}

// GET /api/polls/[id]/vote - Get the current user's vote on a poll
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  const userId = userKey(session);
  if (!userId) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401 }
    );
  }

  try {
    const pollId = (await params).id;
    const poll = await pollStorage.get(pollId);
    // M4b: the caller's own anonymous-vote state lives in local secrets —
    // choice is only ever echoed back to its owner.
    if (poll?.anonymous === true) {
      const { getVoteSecrets } = await import('@/lib/voting/secrets');
      const { votePanel } = await import('../../../../../lib/core/voting/anon');
      const { serverView } = await import('@/lib/records/server-view');
      const v = (await getVoteSecrets('poll', pollId))?.voter;
      const panel = await votePanel(serverView, 'poll', pollId).catch(() => undefined);
      const t = panel?.t ?? 3;
      let state = 'none';
      let relayingSince: number | undefined;
      if (v?.revealedCid) state = 'revealed';
      else if (v?.ballotCids.length) {
        // M4b-4: `submitted` only once the relayed ballot is held
        // locally again (it came back through sync). Still travelling
        // the relay → `relaying` (sent) or `waiting-for-relays`.
        const latest = v.ballotCids[v.ballotCids.length - 1];
        const held = await serverView.getByCid(latest).catch(() => undefined);
        if (held) state = 'submitted';
        else {
          const ob = (v.outbox ?? []).find((o) => o.cid === latest);
          state = ob?.lastSentAt ? 'relaying' : 'waiting-for-relays';
          relayingSince = ob?.firstSentAt ?? ob?.lastSentAt;
        }
      }
      else if (v?.token) state = 'queued';
      else if (v && (v.requests.length > 0 || v.pending)) state = 'awaiting-token';
      // 5b/E: a sealed vote that closed before the ballot arrived can
      // never count.
      if (v?.notCounted === true && state !== 'submitted' && state !== 'revealed') {
        state = 'not-counted';
      }
      // The published token-requests no longer pair with this device's
      // secrets — the voting key was lost; say so instead of waiting
      // forever for a token that can never complete.
      if (state !== 'submitted' && state !== 'revealed' &&
          (v?.keyLost === true ||
            await (async () => {
              const { votingKeyLost } = await import('../../../../../lib/core/voting/anon');
              return votingKeyLost(serverView, 'poll', pollId, userId, v?.requests);
            })())) {
        state = 'key-lost';
      }
      return NextResponse.json({
        anonymous: true,
        state,
        withdrawn: v?.withdraw === true,
        tokens: { received: v?.issued.length ?? 0, needed: t },
        ...(relayingSince ? { relayingSince } : {}),
        ...(v?.ballotCids.length ? { receipt: v.ballotCids[v.ballotCids.length - 1] } : {}),
        ...(v?.choice ? { choice: v.choice } : {}),
      });
    }
    const ballot = await currentBallot(pollId, userId);
    if (!ballot) return NextResponse.json([]);
    return NextResponse.json(ballotAsVotes(ballot, poll, userId));
  } catch (error) {
    console.error('Failed to fetch user vote:', error);
    if ((error as Error)?.message === 'secrets-unreadable') {
      return NextResponse.json({ error: 'secrets-unreadable' }, { status: 503 });
    }
    return NextResponse.json(
      { error: 'Internal server error', details: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}

// DELETE /api/polls/[id]/vote - Remove the current user's vote from a poll
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const { id: pollId } = await params;
    const poll = await pollStorage.get(pollId);
    // M4b: withdrawal is a new ballot-key-signed version queued through
    // the duty loop — never an attributed record.
    if (poll?.anonymous === true) {
      const { updateVoteSecrets, getVoteSecrets } = await import('@/lib/voting/secrets');
      const { runVotingDuty } = await import('@/lib/voting/duty');
      const cur = await getVoteSecrets('poll', pollId);
      const v = cur?.voter;
      if (!v?.ballotCids.length && !v?.pending) {
        return NextResponse.json({ error: 'No ballot found' }, { status: 404 });
      }
      await updateVoteSecrets('poll', pollId, (c) => {
        if (c.voter) {
          c.voter.withdraw = true; c.voter.pending = true;
          c.voter.choiceRev = (c.voter.choiceRev ?? 0) + 1;
          delete c.voter.submitAfter;
        }
        return c;
      });
      void runVotingDuty().catch(() => {});
      return NextResponse.json({ anonymous: true, state: 'queued' }, { status: 202 });
    }
    const { serverView } = await import('@/lib/records/server-view');
    const { writeRecord, RecordRejected } = await import('@/lib/records/write');
    const existing = await serverView.head('ballot', `${pollId}|${userId}`);
    if (!existing || existing.data.withdrawn) {
      return NextResponse.json({ error: 'No ballot found' }, { status: 404 });
    }
    try {
      await writeRecord({
        type: 'ballot', id: `${pollId}|${userId}`, pollId,
        withdrawn: true,
      }, { previousCid: existing.cid });
    } catch (e) {
      if (e instanceof RecordRejected) return NextResponse.json({ error: e.reason }, { status: 403 });
      throw e;
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Failed to withdraw ballot:', error);
    if ((error as Error)?.message === 'secrets-unreadable') {
      return NextResponse.json({ error: 'secrets-unreadable' }, { status: 503 });
    }
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
