/**
 * M8b — detail projections over the verified public record set:
 * proposal history/seconds/discussion, poll + election detail with REAL
 * results after close (the same `anonTally` path the apps use), the
 * elections list, and the full public moderation ledger.
 *
 * Honesty invariants enforced here (and pinned by detail.test.ts):
 *  - A vote that is still open NEVER carries counts — `results` stays
 *    undefined and the UI can only say "results publish after close".
 *  - Anonymous results come from `anonTally` itself — the identical
 *    computation `/api/polls/[id]/tally` runs server-side.
 *  - Reporter ids are never projected: report rows carry no author field.
 *  - Names are profile display names or truncated DIDs — nothing invented.
 *  - Private-community content can never appear: the sync route already
 *    excludes it, and every detail function re-checks visibility.
 */
import type { SignedObject } from '../../../demos/lib/hybrid/storage/types';
import type { ReplicaView } from '../../../demos/lib/core/records/types';
import {
  activeSeconds, firstPublishedAt, pollBallots, electionBallots, entryHead,
} from '../../../demos/lib/core/records/views';
import { resolveHead } from '../../../demos/lib/core/records/heads';
import {
  evaluateBinaryDecision, resolveCommunityRules,
} from '../../../demos/lib/core/records/rules';
import { anonTally, votePanel } from '../../../demos/lib/core/voting/anon';
import { accountReviewOutcome } from '../../../demos/lib/core/voting/review';
import { purgeEntries } from '../../../demos/lib/core/records/purge';
import {
  plurality, majority, rankedChoice, dhondt,
  type Ballot, type TallyResult, type RankedRound,
} from '../../../demos/lib/core/decisions';
import { GPOLLS, gpollResults } from '../../../demos/lib/core/gpolls';
import { memoryView } from './memory-view';

/* ------------------------------ names ------------------------------ */

export const shortId = (id: string): string =>
  id.length <= 22 ? id : `${id.slice(0, 16)}…${id.slice(-4)}`;

/** Public `profile` records sync openly and carry only a display name +
 *  bio. Everything else renders as a truncated DID — never invented. */
async function displayNames(view: ReplicaView): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const h of await view.heads('profile')) {
    const name = h.data?.name;
    if (typeof name === 'string' && name.trim()) out.set(h.data.id, name.trim());
  }
  return out;
}
const labelOf = (names: Map<string, string>, id: string | undefined): string =>
  id === undefined ? 'unknown' : names.get(id) ?? shortId(id);

/** A detail is public when its community is absent/global or resolves
 *  to a non-private community head. Private heads never project. */
async function publiclyVisible(view: ReplicaView, communityId: unknown): Promise<boolean> {
  if (typeof communityId !== 'string' || communityId === 'global') return true;
  const head = await view.head('community', communityId);
  return head?.data?.visibility === 'public';
}

async function communityName(view: ReplicaView, communityId?: string): Promise<string | undefined> {
  if (!communityId) return undefined;
  if (communityId === 'global') return 'Global community';
  const head = await view.head('community', communityId);
  return typeof head?.data?.name === 'string' ? head.data.name : communityId;
}

/* --------------------------- proposal detail ------------------------ */

export interface CommentNode {
  cid: string;
  id: string;
  author: string;
  body?: string;
  deleted: boolean;
  at?: number;
  replies: CommentNode[];
}

export interface ProposalRevision {
  id: string;
  version?: number;
  title: string;
  author: string;
  at?: number;
}

export interface ProposalDetail {
  id: string;
  title: string;
  status?: string;
  communityId?: string;
  communityName?: string;
  /** true for the virtual global community — decisions there never bind. */
  nonBinding: boolean;
  author: string;
  summary?: string;
  sections: { title: string; content: string }[];
  publishedAt?: number;
  seconds: { id: string; label: string; at?: number }[];
  revisions: ProposalRevision[];
  discussion: CommentNode[];
  decisionPollId?: string;
}

export async function proposalDetail(
  records: SignedObject<any>[], id: string, now = Date.now(),
): Promise<ProposalDetail | undefined> {
  const view = memoryView(records);
  const head = await view.head('proposal', id);
  if (!head || !(await publiclyVisible(view, head.data.communityId))) return undefined;
  const d = head.data;
  const names = await displayNames(view);

  const seconds = [...(await activeSeconds(view, id, now)).entries()]
    .map(([accountId, at]) => ({ id: accountId, label: labelOf(names, accountId), at }))
    .sort((a, b) => (a.at ?? 0) - (b.at ?? 0));

  const revisions: ProposalRevision[] = (await view.heads('proposalVersion', (v: any) => v.proposalId === id))
    .map((v) => ({
      id: String(v.data.id ?? v.cid),
      version: typeof v.data.version === 'number' ? v.data.version : undefined,
      title: String(v.data.title ?? ''),
      author: labelOf(names, v.data.authorId),
      at: v.data.createdAt ? Date.parse(v.data.createdAt) || undefined : v.timestamp ?? undefined,
    }))
    .sort((a, b) => (a.version ?? 0) - (b.version ?? 0) || (a.at ?? 0) - (b.at ?? 0));

  // Discussion: top-level comments target the proposal; replies chain
  // via parentId to a comment that does. Deleted heads stay as markers.
  const comments = await view.heads('comment');
  const byId = new Map<string, SignedObject<any>>();
  for (const c of comments) if (c.data?.id) byId.set(String(c.data.id), c);
  const targetsProposal = (c: SignedObject<any>): boolean =>
    c.data.targetType === 'proposal' && c.data.targetId === id;
  const chainTargets = (c: SignedObject<any>): boolean => {
    let cur = c;
    const seen = new Set<string>();
    while (cur.data.parentId && !seen.has(cur.data.parentId)) {
      seen.add(cur.data.parentId);
      const parent = byId.get(cur.data.parentId);
      if (!parent) return false;
      if (targetsProposal(parent)) return true;
      cur = parent;
    }
    return false;
  };
  const node = (c: SignedObject<any>): CommentNode => ({
    cid: c.cid,
    id: String(c.data.id ?? c.cid),
    author: labelOf(names, c.data.authorId),
    body: c.data.deleted === true ? undefined
      : typeof c.data.body === 'string' ? c.data.body : undefined,
    deleted: c.data.deleted === true,
    at: c.timestamp ?? undefined,
    replies: [],
  });
  const top: CommentNode[] = [];
  const nodes = new Map<string, CommentNode>();
  for (const c of comments) {
    if (!targetsProposal(c) && !chainTargets(c)) continue;
    nodes.set(String(c.data.id ?? c.cid), node(c));
  }
  for (const n of nodes.values()) {
    const c = comments.find((x) => String(x.data.id ?? x.cid) === n.id)!;
    const parent = c.data.parentId ? nodes.get(c.data.parentId) : undefined;
    if (parent) parent.replies.push(n);
    else top.push(n);
  }
  const byTime = (a: CommentNode, b: CommentNode) => (a.at ?? 0) - (b.at ?? 0);
  top.sort(byTime);
  for (const n of nodes.values()) n.replies.sort(byTime);

  const poll = (await view.heads('poll', (p: any) => p.proposalId === id))[0];
  const communityId = typeof d.communityId === 'string' ? d.communityId : undefined;
  const sections = Array.isArray(d.sections) ? d.sections : [];
  return {
    id: String(d.id),
    title: String(d.title ?? d.id),
    status: typeof d.status === 'string' ? d.status : undefined,
    communityId,
    communityName: await communityName(view, communityId),
    nonBinding: !communityId || communityId === 'global',
    author: labelOf(names, d.ownerId ?? d.authorId),
    summary: typeof d.description === 'string' ? d.description : undefined,
    sections: sections
      .slice()
      .sort((a: any, b: any) => (a?.order ?? 0) - (b?.order ?? 0))
      .map((s: any) => ({
        title: String(s?.title ?? 'Section'),
        content: typeof s?.content === 'string' ? s.content : '',
      })),
    publishedAt: (await firstPublishedAt(view, id)) ?? undefined,
    seconds,
    revisions,
    discussion: top,
    decisionPollId: poll ? String(poll.data.id) : undefined,
  };
}

/* ----------------------------- poll detail -------------------------- */

const POLL_OPEN = (d: any, now: number): boolean =>
  d?.status === 'PUBLISHED' &&
  (!d.endDate || Number.isNaN(Date.parse(d.endDate)) || Date.parse(d.endDate) > now);

export interface OptionResult {
  id: string;
  text: string;
  /** null while open — an open poll never exposes a count. */
  count: number | null;
}

export interface GovernanceOutcome {
  forCount: number;
  againstCount: number;
  ballotsCast: number;
  eligibleCount: number;
  quorumPercent: number;
  quorumRequired: number;
  quorumMet: boolean;
  passed: boolean | null;
}

export interface PollDetail {
  kind: 'poll';
  id: string;
  title: string;
  status: string;
  communityId?: string;
  communityName?: string;
  proposalId?: string;
  anonymous: boolean;
  moderation: boolean;
  startDate?: string;
  endDate?: string;
  open: boolean;
  /** Counts exist ONLY once the poll is closed. */
  ballotsCast?: number;
  options: OptionResult[];
  governance?: GovernanceOutcome;
  ranked?: { winners: string[]; tied: boolean; explanation?: string; rounds: RankedRound[] };
  /** Anonymous-tally notices — the same block the apps render. */
  anon?: { ballots: number; issued: number; unlocked: number; locked: number; disputed: boolean; t: number; poolSize: number };
  smallElectorate: boolean;
  eligibleCount: number;
}

/** For/Against outcome — mirrors `computePollResults`' governance branch
 *  and `removalOutcome` for moderation polls: snapshot rules win, then
 *  community rules, then defaults for the electorate size. */
function forAgainst(
  options: { id: string; text: string }[],
  picks: string[],
  poll: any,
  ended: boolean,
): GovernanceOutcome | undefined {
  const forOpt = options.find((o) => o.text === 'For');
  const againstOpt = options.find((o) => o.text === 'Against');
  if (!forOpt || !againstOpt) return undefined;
  const forCount = picks.filter((p) => p === forOpt.id).length;
  const againstCount = picks.filter((p) => p === againstOpt.id).length;
  const eligibleCount =
    typeof poll.eligibleVoterCount === 'number' ? poll.eligibleVoterCount
      : Array.isArray(poll.eligibleVoterIds) ? poll.eligibleVoterIds.length : 0;
  const quorumPercent =
    typeof poll.ruleSnapshot?.quorumPercent === 'number'
      ? poll.ruleSnapshot.quorumPercent
      : resolveCommunityRules(eligibleCount).quorumPercent;
  const outcome = evaluateBinaryDecision({
    forCount, againstCount, ballotsCast: picks.length, eligibleCount, quorumPercent,
  });
  return {
    forCount, againstCount, ballotsCast: picks.length, eligibleCount, quorumPercent,
    quorumRequired: outcome.quorumRequired,
    quorumMet: outcome.quorumMet, passed: ended ? outcome.passed : null,
  };
}

export async function pollDetail(
  records: SignedObject<any>[], id: string, now = Date.now(),
): Promise<PollDetail | undefined> {
  const view = memoryView(records);
  const head = await view.head('poll', id);
  if (!head || !(await publiclyVisible(view, head.data.communityId))) return undefined;
  const d = head.data;
  const open = POLL_OPEN(d, now);
  const optionDefs: { id: string; text: string }[] = Array.isArray(d.options)
    ? d.options.map((o: any) => ({ id: String(o?.id ?? ''), text: String(o?.text ?? '') }))
    : [];
  const base: PollDetail = {
    kind: 'poll',
    id: String(d.id),
    title: String(d.title ?? d.question ?? d.id),
    status: String(d.status ?? 'DRAFT'),
    communityId: typeof d.communityId === 'string' ? d.communityId : undefined,
    communityName: await communityName(view, d.communityId),
    proposalId: typeof d.proposalId === 'string' ? d.proposalId : undefined,
    anonymous: d.anonymous === true,
    moderation: String(d.id).startsWith('moderation|'),
    startDate: typeof d.startDate === 'string' ? d.startDate : undefined,
    endDate: typeof d.endDate === 'string' ? d.endDate : undefined,
    open,
    options: optionDefs.map((o) => ({ ...o, count: null })),
    smallElectorate: Array.isArray(d.eligibleVoterIds) && d.eligibleVoterIds.length > 0 &&
      d.eligibleVoterIds.length < 5,
    eligibleCount: Array.isArray(d.eligibleVoterIds) ? d.eligibleVoterIds.length : 0,
  };
  // While open, return without a single count — the apps do the same.
  if (open || d.status === 'DRAFT') return base;

  const isRanked = d.type === 'RANKED_CHOICE' || d.pollType === 'RANKED_CHOICE';
  if (d.anonymous === true) {
    // The same tally path /api/polls/[id]/tally runs: `anonTally` over
    // ballots + reveals + tally-shares inside the ReplicaView.
    const tally = await anonTally(view, 'poll', id, now);
    const panel = await votePanel(view, 'poll', id).catch(() => undefined);
    const picks = tally.choices.map((c) => c.selections?.[0]).filter((s): s is string => !!s);
    const counts = new Map<string, number>();
    for (const p of picks) counts.set(p, (counts.get(p) ?? 0) + 1);
    base.options = optionDefs.map((o) => ({ ...o, count: counts.get(o.id) ?? 0 }));
    base.ballotsCast = tally.ballots;
    base.governance = forAgainst(optionDefs, picks, d, true);
    if (isRanked) {
      const ballots: Ballot[] = tally.choices
        .filter((c) => Array.isArray(c.ranking))
        .map((c) => ({ ranked: c.ranking! }));
      const t = rankedChoice(ballots, { candidateIds: optionDefs.map((o) => o.id) });
      base.ranked = { winners: t.winners, tied: t.tied, explanation: t.explanation, rounds: t.rounds ?? [] };
    }
    base.anon = {
      ballots: tally.ballots, issued: tally.issued, unlocked: tally.unlocked,
      locked: tally.locked, disputed: tally.disputed,
      t: panel?.t ?? 0, poolSize: panel?.pool.length ?? 0,
    };
    return base;
  }

  const ballots = await pollBallots(view, id);
  const picks = ballots.map((b) => b.data.selections?.[0]).filter((s): s is string => !!s);
  const counts = new Map<string, number>();
  for (const p of picks) counts.set(p, (counts.get(p) ?? 0) + 1);
  base.options = optionDefs.map((o) => ({ ...o, count: counts.get(o.id) ?? 0 }));
  base.ballotsCast = ballots.length;
  base.governance = forAgainst(optionDefs, picks, d, true);
  if (isRanked) {
    const rb: Ballot[] = ballots
      .filter((b) => Array.isArray(b.data.ranking))
      .map((b) => ({ ranked: b.data.ranking }));
    const t = rankedChoice(rb, { candidateIds: optionDefs.map((o) => o.id) });
    base.ranked = { winners: t.winners, tied: t.tied, explanation: t.explanation, rounds: t.rounds ?? [] };
  }
  return base;
}

/* --------------------------- election detail ------------------------ */

export interface ElectionCandidate {
  id: string;
  label: string;
  statement?: string;
  status: string;
  approved: boolean;
  votes?: number;
}

export interface ElectionDetail {
  kind: 'election';
  id: string;
  title: string;
  description?: string;
  status: string;
  communityId?: string;
  communityName?: string;
  anonymous: boolean;
  electionType?: string;
  startDate?: string;
  endDate?: string;
  open: boolean;
  closed: boolean;
  candidates: ElectionCandidate[];
  ballotsCast?: number;
  tally?: {
    method: string | null;
    winners: string[];
    winnerLabels: string[];
    tied: boolean;
    explanation?: string;
    rounds: RankedRound[];
    results?: { candidateId: string; votes: number }[];
    pending?: boolean;
  };
  anon?: PollDetail['anon'];
  smallElectorate: boolean;
  eligibleCount: number;
}

const ELECTION_OPEN = (d: any, now: number): boolean => {
  if (d?.status === 'IN_PROGRESS') {
    const end = d.endDate ? Date.parse(d.endDate) : NaN;
    return !(Number.isFinite(end) && now > end);
  }
  if (d?.status === 'SCHEDULED') {
    const start = d.startDate ? Date.parse(d.startDate) : NaN;
    const end = d.endDate ? Date.parse(d.endDate) : NaN;
    return (!Number.isFinite(start) || now >= start) && !(Number.isFinite(end) && now > end);
  }
  return false;
};
/** Verb for the end date: only an election that can still run "closes"; a stopped one never does. */
export const electionEndLabel = (status: string, endDate: string, now = Date.now()): string => {
  const future = Date.parse(endDate) > now;
  if (['DRAFT', 'SCHEDULED', 'IN_PROGRESS'].includes(status)) return future ? 'closes' : 'closed';
  return future ? 'was scheduled to close' : 'closed';
};
const ELECTION_CLOSED = (d: any, now: number): boolean =>
  ['COMPLETED', 'CANCELLED', 'REJECTED'].includes(d?.status) ||
  (d?.endDate && Number.isFinite(Date.parse(d.endDate)) && now > Date.parse(d.endDate));

async function electionTally(
  view: ReplicaView, d: any, ballots: Ballot[],
): Promise<ElectionDetail['tally']> {
  const candidateIds: string[] = Array.isArray(d.candidateSnapshotIds)
    ? d.candidateSnapshotIds
    : (d.candidates ?? []).filter((c: any) => c.approved).map((c: any) => c.id);
  let t: TallyResult | null = null;
  switch (d.electionType) {
    case 'FIRST_PAST_THE_POST': t = plurality(ballots, { candidateIds }); break;
    case 'RANKED_CHOICE': t = rankedChoice(ballots, { candidateIds }); break;
    case 'MAJORITY': t = majority(ballots, { candidateIds }); break;
    case 'PROPORTIONAL_REPRESENTATION':
      t = dhondt(ballots, { candidateIds, seats: d.metadata?.totalSeats || 5 }); break;
    default: t = null;
  }
  if (!t) {
    // Unknown method — say so rather than approximating a result.
    return { method: null, winners: [], winnerLabels: [], tied: false, rounds: [], pending: true };
  }
  return {
    method: t.method, winners: t.winners, winnerLabels: t.winners,
    tied: t.tied, explanation: t.explanation, rounds: t.rounds ?? [],
    results: t.results.map((r) => ({ candidateId: r.candidateId, votes: r.votes })),
  };
}

export async function electionDetail(
  records: SignedObject<any>[], id: string, now = Date.now(),
): Promise<ElectionDetail | undefined> {
  const view = memoryView(records);
  const head = await view.head('election', id);
  if (!head || !(await publiclyVisible(view, head.data.communityId))) return undefined;
  const d = head.data;
  const names = await displayNames(view);
  const open = ELECTION_OPEN(d, now);
  const closed = ELECTION_CLOSED(d, now);

  // Candidates: the snapshot set when scheduled, else every nominated
  // candidacy — approvals come from the owner's candidacy-approval heads.
  const candIds: string[] = Array.isArray(d.candidateSnapshotIds) && d.candidateSnapshotIds.length
    ? d.candidateSnapshotIds
    : (await view.heads('candidacy', (c: any) => c.electionId === id)).map((c) => String(c.data.authorId));
  const candidates: ElectionCandidate[] = [];
  for (const cid of candIds) {
    const cand = await entryHead(view, 'candidacy', id, cid);
    const appr = await entryHead(view, 'candidacy-approval', id, cid);
    candidates.push({
      id: cid,
      label: labelOf(names, cid),
      statement: typeof cand?.data?.statement === 'string' ? cand.data.statement : undefined,
      status: String(cand?.data?.status ?? 'nominated'),
      approved: appr?.data?.approved === true,
    });
  }

  const base: ElectionDetail = {
    kind: 'election',
    id: String(d.id),
    title: String(d.title ?? d.id),
    description: typeof d.description === 'string' ? d.description : undefined,
    status: String(d.status ?? 'DRAFT'),
    communityId: typeof d.communityId === 'string' ? d.communityId : undefined,
    communityName: await communityName(view, d.communityId),
    anonymous: d.anonymous === true,
    electionType: typeof d.electionType === 'string' ? d.electionType : undefined,
    startDate: typeof d.startDate === 'string' ? d.startDate : undefined,
    endDate: typeof d.endDate === 'string' ? d.endDate : undefined,
    open,
    closed,
    candidates,
    smallElectorate: Array.isArray(d.eligibleVoterIds) && d.eligibleVoterIds.length > 0 &&
      d.eligibleVoterIds.length < 5,
    eligibleCount: Array.isArray(d.eligibleVoterIds) ? d.eligibleVoterIds.length : 0,
  };
  if (!closed || open) return base; // no counts while voting is live

  if (d.anonymous === true) {
    // Identical to /api/elections/[id]/tally: anonTally choices become
    // the ballot set handed to the shared method dispatch.
    const tally = await anonTally(view, 'election', id, now);
    const panel = await votePanel(view, 'election', id).catch(() => undefined);
    const ballots: Ballot[] = tally.choices.map((c) => ({
      single: c.selections?.[0], multiple: c.selections, ranked: c.ranking,
    }));
    base.ballotsCast = tally.ballots;
    base.tally = await electionTally(view, d, ballots);
    base.anon = {
      ballots: tally.ballots, issued: tally.issued, unlocked: tally.unlocked,
      locked: tally.locked, disputed: tally.disputed,
      t: panel?.t ?? 0, poolSize: panel?.pool.length ?? 0,
    };
  } else {
    const heads = await electionBallots(view, id);
    const ballots: Ballot[] = heads.map((b) => ({
      single: b.data.selections?.[0], multiple: b.data.selections, ranked: b.data.ranking,
    }));
    base.ballotsCast = ballots.length;
    base.tally = await electionTally(view, d, ballots);
  }
  for (const c of candidates) {
    c.votes = base.tally?.results?.find((r) => r.candidateId === c.id)?.votes ?? 0;
  }
  return base;
}

export interface ElectionSummary {
  id: string;
  title: string;
  status: string;
  communityId?: string;
  communityName?: string;
  open: boolean;
  startDate?: string;
  endDate?: string;
}

/** Every election on a public community or global, for /elections. */
export async function electionsList(
  records: SignedObject<any>[], now = Date.now(),
): Promise<ElectionSummary[]> {
  const view = memoryView(records);
  const out: ElectionSummary[] = [];
  for (const h of await view.heads('election')) {
    if (!(await publiclyVisible(view, h.data.communityId))) continue;
    const d = h.data;
    out.push({
      id: String(d.id),
      title: String(d.title ?? d.id),
      status: String(d.status ?? 'DRAFT'),
      communityId: typeof d.communityId === 'string' ? d.communityId : undefined,
      communityName: await communityName(view, d.communityId),
      open: ELECTION_OPEN(d, now),
      startDate: typeof d.startDate === 'string' ? d.startDate : undefined,
      endDate: typeof d.endDate === 'string' ? d.endDate : undefined,
    });
  }
  out.sort((a, b) => (b.startDate ? Date.parse(b.startDate) : 0) - (a.startDate ? Date.parse(a.startDate) : 0));
  return out;
}

/* -------------------------- moderation ledger ------------------------ */

const targetHref = (targetType: unknown, targetId: unknown): string | undefined => {
  if (typeof targetId !== 'string') return undefined;
  switch (targetType) {
    case 'proposal': return `/proposals/${encodeURIComponent(targetId)}`;
    case 'poll': return `/polls/${encodeURIComponent(targetId)}`;
    case 'election': return `/elections/${encodeURIComponent(targetId)}`;
    default: return undefined; // comments and accounts have no public page
  }
};

export interface LedgerReport {
  /** Record cid — the report's own id embeds the reporter account id,
   *  so it is never projected. */
  cid: string;
  category: string;
  targetType: string;
  targetId: string;
  href?: string;
  at?: number;
  // No authorId — reporter identity never leaves this projection.
}

export interface LedgerReviewPoll {
  id: string;
  targetType: string;
  targetId: string;
  href?: string;
  state: 'open' | 'removed' | 'failed';
  endsAt?: string;
  forCount?: number;
  againstCount?: number;
}

export interface LedgerAccountReview {
  id: string;
  target: string;
  state: 'pending' | 'passed' | 'failed' | 'removed';
  voteEndsAt?: string;
}

export interface LedgerPurge {
  id: string;
  targetCid: string;
  targetType: string;
  targetId: string;
  href?: string;
  sealed: boolean;
  by: string;
  at?: number;
}

export interface PublicLedger {
  reports: LedgerReport[];
  reviewPolls: LedgerReviewPoll[];
  accountReviews: LedgerAccountReview[];
  purges: LedgerPurge[];
}

export async function publicLedger(
  records: SignedObject<any>[], now = Date.now(),
): Promise<PublicLedger> {
  const view = memoryView(records);
  const names = await displayNames(view);

  const reports: LedgerReport[] = [];
  for (const h of await view.heads('report')) {
    const d = h.data;
    if (typeof d.targetType !== 'string' || typeof d.targetId !== 'string') continue;
    if (d.targetType !== 'account' && !(await publiclyVisible(view, await communityOf(view, d))))
      continue;
    reports.push({
      cid: h.cid,
      category: typeof d.category === 'string' ? d.category : 'unspecified',
      targetType: d.targetType,
      targetId: d.targetId,
      href: targetHref(d.targetType, d.targetId),
      at: h.timestamp ?? undefined,
    });
  }

  const reviewPolls: LedgerReviewPoll[] = [];
  for (const h of await view.heads('poll', (p: any) => String(p.id).startsWith('moderation|'))) {
    const d = h.data;
    const parts = String(d.id).split('|');
    const targetType = parts[1] ?? '';
    const targetId = parts.slice(2).join('|');
    const end = d.endDate ? Date.parse(d.endDate) : NaN;
    const decided = Number.isFinite(end) && now > end;
    let state: LedgerReviewPoll['state'] = 'open';
    let forCount: number | undefined;
    let againstCount: number | undefined;
    if (decided) {
      const detail = await pollDetail(records, String(d.id), now);
      forCount = detail?.governance?.forCount;
      againstCount = detail?.governance?.againstCount;
      state = detail?.governance?.passed === true ? 'removed' : 'failed';
    }
    reviewPolls.push({
      id: String(d.id), targetType, targetId,
      href: targetHref(targetType, targetId),
      state, endsAt: typeof d.endDate === 'string' ? d.endDate : undefined,
      forCount, againstCount,
    });
  }

  const accountReviews: LedgerAccountReview[] = [];
  for (const h of await view.heads('account-review')) {
    const d = h.data;
    const target = typeof d.targetId === 'string' ? d.targetId : '';
    const removed = target
      ? !!(await view.head('account-removal', `account-removal|${target}`))
      : false;
    const outcome = await accountReviewOutcome(view, String(d.id), now).catch(() => undefined);
    accountReviews.push({
      id: String(d.id ?? h.cid),
      target: labelOf(names, target || 'unknown'),
      state: removed ? 'removed' : !outcome || outcome.pending ? 'pending'
        : outcome.passed ? 'passed' : 'failed',
      voteEndsAt: typeof d.voteEndsAt === 'string' ? d.voteEndsAt : undefined,
    });
  }

  const purges: LedgerPurge[] = [];
  for (const p of await purgeEntries(view)) {
    const d = p.data;
    purges.push({
      id: String(d.id ?? p.cid),
      targetCid: String(d.targetCid ?? ''),
      targetType: String(d.targetType ?? ''),
      targetId: String(d.targetId ?? ''),
      href: targetHref(d.targetType, d.targetId),
      sealed: d.sealed === true,
      by: labelOf(names, d.authorId),
      at: p.timestamp ?? undefined,
    });
  }

  const byTimeDesc = <T extends { at?: number }>(a: T, b: T) => (b.at ?? 0) - (a.at ?? 0);
  reports.sort(byTimeDesc);
  purges.sort(byTimeDesc);
  return { reports, reviewPolls, accountReviews, purges };
}

/** Reports carry no communityId of their own — resolve it via the
 *  target record so private-community targets stay off the ledger. */
async function communityOf(view: ReplicaView, d: any): Promise<unknown> {
  if (typeof d.communityId === 'string') return d.communityId;
  const target = await view.head(d.targetType, d.targetId).catch(() => undefined);
  return target?.data?.communityId;
}


/* --------------------------- global polls --------------------------- */

export interface GpollOptionResult {
  text: string;
  /** single kind: respondents choosing this option, and their share. */
  count?: number;
  pct?: number;
  /** ranked kind: k-for-first … 1-for-last points, and the share of
   *  respondents ranking this option first. */
  points?: number;
  firstPct?: number;
}

export interface GpollRow {
  id: string;
  section: 'B' | 'C' | 'A' | 'D';
  question: string;
  kind: 'single' | 'ranked';
  respondents: number;
  options: GpollOptionResult[];
}

/**
 * Global catalogue polls (ADR 046): the fixed catalogue in order,
 * tallied with the same `gpollResults` the apps run — over VERIFIED
 * `gpoll-answer` heads only. An answer whose ring keys the client
 * could not verify is dropped upstream and simply absent here.
 */
export async function gpollSummaries(records: SignedObject<any>[]): Promise<GpollRow[]> {
  const view = memoryView(records);
  const byPoll = new Map<string, SignedObject<any>[]>();
  for (const a of await view.heads('gpoll-answer')) {
    const pid = a.data?.pollId;
    if (typeof pid === 'string') byPoll.set(pid, [...(byPoll.get(pid) ?? []), a]);
  }
  return GPOLLS.map((poll) => {
    const res = gpollResults(byPoll.get(poll.id) ?? [], poll.id);
    const respondents = res?.respondents ?? 0;
    const options: GpollOptionResult[] = poll.options.map((text, i) => {
      if (poll.kind === 'single') {
        const count = res?.counts?.[i] ?? 0;
        return {
          text, count,
          pct: respondents > 0 ? (count / respondents) * 100 : 0,
        };
      }
      return {
        text,
        points: res?.points?.[i] ?? 0,
        firstPct: respondents > 0 ? ((res?.firstChoice?.[i] ?? 0) / respondents) * 100 : 0,
      };
    });
    return {
      id: poll.id, section: poll.section, question: poll.question,
      kind: poll.kind, respondents, options,
    };
  });
}
