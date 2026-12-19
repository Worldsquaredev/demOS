import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { reportStorage, canReportTarget, REPORT_TARGET_TYPES, commentStorage } from '@/lib/hybrid-storage-social';
import { proposalStorage } from '@/lib/hybrid-storage-proposal';
import { pollStorage, voteStorage } from '@/lib/hybrid-storage-poll-vote';
import { electionStorage } from '@/lib/hybrid-storage-election';
import { moderationStatus } from '@/lib/moderation';
import { serverView } from '@/lib/records/server-view';
import { membersOf, effectiveRules, isMember as viewIsMember, placeOf } from '../../../lib/core/records/views';
import { resolveCommunityRules, evaluateBinaryDecision } from '../../../lib/core/records/rules';
import { v4 as uuidv4 } from 'uuid';
import { writeRecord, RecordRejected } from '@/lib/records/write';
import hybridStorage from '@/lib/hybrid-storage';
import { purgeEntries, purgeFromNode } from '@/lib/records/purge';
import { accountReviewId, accountReviewWindows, accountReviewOutcome, accountAppealEndsAt, accountRemovalAllowed } from '../../../lib/core/voting/review';

async function accountState(targetId: string) {
  const reviews = [];
  for (const n of [1, 2]) {
    const id = accountReviewId(targetId, n);
    const record = await serverView.head('account-review', id);
    if (!record) continue;
    reviews.push({ ...record.data, cid: record.cid,
      outcome: await accountReviewOutcome(serverView, id),
      appealEndsAt: new Date(accountAppealEndsAt(record.data)).toISOString(),
      evidence: (await Promise.all(record.data.evidenceIds.map((cid: string) => serverView.getByCid(cid)))).map(r => r?.data),
      responses: (await serverView.heads('account-review-response', d => d.reviewId === id)).map(r => r.data),
      ballots: (await serverView.heads('account-review-ballot', d => d.reviewId === id)).map(r => r.data),
      appeal: (await serverView.head('account-appeal', `account-appeal|${id}|${targetId}`))?.data ?? null,
    });
  }
  const removed = !!await serverView.head('account-removal', `account-removal|${targetId}`);
  return { targetId, status: removed ? 'removed' : reviews.length ? 'flagged' : 'clean', reviews,
    removalAllowed: await accountRemovalAllowed(serverView, targetId, Date.now()) };
}

async function createAccountReview(targetId: string, n = 1) {
  const id = accountReviewId(targetId, n);
  if (await serverView.head('account-review', id)) return id;
  const evidence = await serverView.heads('report', d => d.targetType === 'account' && d.targetId === targetId);
  await writeRecord({ type: 'account-review', id, targetId, evidenceIds: evidence.map(r => r.cid),
    ...accountReviewWindows(Date.now()), ...(n === 2 ? { appealOf: accountReviewId(targetId) } : {}) });
  return id;
}

const DAY = 24 * 60 * 60 * 1000;

const moderationKey = (targetId: string, targetType: string) => `moderation:${targetType}:${targetId}`;
// Engine shape (validators.ts poll): moderation review polls carry the
// id `moderation|{targetType}|{targetId}` so the removal vote binds to
// the flagged target and the reporter's `report` head.
const moderationPollId = (targetId: string, targetType: string) => `moderation|${targetType}|${targetId}`;

// The removal vote: any flagged content gets a community review poll —
// "Remove this?" For/Against, open for the community's voting period.
// Once closed, For>Against AND quorum ⇒ status 'removed' (computed on
// read; no separate apply step). Illegal content never gets a vote.
async function reviewPollFor(targetId: string, targetType: string) {
  return (await pollStorage.getAll()).find(
    (p: any) => p.id === moderationPollId(targetId, targetType) ||
      // Pre-engine stores may hold uuid-id polls keyed by proposalId.
      p.proposalId === moderationKey(targetId, targetType)
  ) ?? null;
}

// The community whose members review the flagged target — null for
// targets outside any community (their review poll fails closed with
// an empty electorate, same as the mobile node).
async function communityOfTarget(targetId: string, targetType: string): Promise<string | null> {
  const commOf = (o: any) => (o?.communityId ?? null) as string | null;
  switch (targetType) {
    case 'comment': {
      const comment = await commentStorage.get(targetId);
      if (!comment) return null;
      const parentId = comment.targetId ?? comment.proposalId ?? comment.pollId ?? comment.electionId;
      if (!parentId) return null;
      if (comment.proposalId || (comment.targetType ?? 'proposal') === 'proposal')
        return commOf(await proposalStorage.get(parentId));
      if (comment.targetType === 'poll') return commOf(await pollStorage.get(parentId));
      if (comment.targetType === 'election') return commOf(await electionStorage.get(parentId));
      return commOf(await proposalStorage.get(parentId));
    }
    case 'proposal': return commOf(await proposalStorage.get(targetId));
    case 'poll': return commOf(await pollStorage.get(targetId));
    case 'election': return commOf(await electionStorage.get(targetId));
    // Round three: a group's own members review a place-claim report.
    case 'community': return targetId;
    default: return null;
  }
}

// The electorate snapshot the engine requires on PUBLISHED polls:
// community members, minus public-community members inside the voting
// cooldown — the same rule the validator enforces on ingest.
async function reviewElectorate(communityId: string | null, at: number): Promise<string[]> {
  if (!communityId) return [];
  const comm = await serverView.head('community', communityId);
  if (!comm) return [];
  const members = await membersOf(serverView, communityId, at);
  if (comm.data?.visibility !== 'public') return [...members.keys()];
  const cooldown = resolveCommunityRules(members.size, comm.data?.rules).votingCooldownDays;
  const cutoff = at - cooldown * 24 * 60 * 60 * 1000;
  return [...members.entries()].filter(([, joinedAt]) => (joinedAt as number) <= cutoff).map(([id]) => id);
}

// M6b: the removal vote is decided only after its deadline. `decided`
// is false while the review is still open — the content stays flagged
// (or hidden for serious categories), never removed. Once closed it
// passes only on For > Against AND the community's own quorum among the
// snapshot electorate (poll.ruleSnapshot, else the community's rules at
// poll creation, else defaults for a null/global target).
async function removalOutcome(pollId: string, poll: any): Promise<{ decided: boolean; passed: boolean }> {
  const endMs = Date.parse(poll.endDate ?? '');
  if (!Number.isFinite(endMs) || Date.now() < endMs) return { decided: false, passed: false };
  const votes = (await voteStorage.getAll()).filter((v: any) => v.pollId === pollId);
  const forId = poll.options?.find((o: any) => o.text === 'For')?.id;
  const againstId = poll.options?.find((o: any) => o.text === 'Against')?.id;
  const forCount = votes.filter((v: any) => v.optionId === forId).length;
  const againstCount = votes.filter((v: any) => v.optionId === againstId).length;
  const ballotsCast = new Set(votes.map((v: any) => v.ballotId ?? v.id)).size;
  const eligibleCount = Array.isArray(poll.eligibleVoterIds) ? poll.eligibleVoterIds.length : 0;
  let quorumPercent = typeof poll.ruleSnapshot?.quorumPercent === 'number'
    ? poll.ruleSnapshot.quorumPercent : null;
  if (quorumPercent === null) {
    const createdMs = Date.parse(poll.createdAt ?? '') || undefined;
    const rules = poll.communityId
      ? await effectiveRules(serverView, poll.communityId, createdMs).catch(() => resolveCommunityRules(0))
      : resolveCommunityRules(0);
    quorumPercent = rules.quorumPercent;
  }
  const outcome = evaluateBinaryDecision({ forCount, againstCount, ballotsCast, eligibleCount, quorumPercent });
  return { decided: true, passed: outcome.passed };
}

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;
const CATEGORIES = ['hate', 'violence', 'illegal', 'harassment', 'spam', 'community-rule', 'place-claim'];
// Round three (ADR 079): 'place-claim' — "this group claims to speak for
// everyone in a place with its own government" — is the only report a
// group itself can receive, and it can only be made about a group.
const categoryFits = (targetType: string, category: string) =>
  (targetType === 'community') === (category === 'place-claim');

// GET /api/reports?targetId=<id> — flag summary + moderation status for a
// target. Public: whether content is flagged is itself transparency.
export async function GET(request: Request) {
  try {
    const targetId = new URL(request.url).searchParams.get('targetId');
    const targetType = new URL(request.url).searchParams.get('targetType') ?? 'comment';
    if (!(REPORT_TARGET_TYPES as readonly string[]).includes(targetType)) return NextResponse.json({ error: 'Invalid targetType' }, { status: 400 });

    // ?all=1 — the public moderation ledger: every report, reporter ids
    // stripped (transparency is about the action, not the person).
    if (!targetId && new URL(request.url).searchParams.get('all') === '1') {
      const all = await Promise.all((await reportStorage.getAll()).map(async ({ userId: _u, ...r }: any) => {
        if (r.targetType !== 'account') return r;
        const { reason: _reason, ...summary } = r;
        const state = await accountState(r.targetId);
        return { ...summary, status: state.status, outcomes: state.reviews.map(review => review.outcome) };
      }));
      // M6d (ADR 024/043): purge entries are attributed ledger rows —
      // "purged by {account}", fingerprint only. The purge records carry
      // no content, so these rows can leak nothing about the target.
      const purges = (await purgeEntries(serverView)).map((p) => ({
        kind: 'purge',
        id: p.data.id,
        targetType: p.data.targetType,
        targetId: p.data.targetId,
        targetCid: p.data.targetCid,
        category: 'illegal',
        sealed: p.data.sealed === true,
        authorId: p.data.authorId,
        reason: null,
        createdAt: p.data.createdAt,
      }));
      all.push(...purges);
      all.sort((a: any, b: any) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
      return NextResponse.json({ data: all.slice(0, 200) });
    }

    if (!targetId) return NextResponse.json({ error: 'targetId is required' }, { status: 400 });
    if (targetType === 'account') return NextResponse.json(await accountState(targetId));
    const reports = await reportStorage.forTarget(targetId, targetType);
    const reviewPoll = await reviewPollFor(targetId, targetType);
    const outcome = reviewPoll ? await removalOutcome(reviewPoll.id, reviewPoll) : { decided: false, passed: false };
    if (targetType === 'community') {
      // A group is never removed or hidden by a report: the public label
      // is the report count, and a passed review makes it a place group.
      const place = await placeOf(serverView, targetId).catch(() => null);
      return NextResponse.json({
        status: reports.length ? 'flagged' : 'clean', categories: reports.length ? ['place-claim'] : [],
        count: reports.length, place,
        reviewPollId: reviewPoll?.id ?? null,
        reviewEndsAt: reviewPoll?.endDate ?? null,
        reviewOpen: !!reviewPoll && !outcome.decided,
        reviewFailed: outcome.decided && !place,
      });
    }
    const { status, categories } = moderationStatus(reports, outcome.passed);
    return NextResponse.json({
      status, categories, count: reports.length,
      reviewPollId: reviewPoll?.id ?? null,
      // Ledger/UI display: while the review is open the result is
      // undecided; a closed review that failed leaves the content flagged.
      reviewEndsAt: reviewPoll?.endDate ?? null,
      reviewOpen: !!reviewPoll && !outcome.decided,
      reviewFailed: outcome.decided && !outcome.passed,
    });
  } catch (error) {
    console.error('Error fetching reports:', error);
    return NextResponse.json({ error: 'Failed to fetch reports' }, { status: 500 });
  }
}

// POST /api/reports — flag content. Body: { targetId, targetType, category, reason? }
export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return NextResponse.json({ error: 'Sign in to report' }, { status: 401 });

    const { targetId, targetType, category, reason, action, reviewId, body, choice } = await request.json();
    // M6d (ADR 024/043): "Purge from this node" — a sovereign local
    // refuse+delete on illegal-flagged content. Requires an existing
    // member 'illegal' report (the same evidence the engine demands for
    // sealed targets; kept uniform for plaintext too). The purge record
    // carries the fingerprint only; the held copies are deleted locally.
    if (action === 'purge' && typeof targetId === 'string' &&
        (REPORT_TARGET_TYPES as readonly string[]).includes(targetType) && targetType !== 'account') {
      const illegal = (await reportStorage.forTarget(targetId, targetType))
        .some((r: any) => r.category === 'illegal');
      if (!illegal) return NextResponse.json({ error: 'An illegal-content report is required first' }, { status: 400 });
      const head = await serverView.head(targetType, targetId);
      if (!head) return NextResponse.json({ error: 'Target not found' }, { status: 404 });
      const raw = await hybridStorage.get(head.cid).catch(() => undefined);
      const sealed = (raw?.data as { type?: string } | undefined)?.type === 'private-envelope';
      const purge = await purgeFromNode({
        targetCid: head.cid, targetType, targetId, sealed,
      });
      return NextResponse.json({
        purge: { id: purge.data.id, targetCid: purge.data.targetCid, sealed },
        status: 'purged',
      }, { status: 201 });
    }
    if (targetType === 'account' && typeof targetId === 'string' && action) {
      if (action === 'review2') await createAccountReview(targetId, 2);
      else if (action === 'remove') await writeRecord({ type: 'account-removal', id: `account-removal|${targetId}`, targetId });
      else {
        if (![accountReviewId(targetId), accountReviewId(targetId, 2)].includes(reviewId)) return NextResponse.json({ error: 'Invalid review' }, { status: 400 });
        const types: Record<string, string> = { response: 'account-review-response', ballot: 'account-review-ballot', appeal: 'account-appeal' };
        if (!types[action]) return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
        await writeRecord({ type: types[action], id: `${action === 'appeal' ? 'account-appeal' : 'account-review'}|${reviewId}|${userId}`, reviewId, ...(action === 'response' ? { body } : action === 'ballot' ? { choice } : {}) });
      }
      return NextResponse.json(await accountState(targetId), { status: 201 });
    }
    if (typeof targetId !== 'string' || !targetId || !CATEGORIES.includes(category) ||
      !(REPORT_TARGET_TYPES as readonly string[]).includes(targetType) || !categoryFits(targetType, category)) {
      return NextResponse.json({ error: 'targetId and a valid category are required' }, { status: 400 });
    }

    if (!(await canReportTarget(targetId, targetType, userId, session?.user?.email))) {
      return NextResponse.json({ error: 'Target not found' }, { status: 404 });
    }

    const report = await reportStorage.create(userId, {
      targetId, targetType: targetType ?? 'comment', category,
      reason: typeof reason === 'string' ? reason.slice(0, 500) : null,
    });
    if (targetType === 'account') {
      await createAccountReview(targetId);
      return NextResponse.json({ report, ...await accountState(targetId) }, { status: 201 });
    }
    const reports = await reportStorage.forTarget(targetId, targetType);
    const { status, categories } = moderationStatus(reports);

    // Spawn the community removal vote when content first becomes
    // reviewable — flagged (soft-hide) or hard-hidden for hate/violence.
    // 'illegal' stays off the ballot: crimes aren't decided by vote.
    let reviewPoll = await reviewPollFor(targetId, targetType);
    // A group's place-claim review is opened by a member (the engine
    // requires it), and never for a group that already is a place group.
    const canOpenReview = targetType !== 'community' ||
      ((await viewIsMember(serverView, targetId, userId).catch(() => false)) &&
        !(await placeOf(serverView, targetId).catch(() => null)));
    if (!reviewPoll && canOpenReview && status !== 'clean' && !categories.includes('illegal')) {
      // Engine-required shape (validators.ts): the poll id binds the
      // flagged target, a `report` head by this user must exist (it
      // does — written above), options are exactly For/Against, the
      // endDate is the community's voting period out from creation
      // (defaults for a null/global target), and PUBLISHED polls need an
      // electorate snapshot plus a matching ruleSnapshot.
      const pollId = moderationPollId(targetId, targetType);
      const nowMs = Date.now();
      const now = new Date(nowMs).toISOString();
      const communityId = await communityOfTarget(targetId, targetType);
      const rules = communityId
        ? await effectiveRules(serverView, communityId, nowMs).catch(() => resolveCommunityRules(0))
        : resolveCommunityRules(0);
      const placeReview = targetType === 'community';
      reviewPoll = {
        id: pollId,
        title: placeReview
          ? 'Does this group speak for everyone in a place with its own government?'
          : 'Remove flagged content?',
        description: placeReview
          ? 'A member reported that this group claims to speak for everyone in a place with its own government (a city, county, state or province, country, tribal nation or region). For: it becomes a place group for good — its decisions are advisory and its rules are fixed so it stays open and fair to newcomers. Against: it stays a group that decides for its own members.'
          : `Content was flagged for: ${categories.join(', ')}. Should it be removed? (Target: ${targetType ?? 'comment'} ${targetId})`,
        type: 'SINGLE_CHOICE',
        status: 'PUBLISHED',
        isPublic: true,
        isAnonymous: false,
        // M4b: moderation review polls stay attributed — the community
        // must see who votes against removal.
        anonymous: false,
        startDate: null,
        endDate: new Date(nowMs + rules.votingPeriodDays * DAY).toISOString(),
        minSelections: 1,
        maxSelections: 1,
        tags: [],
        communityId,
        // The validator verifies ruleSnapshot against effectiveRules for
        // any real (or the virtual global) community — only set it then.
        ...(communityId ? { ruleSnapshot: rules } : {}),
        eligibleVoterIds: await reviewElectorate(communityId, Date.now()),
        options: [
          { id: uuidv4(), text: 'For' },
          { id: uuidv4(), text: 'Against' },
        ],
        createdById: userId,
        createdAt: now,
        updatedAt: now,
      } as any;
      await pollStorage.put(pollId, reviewPoll);
    }

    return NextResponse.json({
      report, status, categories,
      reviewPollId: reviewPoll?.id ?? null,
    }, { status: 201 });
  } catch (error) {
    if (error instanceof RecordRejected) return NextResponse.json({ error: error.reason }, { status: 403 });
    console.error('Error creating report:', error);
    return NextResponse.json({ error: 'Failed to create report' }, { status: 500 });
  }
}
