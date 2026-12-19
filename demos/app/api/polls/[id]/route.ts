import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { pollStorage, voteStorage } from '@/lib/hybrid-storage-poll-vote';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { votingEndsAt } from '@/lib/community-governance';
import { canViewPoll } from '@/lib/poll-visibility';
import { computePollResults } from '@/lib/poll-results';
import { ensureAutomaticSubmission, SubmissionError } from '@/lib/community-delivery-service';

// Validation schemas
const updatePollSchema = z.object({
  title: z.string().min(3).max(200).optional(),
  description: z.string().max(1000).optional(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'CLOSED', 'ARCHIVED']).optional(),
  startDate: z.string().datetime().nullable().optional(),
  endDate: z.string().datetime().nullable().optional(),
  isPublic: z.boolean().optional(),
  minSelections: z.number().int().min(1).optional(),
  maxSelections: z.number().int().min(1).optional(),
  options: z.array(z.object({
    id: z.string().optional(),
    text: z.string().min(1).max(200),
    description: z.string().max(500).optional(),
    imageUrl: z.string().url().optional(),
  })).min(2, 'At least 2 options are required').optional(),
});

// GET /api/polls/[id] - Get a single poll with options and vote count
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id ?? session?.user?.email;

    const poll = await pollStorage.get((await params).id);
    if (!poll) {
      return NextResponse.json({ error: 'Poll not found' }, { status: 404 });
    }

    // Same visibility rule as the list endpoint: a private poll stays
    // visible to its creator, its snapshotted electorate, and (legacy,
    // no snapshot) current community members; drafts are creator-only.
    const visible = await canViewPoll(poll, userId, (communityId) =>
      userId ? communityStorage.isMember(communityId, userId).catch(() => false) : Promise.resolve(false)
    );
    if (!visible) {
      return NextResponse.json({ error: 'Poll not found' }, { status: 404 });
    }

    // M4b: an anonymous poll exposes no per-option counts while open —
    // choices stay sealed until close, then totals come from unlocked
    // anonymous choices (tokens already enforced eligibility).
    let results: any;
    let anon: any = undefined;
    if (poll.anonymous === true) {
      const { serverView } = await import('@/lib/records/server-view');
      const { anonTally, anonPollVotes } = await import('../../../../lib/core/voting/anon');
      const { anonBlock } = await import('@/lib/voting/anon-block');
      const now = Date.now();
      const tally = await anonTally(serverView, 'poll', poll.id, now);
      anon = await anonBlock('poll', poll.id, userId, now);
      results = tally.phase === 'closed'
        ? await computePollResults(poll, anonPollVotes(tally.choices), { skipEligibleVoterFilter: true })
        : {
            totalVotes: tally.ballots,
            rankedResult: null,
            governanceOutcome: null,
            ruleApplied: false,
            options: (poll.options ?? []).map((o: any) => ({ ...o, voteCount: null })),
          };
      // 5d: a rules-run election's result comes from the same tally that
      // fills the seats — STV over the poll's option ids for >1 seat —
      // never the generic single-winner ranked count.
      if (poll.stage === 'election') {
        const signedPoll = await serverView.head('poll', poll.id).catch(() => undefined);
        const et = signedPoll
          ? await (await import('../../../../lib/core/governance/roles'))
              .electionPollTally(serverView, signedPoll, now).catch(() => null)
          : null;
        if (et) {
          results.rankedResult = {
            winners: et.winners, tied: et.tied,
            explanation: et.explanation, rounds: et.rounds,
          };
        }
        // Candidate labels resolve at display time (5h): the option's
        // `text` stays the account id; `label` is the tagged display
        // name. Candidate lists are an always-tag context.
        const { displayNames } = await import('../../../../lib/core/identity/names');
        const ids = (poll.options ?? []).map((o: any) => o.text as string);
        const labels = await displayNames(serverView, ids, { alwaysTag: true, communityId: poll.communityId }).catch(() => new Map());
        for (const o of results.options ?? []) {
          const l = labels.get(o.text);
          if (l) o.label = l;
        }
        for (const o of poll.options ?? []) {
          const l = labels.get(o.text);
          if (l) o.label = l;
        }
      }
      if (poll.stage === 'removal' && typeof poll.proposalId === 'string') {
        const prop = await serverView.head('proposal', poll.proposalId).catch(() => undefined);
        const holderId = prop?.data?.removal?.holderId;
        (poll as any).removal = prop?.data?.removal;
        if (holderId) {
          const { displayNames } = await import('../../../../lib/core/identity/names');
          (poll as any).subjectLabel =
            (await displayNames(serverView, [holderId], { alwaysTag: true, communityId: poll.communityId })).get(holderId);
        }
      }
    } else {
      const allVotes = await voteStorage.getAll();
      const pollVotes = allVotes.filter((v: any) => v.pollId === poll.id);

      // Totals come from the shared computation (lib/poll-results) — the
      // public recount route returns exactly these numbers.
      results = await computePollResults(poll, pollVotes);
    }

    // A passing For/Against vote on an auto-submit proposal is also
    // determined here. The hook is idempotent and a no-op on open
    // sources; it must never block the status read.
    if (poll.proposalId && userId && results.governanceOutcome?.passed) {
      try {
        await ensureAutomaticSubmission(poll.proposalId, userId);
      } catch (error) {
        if (!(error instanceof SubmissionError)) console.error('Automatic submission failed:', error);
      }
    }

    /* 5b/H: deciding polls show the author's "for" argument beside the
     *  against column — for objection votes that is the revealed
     *  objection notes (no names), read off the consent poll's tally. */
    let argumentBlock: { for?: { text: string; authorId: string }; reply?: { text: string; authorId: string }; againstNotes: string[]; proposalAuthorId?: string } | undefined;
    if (poll.proposalId) {
      const { serverView } = await import('@/lib/records/server-view');
      const arg = await serverView.head('argument', `${poll.id}|for`).catch(() => undefined);
      // 5d: on a role-removal vote the holder's reply shows beside the
      // case for removal, at equal length.
      const reply = poll.stage === 'removal'
        ? await serverView.head('argument', `${poll.id}|reply`).catch(() => undefined)
        : undefined;
      const proposal = await serverView.head('proposal', poll.proposalId).catch(() => undefined);
      const againstNotes: string[] = [];
      const st = typeof poll.stage === 'string' ? poll.stage : undefined;
      if (st === 'objection-vote') {
        const { stageTally } = await import('../../../../lib/core/governance/flow');
        const lastConsent = (await serverView.heads('poll',
          (d: any) => d.proposalId === poll.proposalId && typeof d.id === 'string' &&
            d.id.split('|')[1] === 'consent').catch(() => []))
          .sort((a: any, b: any) => (a.timestamp ?? 0) - (b.timestamp ?? 0))
          .at(-1);
        if (lastConsent) {
          const tally = await stageTally(serverView, lastConsent, Date.now()).catch(() => null);
          for (const o of tally?.objections ?? []) {
            if (o.note) againstNotes.push(o.note);
          }
        }
      }
      argumentBlock = {
        ...(arg ? { for: { text: arg.data.text, authorId: arg.data.authorId } } : {}),
        ...(reply ? { reply: { text: reply.data.text, authorId: reply.data.authorId } } : {}),
        againstNotes,
        proposalAuthorId: proposal?.data.authorId,
      };
    }

    /* 5c/D: a choice-stage poll stores only the fixed options — the
     * counted alternatives are derived. Swap the displayed options for
     * the full ranked ballot (Original + options + alternatives +
     * Neither), supply the choice tally as the ranked result, and hand
     * back each option's published argument at equal weight. */
    let choiceBlock: any = undefined;
    let optionArguments: Record<string, { text: string; authorId: string }> = {};
    if (poll.stage === 'choice' && poll.proposalId) {
      const { serverView } = await import('@/lib/records/server-view');
      const flow = await import('../../../../lib/core/governance/flow');
      const { effectiveRules } = await import('../../../../lib/core/records/views');
      const proposal = await serverView.head('proposal', poll.proposalId);
      const rules = await effectiveRules(serverView, poll.communityId, Date.now());
      const signedPoll = await serverView.head('poll', poll.id);
      const ct = signedPoll
        ? await flow.choiceTally(serverView, signedPoll, rules, Date.now()).catch(() => null)
        : null;
      if (ct) {
        results.options = await Promise.all(ct.options.map(async (o) => {
          // proposerId lets the vote page offer the argument form to the
          // right member: fixed options belong to the proposal author,
          // an alternative to its writer, Neither to no one.
          let proposerId: string | undefined;
          if (o.kind === 'fixed') proposerId = proposal?.data?.authorId;
          else if (o.kind === 'alternative') {
            proposerId = (await serverView.head('alternative', o.id).catch(() => undefined))?.data?.authorId;
          }
          return { id: o.id, text: o.label, voteCount: null, proposerId };
        }));
        if (!ct.pending) {
          results.rankedResult = ct.result;
          choiceBlock = {
            adopted: ct.adopted,
            winnerLabel: ct.winnerLabel ?? null,
            decidedRound: ct.decidedRound ?? null,
            ballots: ct.counted,
            pairwiseVsNeither: ct.pairwiseVsNeither ?? null,
          };
        }
        for (const o of ct.options) {
          const arg = await serverView.head('argument', `${poll.id}|${o.id}`).catch(() => undefined);
          if (arg) optionArguments[o.id] = { text: arg.data.text, authorId: arg.data.authorId };
        }
      }
    }

    const { eligibleVoterIds: _eligible, ...safePoll } = poll;
    return NextResponse.json({
      ...safePoll,
      totalVotes: results.totalVotes,
      rankedResult: results.rankedResult,
      governanceOutcome: results.governanceOutcome,
      ruleApplied: results.ruleApplied,
      options: results.options,
      ...(anon ? { anon } : {}),
      ...(argumentBlock ? { argument: argumentBlock } : {}),
      ...(choiceBlock ? { choice: choiceBlock } : {}),
      ...(Object.keys(optionArguments).length ? { optionArguments } : {}),
    });
  } catch (error) {
    console.error('Failed to fetch poll:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// PATCH /api/polls/[id] - Update a poll (creator only)
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const poll = await pollStorage.get((await params).id);
    if (!poll) {
      return NextResponse.json({ error: 'Poll not found' }, { status: 404 });
    }
    if (poll.createdById !== session.user.id) {
      return NextResponse.json({ error: 'Only the creator can update this poll' }, { status: 403 });
    }

    const body = await request.json();
    const validation = updatePollSchema.safeParse(body);
    if (!validation.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: validation.error.format() },
        { status: 400 }
      );
    }
    const data = validation.data;

    // Options may arrive without ids; every option needs a unique stable
    // id — duplicate ids would let one choice count ballots cast for
    // another (and a missing id can never receive a vote).
    if (data.options) {
      const normalized = data.options.map((o) => ({ ...o, id: o.id ?? crypto.randomUUID() }));
      if (new Set(normalized.map((o) => o.id)).size !== normalized.length) {
        return NextResponse.json({ error: 'Option ids must be unique' }, { status: 400 });
      }
      (data as any).options = normalized;
    }

    // Once a vote is open (or has ballots), the question everyone saw is
    // fixed: only closing/archiving it is allowed.
    const hasVotes = (await voteStorage.getAll()).some((v: any) => v.pollId === poll.id);
    const alreadyOpen = poll.status === 'PUBLISHED' || hasVotes;
    if (alreadyOpen) {
      const keys = Object.keys(data);
      const onlyStatusNoop = keys.length === 1 && data.status === 'PUBLISHED';
      const closing = keys.length === 1 && (data.status === 'CLOSED' || data.status === 'ARCHIVED');
      if (!onlyStatusNoop && !closing) {
        return NextResponse.json(
          { error: 'Voting has opened, so only closing or archiving this vote is allowed' },
          { status: 409 }
        );
      }
    }

    // Publishing a community draft applies the same snapshot as creating
    // it published: electorate, rules, and the adopted voting period are
    // fixed when voting opens.
    let fields: Record<string, unknown> = { ...data };
    // A draft linked to a proposal can only publish as the immutable
    // For/Against governance ballot — re-validate the effective shape.
    const linkedProposalId = poll.proposalId;
    if (
      data.status === 'PUBLISHED' && poll.status === 'DRAFT' &&
      linkedProposalId && !linkedProposalId.startsWith('moderation:') && !linkedProposalId.startsWith('rules:')
    ) {
      const effectiveOptions = (data.options ?? poll.options ?? []).map((o: any) => (o.text ?? '').trim());
      const effectiveMin = data.minSelections ?? poll.minSelections;
      const effectiveMax = data.maxSelections ?? poll.maxSelections;
      if (
        poll.type !== 'SINGLE_CHOICE' ||
        effectiveOptions.length !== 2 ||
        !effectiveOptions.includes('For') ||
        !effectiveOptions.includes('Against') ||
        effectiveMin !== 1 ||
        effectiveMax !== 1
      ) {
        return NextResponse.json({ error: 'Proposal votes must be a single-choice For/Against ballot' }, { status: 400 });
      }
    }

    if (data.status === 'PUBLISHED' && poll.status === 'DRAFT' && poll.communityId) {
      const { serverView } = await import('@/lib/records/server-view');
      const { membersOf, effectiveRules } = await import('@/lib/records/governance');
      // The global community is virtual — no record; it is a public
      // community whose members are all known accounts.
      const community = poll.communityId === 'global'
        ? { id: 'global', visibility: 'public' } as any
        : await communityStorage.get(poll.communityId);
      if (!community) return NextResponse.json({ error: 'Community not found' }, { status: 404 });
      const memberSet = await membersOf(serverView, poll.communityId, Date.now());
      if (!memberSet.has(session.user.id)) {
        return NextResponse.json({ error: 'Only community members can open a vote here' }, { status: 403 });
      }
      const rules = await effectiveRules(serverView, poll.communityId, Date.now());
      // Public communities exclude members still in the join cooldown.
      const eligible = community.visibility === 'public'
        ? [...memberSet].filter(([id, joinedAt]) => Date.now() - (joinedAt as number) >= (rules.votingCooldownDays ?? 0) * 86400000).map(([id]) => id)
        : [...memberSet.keys()];
      const startDate = data.startDate && new Date(data.startDate).getTime() > Date.now()
        ? data.startDate
        : new Date().toISOString();
      fields = {
        ...data,
        startDate,
        endDate: votingEndsAt(startDate, rules.votingPeriodDays).toISOString(),
        eligibleVoterIds: eligible,
        eligibleVoterCount: eligible.length,
        ruleSnapshot: rules,
      };
    }

    const updated = await pollStorage.update(poll.id, fields);
    const { eligibleVoterIds: _eligible, ...safe } = updated ?? {};

    return NextResponse.json(safe);
  } catch (error) {
    console.error('Failed to update poll:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// DELETE /api/polls/[id] - Delete a poll (creator only)
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const poll = await pollStorage.get((await params).id);
    if (!poll) {
      return NextResponse.json({ error: 'Poll not found' }, { status: 404 });
    }
    if (poll.createdById !== session.user.id) {
      return NextResponse.json({ error: 'Only the creator can delete this poll' }, { status: 403 });
    }

    // A proposal's decision vote is signed history once voting opens:
    // it may close but must not leave the record on any device.
    if (poll.proposalId && poll.status !== 'DRAFT') {
      return NextResponse.json(
        { error: 'A decision vote stays on the record once voting has opened' },
        { status: 409 }
      );
    }

    // pollStorage.delete takes the logical poll id (it resolves the
    // content hashes itself) — a cid would match nothing and silently
    // delete zero records. Votes are separate objects and would
    // otherwise be orphaned (and receipts would outlive the ballot).
    const orphanedVotes = (await voteStorage.getAll()).filter((v: any) => v.pollId === poll.id);
    for (const vote of orphanedVotes) {
      await voteStorage.delete((vote as any).id);
    }
    await pollStorage.delete(poll.id);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    console.error('Failed to delete poll:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
