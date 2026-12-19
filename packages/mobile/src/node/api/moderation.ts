/**
 * M5d moderation — port of demos/app/api/reports/route.ts,
 * demos/app/lib/moderation.ts and the report half of
 * lib/hybrid-storage-social.ts (REPORT_TARGET_TYPES, canReportTarget,
 * reportStorage). The moderation model is ported verbatim:
 *
 *   clean    — no flags
 *   flagged  — ≥1 flag on a non-hide category → soft-hide
 *   hidden   — 'illegal' on first flag, OR 'hate'/'violence' at ≥3
 *              distinct reporters → never rendered
 *   removed  — the closed removal poll passed For > Against + quorum
 *
 * Two deliberate divergences forced by the engine (validators.ts):
 *  - The review poll's id is `moderation|<targetType>|<targetId>` (the
 *    engine's own moderation-poll format — the report head
 *    `report|<tt>|<tid>|<author>` must exist first, and it does because
 *    we just wrote it). The web links the poll through
 *    `proposalId = 'moderation:<tt>:<tid>'`, which the engine would
 *    reject as a missing-proposal reference; look-ups below accept
 *    BOTH spellings so web-created polls resolve too.
 *  - The engine requires every PUBLISHED poll to carry an
 *    eligibleVoterIds array. The web's review poll has none (any
 *    member can vote); on mobile the poll snapshots the community's
 *    members at creation — the same electorate model every other
 *    community poll uses — and for public communities applies the
 *    validator's own voting-cooldown exclusion so the write validates.
 *    A target with no communityId gets an empty electorate: the poll
 *    exists but cannot pass — fails closed, never silently open.
 *
 * M6b: the review poll carries a real deadline (the community's
 * votingPeriodDays from creation; defaults when there is no community)
 * and removal is decided only after it closes — For > Against AND the
 * community's quorum among the snapshot electorate. Legacy endDate:null
 * review polls never decide (and fail new ingest — the alpha cutover).
 */
import { accountReviewId, accountReviewWindows, accountReviewOutcome, accountAppealEndsAt, accountRemovalAllowed } from '../../vendor/core/voting/review';
import type { ReplicaView } from '../../vendor/core/records/types';
import { membersOf, pollBallots, effectiveRules, isMember as viewIsMember, placeOf, type PlaceStatus } from '../../vendor/core/records/views';
import { resolveCommunityRules, evaluateBinaryDecision } from '../../vendor/core/records/rules';
import { writeRecord, RecordRejected } from '../write';
import {
  ApiError, me, memberOf, uuid, view,
} from './common';
import { _storage } from '../node';
import { projectEnvelope } from '../envelopes';
import { purgedCids } from '../../vendor/core/records/purge';
import { canReadProposal } from './proposals';
import {
  canViewPoll, canViewElection, ineligibleReason, votingClosedReason,
} from './votes';

/* ------------------------- web constants, verbatim ------------------------- */

export const REPORT_TARGET_TYPES = ['comment', 'proposal', 'poll', 'election', 'submission', 'account', 'community'] as const;
export type ReportTargetType = (typeof REPORT_TARGET_TYPES)[number];

/** api/reports/route.ts CATEGORIES. */
export const REPORT_CATEGORIES = [
  'hate', 'violence', 'illegal', 'harassment', 'spam', 'community-rule', 'place-claim',
] as const;
/** Round three (ADR 079): 'place-claim' is the only report a group can
 *  receive, and it can only be made about a group (web categoryFits). */
const categoryFits = (targetType: string, category: string) =>
  (targetType === 'community') === (category === 'place-claim');
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

/** moderation/page.tsx LABELS — heading case, used by chips + ledger. */
export const REPORT_LABELS: Record<string, string> = {
  hate: 'Hate speech',
  violence: 'Calls for violence',
  illegal: 'Illegal content',
  harassment: 'Harassment',
  spam: 'Spam',
  'community-rule': 'Community rules',
  'place-claim': 'Claims to speak for a place',
};

/** components/moderated-content.tsx LABELS — lowercase inline form. */
export const REPORT_LABELS_INLINE: Record<string, string> = {
  hate: 'hate speech',
  violence: 'calls for violence',
  illegal: 'illegal content',
  harassment: 'harassment',
  spam: 'spam',
  'community-rule': 'community rules',
  'place-claim': 'a claim to speak for a place',
};

/* --------------------------- lib/moderation.ts ---------------------------- */

export type ModerationStatus = 'clean' | 'flagged' | 'hidden' | 'removed';

const HARD_HIDE_THRESHOLD = 3; // distinct reporters for hate/violence

/** Verbatim port of demos/app/lib/moderation.ts moderationStatus. */
export function moderationStatus(
  reports: Array<{ category?: string; userId?: string }>,
  removalPassed = false,
): { status: ModerationStatus; categories: string[] } {
  if (removalPassed) return { status: 'removed', categories: [] };
  const categories = [...new Set(reports.map((r) => r.category ?? 'community-rule'))];
  const distinct = new Set(reports.map((r) => r.userId)).size;

  if (categories.includes('illegal')) {
    return { status: 'hidden', categories };
  }
  const serious = categories.some((c) => c === 'hate' || c === 'violence');
  if (serious && distinct >= HARD_HIDE_THRESHOLD) {
    return { status: 'hidden', categories };
  }
  if (reports.length > 0) return { status: 'flagged', categories };
  return { status: 'clean', categories };
}

/* --------------------------- storage equivalents --------------------------- */

/** reportStorage.forTarget — live report heads on the target. */
async function reportsForTarget(v: ReplicaView, targetId: string, targetType?: string) {
  return (await v.heads('report'))
    .map((r) => r.data)
    .filter((r: any) => r.targetId === targetId &&
      (!targetType || (r.targetType ?? 'comment') === targetType));
}

const moderationKey = (targetId: string, targetType: string) => `moderation:${targetType}:${targetId}`;
const moderationId = (targetId: string, targetType: string) => `moderation|${targetType}|${targetId}`;

/** The community removal poll for a target — accepts the engine's
 *  `moderation|…` id (mobile writes) AND the web's `moderation:…`
 *  proposalId (records synced from a demOS server). */
async function reviewPollFor(v: ReplicaView, targetId: string, targetType: string) {
  const id = moderationId(targetId, targetType);
  const key = moderationKey(targetId, targetType);
  return (await v.heads('poll')).find(
    (p) => p.data.id === id || p.data.proposalId === key,
  ) ?? null;
}

/** removalOutcome — M6b, mirrors api/reports/route.ts: undecided while
 *  the review is open; once past endDate it passes only on For > Against
 *  AND quorum (ruleSnapshot, else the community's rules at creation,
 *  else defaults for a null/global target). */
async function removalOutcome(v: ReplicaView, poll: any): Promise<{ decided: boolean; passed: boolean }> {
  const endMs = Date.parse(poll.endDate ?? '');
  if (!Number.isFinite(endMs) || Date.now() < endMs) return { decided: false, passed: false };
  const ballots = await pollBallots(v, poll.id);
  const forId = poll.options?.find((o: any) => o.text === 'For')?.id;
  const againstId = poll.options?.find((o: any) => o.text === 'Against')?.id;
  const forCount = ballots.filter((b) => (b.data.selections ?? []).includes(forId)).length;
  const againstCount = ballots.filter((b) => (b.data.selections ?? []).includes(againstId)).length;
  const eligibleCount = Array.isArray(poll.eligibleVoterIds) ? poll.eligibleVoterIds.length : 0;
  let quorumPercent = typeof poll.ruleSnapshot?.quorumPercent === 'number'
    ? poll.ruleSnapshot.quorumPercent : null;
  if (quorumPercent === null) {
    const createdMs = Date.parse(poll.createdAt ?? '') || undefined;
    const rules = poll.communityId
      ? await effectiveRules(v, poll.communityId, createdMs).catch(() => resolveCommunityRules(0))
      : resolveCommunityRules(0);
    quorumPercent = rules.quorumPercent;
  }
  const outcome = evaluateBinaryDecision({
    forCount, againstCount, ballotsCast: ballots.length, eligibleCount, quorumPercent,
  });
  return { decided: true, passed: outcome.passed };
}

/* ------------------------------ canReportTarget ---------------------------- */

/** Whether `my` may read this target — the visibility half of the web's
 *  canReportTarget (the report itself stays public on the ledger). */
async function canReadTarget(v: ReplicaView, targetType: string, targetId: string, my: string): Promise<boolean> {
  if (targetType === 'proposal') {
    return !!(await v.head('proposal', targetId).catch(() => undefined)) && canReadProposal(targetId);
  }
  if (targetType === 'poll') {
    const h = await v.head('poll', targetId).catch(() => undefined);
    return !!h && canViewPoll(v, h.data, my);
  }
  if (targetType === 'election') {
    const h = await v.head('election', targetId).catch(() => undefined);
    return !!h && canViewElection(v, h.data, my, Date.now());
  }
  if (targetType === 'comment') {
    const c = await v.head('comment', targetId).catch(() => undefined);
    if (!c) return false;
    const d = c.data;
    const parentId = d.targetId ?? d.proposalId ?? d.pollId ?? d.electionId ?? d.submissionId;
    if (!parentId) return false;
    // canReadCommentTarget: the parent's own readability decides.
    if (await v.head('proposal', parentId).catch(() => undefined)) return canReadProposal(parentId);
    const poll = await v.head('poll', parentId).catch(() => undefined);
    if (poll) return canViewPoll(v, poll.data, my);
    const election = await v.head('election', parentId).catch(() => undefined);
    if (election) return canViewElection(v, election.data, my, Date.now());
    return false;
  }
  // 'submission' — institutions are not modelled on mobile yet.
  return false;
}

/** canReportTarget port: the target must exist in this node's view and
 *  be readable by the reporting account. Returns false like the web's
 *  404 — an unreadable target is indistinguishable from a missing one. */
export async function canReportTarget(targetId: string, targetType: string): Promise<boolean> {
  const my = me();
  if (!my) return false;
  const v = view();
  if (targetType === 'account') return (await v.heads('sigchain-link', d => d.op === 'genesis' && d.accountId === targetId)).length > 0;
  if (targetType === 'community') return targetId !== 'global' && !!(await v.head('community', targetId).catch(() => undefined));
  const head = await v.head(targetType, targetId).catch(() => undefined);
  if (!head) return false;
  return canReadTarget(v, targetType, targetId, my);
}

/* --------------------------------- API ------------------------------------ */

export interface ReportResult {
  report: any;
  status: ModerationStatus;
  categories: string[];
  reviewPollId: string | null;
}

const wrapRejected = (e: unknown): never => {
  if (e instanceof RecordRejected) {
    throw new ApiError(e.reason === 'device-locked' ? 'device-locked' : 'rejected', e.reason);
  }
  throw e;
};

/** The electorate the engine needs on a PUBLISHED poll: the community's
 *  members at creation; for public communities the validator's own
 *  voting-cooldown rule excludes brand-new members (they'd otherwise
 *  make the write fail 'cooldown-violation'). */
async function moderationElectorate(v: ReplicaView, communityId: string, now: number): Promise<string[]> {
  const comm = await v.head('community', communityId).catch(() => undefined);
  const members = await membersOf(v, communityId, now).catch(() => new Map<string, number>());
  const all = [...members.entries()];
  // 'global' is virtual and public — the engine applies its cooldown rule.
  if (comm?.data?.visibility === 'public' || (!comm && communityId === 'global')) {
    const cooldown = resolveCommunityRules(members.size, comm?.data?.rules).votingCooldownDays;
    const cutoff = now - cooldown * 86400000;
    return all.filter(([, joinedAt]) => joinedAt <= cutoff).map(([id]) => id);
  }
  return all.map(([id]) => id);
}

/** POST /api/reports — flag content. One flag per account per target:
 *  a repeat flag is a no-op and the first one stands (reportStorage.create).
 *  When the report first makes the content reviewable, the attributed
 *  For/Against review poll is created exactly like the web POST does —
 *  'illegal' never gets a vote. */
export async function reportContent(
  targetId: string, targetType: string, category: string, reason?: string,
): Promise<ReportResult> {
  const my = me();
  if (!my) throw new ApiError('device-locked', 'Sign in to report');
  if (typeof targetId !== 'string' || !targetId ||
    !(REPORT_CATEGORIES as readonly string[]).includes(category) ||
    !(REPORT_TARGET_TYPES as readonly string[]).includes(targetType) || !categoryFits(targetType, category)) {
    // Web 400 text.
    throw new ApiError('invalid', 'targetId and a valid category are required');
  }
  if (!(await canReportTarget(targetId, targetType))) {
    throw new ApiError('not-found', 'Target not found');
  }

  const v = view();
  const id = `${targetType}|${targetId}|${my}`;
  let report: any = (await v.head('report', id).catch(() => undefined))?.data;
  if (!report) {
    const data = {
      type: 'report' as const, id,
      targetId, targetType,
      category,
      reason: typeof reason === 'string' ? reason.slice(0, 500) : null,
      accountId: my, userId: my,
    };
    try {
      report = (await writeRecord(data)).data;
    } catch (e) { wrapRejected(e); }
  }

  if (targetType === 'account') {
    await createAccountReview(targetId);
    return { report, status: (await accountReviewState(targetId)).removed ? 'removed' : 'flagged', categories: [category], reviewPollId: null };
  }
  const reports = await reportsForTarget(v, targetId, targetType);
  const { status, categories } = moderationStatus(reports);

  // Spawn the community removal vote when content first becomes
  // reviewable — flagged (soft-hide) or hard-hidden for hate/violence.
  // 'illegal' stays off the ballot: crimes aren't decided by vote.
  let reviewPoll = await reviewPollFor(v, targetId, targetType);
  const placeReview = targetType === 'community';
  // A group's place-claim review is opened by a member (the engine
  // requires it), never for a group that already is a place group.
  const canOpenReview = !placeReview ||
    ((await viewIsMember(v, targetId, my).catch(() => false)) && !(await placeOf(v, targetId).catch(() => null)));
  if (!reviewPoll && canOpenReview && status !== 'clean' && !categories.includes('illegal')) {
    const target = await v.head(targetType, targetId).catch(() => undefined);
    const communityId = placeReview ? targetId : (target?.data?.communityId as string | undefined) ?? null;
    // 'global' is virtual — it counts as a community without a record.
    const hasCommunity = !!communityId &&
      (communityId === 'global' || !!(await v.head('community', communityId).catch(() => undefined)));
    const now = Date.now();
    // M6b: the deadline is the community's voting period out from
    // creation (defaults for no community); ruleSnapshot only when a
    // real (or the virtual global) community exists — the validator
    // verifies it against effectiveRules.
    const rules = hasCommunity
      ? await effectiveRules(v, communityId!, now).catch(() => resolveCommunityRules(0))
      : resolveCommunityRules(0);
    const data = {
      type: 'poll' as const,
      id: moderationId(targetId, targetType),
      // Web title/description, verbatim.
      title: placeReview
        ? 'Does this group speak for everyone in a place with its own government?'
        : 'Remove flagged content?',
      description: placeReview
        ? 'A member reported that this group claims to speak for everyone in a place with its own government (a city, county, state or province, country, tribal nation or region). For: it becomes a place group for good — its decisions are advisory and its rules are fixed so it stays open and fair to newcomers. Against: it stays a group that decides for its own members.'
        : `Content was flagged for: ${categories.join(', ')}. Should it be removed? (Target: ${targetType} ${targetId})`,
      pollType: 'SINGLE_CHOICE',
      status: 'PUBLISHED',
      isPublic: true,
      isAnonymous: false,
      // M4b: moderation review polls stay attributed — the community
      // must see who votes against removal.
      anonymous: false,
      startDate: null,
      endDate: new Date(now + rules.votingPeriodDays * 86400000).toISOString(),
      minSelections: 1,
      maxSelections: 1,
      tags: [],
      communityId: hasCommunity ? communityId : null,
      ...(hasCommunity ? { ruleSnapshot: rules } : {}),
      // Engine-required electorate (web has none — see file header):
      // the members now; the engine treats it as the snapshot.
      eligibleVoterIds: hasCommunity ? await moderationElectorate(v, communityId!, now) : [],
      options: [
        { id: uuid(), text: 'For' },
        { id: uuid(), text: 'Against' },
      ],
      createdById: my,
    };
    try {
      await writeRecord(data);
      reviewPoll = await reviewPollFor(v, targetId, targetType);
    } catch (e) { wrapRejected(e); }
  }

  return { report, status, categories, reviewPollId: reviewPoll?.data?.id ?? null };
}

export async function createAccountReview(targetId: string, n = 1) {
  const v = view(); const id = accountReviewId(targetId, n);
  if (await v.head('account-review', id)) return id;
  const reports = await v.heads('report', d => d.targetType === 'account' && d.targetId === targetId);
  try {
    await writeRecord({ type: 'account-review', id, targetId, evidenceIds: reports.map(r => r.cid),
      ...accountReviewWindows(Date.now()), ...(n === 2 ? { appealOf: accountReviewId(targetId) } : {}) });
  } catch (e) { wrapRejected(e); }
  return id;
}

export async function accountReviewState(targetId: string) {
  const v = view(); const reviews = [];
  for (const n of [1, 2]) {
    const id = accountReviewId(targetId, n); const record = await v.head('account-review', id);
    if (!record) continue;
    reviews.push({ ...record.data, cid: record.cid, id,
      outcome: await accountReviewOutcome(v, id),
      appealEndsAt: new Date(accountAppealEndsAt(record.data)).toISOString(),
      evidence: (await Promise.all(record.data.evidenceIds.map((cid: string) => v.getByCid(cid)))).map(r => r?.data),
      responses: (await v.heads('account-review-response', d => d.reviewId === id)).map(r => r.data),
      ballots: (await v.heads('account-review-ballot', d => d.reviewId === id)).map(r => r.data),
      appeal: (await v.head('account-appeal', `account-appeal|${id}|${targetId}`))?.data ?? null,
    });
  }
  return { targetId, reviews, removed: !!await v.head('account-removal', `account-removal|${targetId}`),
    removalAllowed: await accountRemovalAllowed(v, targetId, Date.now()) };
}

export async function accountReviewAction(targetId: string, reviewId: string, action: 'response' | 'ballot' | 'appeal' | 'remove', value?: string) {
  const author = me(); if (!author) throw new ApiError('device-locked');
  if (![accountReviewId(targetId), accountReviewId(targetId, 2)].includes(reviewId)) throw new ApiError('invalid');
  const types = { response: 'account-review-response', ballot: 'account-review-ballot', appeal: 'account-appeal', remove: 'account-removal' };
  try {
    await writeRecord({ type: types[action],
      id: action === 'remove' ? `account-removal|${targetId}` : `${action === 'appeal' ? 'account-appeal' : 'account-review'}|${reviewId}|${author}`,
      ...(action === 'remove' ? { targetId } : { reviewId }),
      ...(action === 'response' ? { body: value } : action === 'ballot' ? { choice: value } : {}) });
  } catch (e) { wrapRejected(e); }
  return accountReviewState(targetId);
}

export interface ReportSummary {
  status: ModerationStatus;
  categories: string[];
  count: number;
  reviewPollId: string | null;
  /** M6b: the review deadline; open while undecided; failed when the
   *  closed vote did not pass (content stays flagged/hidden). */
  reviewEndsAt: string | null;
  reviewOpen: boolean;
  reviewFailed: boolean;
  /** Round three: for a group, whether it is (now) a place group. */
  place?: PlaceStatus | null;
}

/** GET /api/reports?targetId=… — flag summary + moderation status. */
export async function reportSummary(targetId: string, targetType: string): Promise<ReportSummary> {
  if (!(REPORT_TARGET_TYPES as readonly string[]).includes(targetType)) {
    throw new ApiError('invalid', 'Invalid targetType');
  }
  const v = view();
  const reports = await reportsForTarget(v, targetId, targetType);
  if (targetType === 'account') {
    const state = await accountReviewState(targetId);
    const r = state.reviews[state.reviews.length - 1];
    return { status: state.removed ? 'removed' : reports.length ? 'flagged' : 'clean', categories: [], count: reports.length,
      reviewPollId: null, reviewEndsAt: r?.voteEndsAt ?? null, reviewOpen: !!r?.outcome.pending,
      reviewFailed: !!r && !r.outcome.pending && !r.outcome.passed };
  }
  const reviewPoll = await reviewPollFor(v, targetId, targetType);
  const outcome = reviewPoll ? await removalOutcome(v, reviewPoll.data) : { decided: false, passed: false };
  if (targetType === 'community') {
    // A group is never removed or hidden by a report (web parity).
    const place = await placeOf(v, targetId).catch(() => null);
    return {
      status: reports.length ? 'flagged' : 'clean', categories: reports.length ? ['place-claim'] : [],
      count: reports.length, place, reviewPollId: reviewPoll?.data?.id ?? null,
      reviewEndsAt: reviewPoll?.data?.endDate ?? null,
      reviewOpen: !!reviewPoll && !outcome.decided,
      reviewFailed: outcome.decided && !place,
    };
  }
  const { status, categories } = moderationStatus(reports, outcome.passed);
  return {
    status, categories, count: reports.length, reviewPollId: reviewPoll?.data?.id ?? null,
    reviewEndsAt: reviewPoll?.data?.endDate ?? null,
    reviewOpen: !!reviewPoll && !outcome.decided,
    reviewFailed: outcome.decided && !outcome.passed,
  };
}

/* ------------------ M6d content-purge (ADR 024/043) ------------------ */

/**
 * "Purge from this node" — the mobile port of POST /api/reports
 * {action:'purge'}. Writes this node's fingerprint-only content-purge
 * and deletes every held copy of the target (the addressed version,
 * sibling versions, and — for sealed targets — every held envelope
 * projecting this record). Requires an existing member 'illegal'
 * report on the target, as the web route does. The purge compels THIS
 * node only; deleting is strictly local.
 */
export async function purgeFromNode(
  targetId: string, targetType: string,
): Promise<{ id: string; targetCid: string; sealed: boolean }> {
  const my = me();
  if (!my) throw new ApiError('device-locked');
  if (!(REPORT_TARGET_TYPES as readonly string[]).includes(targetType) || targetType === 'account') {
    throw new ApiError('invalid', 'Invalid targetType');
  }
  const v = view();
  const illegal = (await reportsForTarget(v, targetId, targetType))
    .some((r: any) => r.category === 'illegal');
  if (!illegal) throw new ApiError('invalid', 'An illegal-content report is required first');
  const head = await v.head(targetType, targetId);
  if (!head) throw new ApiError('not-found', 'Target not found');
  const raw = await _storage.get(head.cid).catch(() => undefined);
  const sealed = (raw?.data as { type?: string } | undefined)?.type === 'private-envelope';
  let signed;
  try {
    signed = await writeRecord({
      type: 'content-purge',
      id: `content-purge|${head.cid}|${my}`,
      targetCid: head.cid,
      targetType, targetId,
      category: 'illegal',
      sealed,
    });
  } catch (e) { wrapRejected(e); }
  const doomed = new Set<string>([head.cid]);
  for (const o of await _storage.query({ type: targetType } as never) as any[]) {
    if (o.data?.id === targetId) doomed.add(o.cid);
  }
  if (sealed) {
    for (const env of await _storage.query({ type: 'private-envelope' } as never) as any[]) {
      const proj = await projectEnvelope(_storage, env).catch(() => null);
      if (proj && proj.data?.type === targetType && proj.data?.id === targetId) {
        doomed.add(env.cid);
      }
    }
  }
  for (const cid of doomed) await _storage.delete(cid).catch(() => {});
  return { id: signed!.data.id, targetCid: head.cid, sealed };
}

/** The fingerprint set this node honors — purges authored by the
 *  account operating it (empty while locked). */
export async function nodePurgedCids(): Promise<Set<string>> {
  return purgedCids(view(), me());
}

export interface LedgerEntry {
  id: string;
  targetId: string;
  targetType: string;
  category: string;
  reason: string | null;
  createdAt?: string;
  [k: string]: unknown;
}

/** GET /api/reports?all=1 — the public moderation ledger: every report,
 *  `userId` stripped exactly like the web's projection (transparency is
 *  about the action, not the person), newest first, capped at 200. */
export async function moderationLedger(): Promise<LedgerEntry[]> {
  const all = await Promise.all((await view().heads('report')).map(async (r) => {
    const { userId: _u, ...rest } = r.data as any;
    if (rest.targetType === 'account') {
      const state = await accountReviewState(rest.targetId);
      return { ...rest, reason: null, status: state.removed ? 'removed' : 'flagged',
        outcomes: state.reviews.map(review => review.outcome) } as LedgerEntry;
    }
    return rest as LedgerEntry;
  }));
  // M6d: purge entries are attributed ledger rows — "purged by
  // {account}", fingerprint only. Purge records carry no content, so
  // these rows can leak nothing about the target.
  const purges = (await view().heads('content-purge')).map((p) => ({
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
  }) as LedgerEntry);
  all.push(...purges);
  all.sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
  return all.slice(0, 200);
}

/* ------------------------ attributed review-poll vote ------------------------ */

/**
 * The only attributed ballot on mobile (ADR 037): For/Against on a
 * moderation review poll, recorded against this account — a versioned
 * `ballot` record `${pollId}|${accountId}` like the web's attributed
 * branch of POST /api/polls/[id]/vote. Re-casting writes a new version
 * under previousCid (LWW head = the latest position).
 * Anonymous polls are refused — they take castAnonVote's path.
 */
export async function castAttributedVote(pollId: string, optionId: string): Promise<{ receipt: string }> {
  const my = me();
  if (!my) throw new ApiError('device-locked');
  const v = view();
  const rec = await v.head('poll', pollId);
  if (!rec) throw new ApiError('not-found');
  const d = rec.data;
  if (!(await canViewPoll(v, d, my))) throw new ApiError('not-found');
  const isModeration =
    String(d.id).startsWith('moderation|') ||
    String(d.proposalId ?? '').startsWith('moderation:');
  if (d.anonymous === true || d.isAnonymous === true) {
    throw new ApiError('invalid', 'Anonymous votes are cast through castAnonVote.');
  }
  if (!isModeration) {
    // Attributed voting on regular polls/elections stays web-only.
    throw new ApiError('invalid', 'Voting on attributed votes from this app is not available yet.');
  }
  const closed = votingClosedReason('poll', d);
  if (closed) throw new ApiError('voting-closed', closed);
  const inel = await ineligibleReason(v, 'poll', d, my);
  if (inel) throw new ApiError('not-eligible', inel);

  // The web route's option checks, verbatim error text.
  const valid = new Set((d.options ?? []).map((o: any) => String(o.id)));
  if (!valid.has(optionId)) throw new ApiError('invalid', `Invalid option IDs: ${optionId}`);
  const pollType = d.pollType ?? d.type;
  const min = typeof d.minSelections === 'number' ? d.minSelections : 1;
  const max = typeof d.maxSelections === 'number' ? d.maxSelections : 1;
  if (pollType === 'SINGLE_CHOICE' || max === 1) {
    if (min > 1) throw new ApiError('invalid', `You must select at least ${min} options`);
  }

  const prev = await v.head('ballot', `${pollId}|${my}`).catch(() => undefined);
  try {
    const signed = await writeRecord(
      { type: 'ballot', id: `${pollId}|${my}`, pollId, selections: [optionId] },
      { previousCid: prev?.cid },
    );
    return { receipt: signed.cid };
  } catch (e) { return wrapRejected(e); }
}

/** This account's live attributed ballot choice on a poll (the head's
 *  selections/ranking; null when none or withdrawn) — the vote screen's
 *  "Your vote" for review polls. */
export async function myAttributedBallot(pollId: string): Promise<string[] | null> {
  const my = me();
  if (!my) return null;
  const head = await view().head('ballot', `${pollId}|${my}`).catch(() => undefined);
  if (!head || head.data.withdrawn === true) return null;
  return (head.data.selections ?? head.data.ranking ?? []) as string[];
}

/** memberOf re-export so screens don't reach into views. */
export const isCommunityMember = memberOf;
