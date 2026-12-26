/**
 * Polls and elections (read-only) — semantics of lib/poll-visibility
 * (canViewPoll), lib/election-visibility (canViewElection),
 * lib/community-election (effectiveElectionStatus), the poll detail
 * route's anonymous branch and lib/voting/anon-block. Anonymous votes
 * never expose counts while open; results come only from unlocked
 * anonymous choices after close. The device's own progress comes from
 * voting-duty's getAnonVoteStatus (local secrets only).
 */
import type { SignedObject } from '../../vendor/hybrid/storage/types';
import type { ReplicaView } from '../../vendor/core/records/types';
import { electionBallots, isMember, pollBallots, membersOf, effectiveRules, candidateName, proposalStatus, placeOf } from '../../vendor/core/records/views';
import { placeAdvisoryNotice } from '../../vendor/core/records/rules';
import { voteWindowMs } from '../../vendor/core/records/rules';
import { writeRecord, RecordRejected } from '../write';
import { tally, type DecisionMethod, type TallyResult } from '../../vendor/core/decisions';
import { resolveHead } from '../../vendor/core/records/heads';
import { communityIdOf } from '../../vendor/core/records/logchain';
import { countedBallots, logInclusion, type LogInclusion } from '../../vendor/core/records/inclusion';
import { displayNames } from '../../vendor/core/identity/names';
import { anonTally, votePanel } from '../../vendor/core/voting/anon';
import {
  getAnonVoteStatus, requestAnonVote, withdrawAnonVote, type AnonVoteStatus,
} from '../voting-duty';
import {
  suggestionCutoffMs, choiceBallotOptions, choiceTally,
} from '../../vendor/core/governance/flow';
import { getVoteSecrets } from '../secrets';
import { _storage } from '../node';
import { allVersionsOf } from '../node-view';
import { ApiError, byUpdatedDesc, me, memberOf, uuid, view } from './common';

export interface PollInput {
  title: string;
  description?: string;
  options: string[];
  pollType?: 'SINGLE_CHOICE' | 'MULTIPLE_CHOICE' | 'RANKED_CHOICE';
  anonymous?: boolean;
  publish?: boolean;
  maxSelections?: number;
  proposalId?: string;
}

export async function createPoll(communityId: string, input: PollInput): Promise<VoteDetail> {
  const my = me();
  if (!my) throw new ApiError('device-locked');
  const v = view();
  if (!(await memberOf(v, communityId, my))) throw new ApiError('members-only');
  const title = input.title.trim();
  const options = input.options.map(text => text.trim());
  const pollType = input.pollType ?? 'SINGLE_CHOICE';
  const maxSelections = pollType === 'SINGLE_CHOICE' ? 1 : input.maxSelections ?? options.length;
  if (title.length < 3 || title.length > 200 || (input.description?.length ?? 0) > 1000 ||
      options.length < 2 || options.length > 100 || options.some(text => !text || text.length > 200) ||
      new Set(options.map(text => text.toLocaleLowerCase())).size !== options.length ||
      !['SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'RANKED_CHOICE'].includes(pollType) ||
      !Number.isInteger(maxSelections) || maxSelections < 1 || maxSelections > options.length) {
    throw new ApiError('invalid', 'Use a title of 3–200 characters and at least two distinct options (up to 200 characters each).');
  }
  let linkedProposal: Record<string, any> | undefined;
  if (input.proposalId) {
    linkedProposal = (await v.head('proposal', input.proposalId))?.data;
    if (!linkedProposal || linkedProposal.communityId !== communityId) throw new ApiError('not-found');
    // Non-classic communities decide through their method's stage polls
    // — the devices write them; nobody opens a vote by hand.
    if (!linkedProposal.ruleChange && (linkedProposal.linksChange ||
        (await effectiveRules(v, communityId, Date.now())).decisionMethod !== 'classic')) {
      throw new ApiError('invalid', 'This community decides proposals through its own flow. The deciding response window or vote opens itself.');
    }
    if (!['published', 'in_review'].includes(proposalStatus(linkedProposal)) || !input.publish || pollType !== 'SINGLE_CHOICE' ||
        JSON.stringify([...options].sort()) !== JSON.stringify(['Against', 'For'])) {
      throw new ApiError('invalid', 'A published proposal needs a single-choice For/Against decision ballot.');
    }
  }
  const now = Date.now();
  const rules = await effectiveRules(v, communityId, now);
  const community = await v.head('community', communityId);
  const isPublic = communityId === 'global' || community?.data.visibility !== 'private';
  const members = await membersOf(v, communityId, now);
  const eligibleVoterIds = [...members].filter(([, joinedAt]) => !isPublic || joinedAt <= now - rules.votingCooldownDays * 86_400_000).map(([id]) => id);
  const id = uuid();
  await writeRecord({
    type: 'poll', id, communityId, title, description: input.description?.trim() ?? '',
    pollType, status: input.publish ? 'PUBLISHED' : 'DRAFT',
    options: options.map(text => ({ id: uuid(), text })),
    anonymous: true, isPublic, createdById: my,
    // 5b/E: polls created by 0.1.6 get sealed finality — late ballots
    // never count; 0.1.5 polls (no flag) keep legacy behaviour.
    finality: 'sealed',
    minSelections: 1, maxSelections,
    ...(linkedProposal ? { proposalId: input.proposalId, ruleProposal: linkedProposal.ruleChange ?? null } : {}),
    startDate: input.publish ? new Date(now).toISOString() : null,
    // Non-classic communities: a rule-change vote stays open for
    // `responseWindowHours`; other votes keep `votingPeriodDays`.
    endDate: input.publish
      ? new Date(now + voteWindowMs(rules, { ruleChange: !!linkedProposal?.ruleChange })).toISOString()
      : null,
    ...(input.publish ? { eligibleVoterIds, ruleSnapshot: rules } : {}),
  });
  return getVote('poll', id);
}

export async function publishPoll(id: string): Promise<VoteDetail> {
  const my = me();
  if (!my) throw new ApiError('device-locked');
  const v = view();
  const record = await v.head('poll', id);
  if (!record || record.data.ownerId !== my) throw new ApiError('not-found');
  if (record.data.status !== 'DRAFT') throw new ApiError('invalid', 'Only drafts can be published.');
  const now = Date.now();
  const communityId = record.data.communityId;
  if (!(await memberOf(v, communityId, my))) throw new ApiError('members-only');
  const rules = await effectiveRules(v, communityId, now);
  const community = await v.head('community', communityId);
  const isPublic = communityId === 'global' || community?.data.visibility !== 'private';
  const members = await membersOf(v, communityId, now);
  const eligibleVoterIds = [...members].filter(([, joinedAt]) => !isPublic || joinedAt <= now - rules.votingCooldownDays * 86_400_000).map(([id]) => id);
  await writeRecord({ ...record.data, status: 'PUBLISHED', eligibleVoterIds, ruleSnapshot: rules,
    startDate: new Date(now).toISOString(), endDate: new Date(now + rules.votingPeriodDays * 86_400_000).toISOString(),
  }, { previousCid: record.cid });
  return getVote('poll', id);
}

export async function openProposalVote(proposalId: string, anonymous = true): Promise<VoteDetail> {
  const proposal = await view().head('proposal', proposalId);
  if (!proposal) throw new ApiError('not-found');
  return createPoll(proposal.data.communityId, { title: proposal.data.title, description: (proposal.data.description ?? '').slice(0, 1000),
    options: ['For', 'Against'], anonymous, publish: true, proposalId });
}

export async function advancePoll(id: string, status: 'CLOSED' | 'ARCHIVED'): Promise<VoteDetail> {
  const accountId = me();
  if (!accountId) throw new ApiError('device-locked');
  const previous = await view().head('poll', id);
  if (!previous || previous.data.ownerId !== accountId) throw new ApiError('not-found');
  if (status === 'CLOSED' && previous.data.anonymous === true && Date.parse(previous.data.endDate ?? '') > Date.now()) {
    throw new ApiError('invalid', 'Anonymous ballots use their original deadline for reveal. Wait for that deadline before closing.');
  }
  await writeRecord({ ...previous.data, status }, { previousCid: previous.cid });
  return getVote('poll', id);
}

export async function editPollDraft(id: string, title: string, description: string, texts: string[]): Promise<VoteDetail> {
  const accountId = me();
  if (!accountId) throw new ApiError('device-locked');
  const previous = await view().head('poll', id);
  if (!previous || previous.data.ownerId !== accountId) throw new ApiError('not-found');
  if (previous.data.status !== 'DRAFT' || previous.data.proposalId) throw new ApiError('invalid', 'Only ordinary draft polls can be edited.');
  const options = texts.map(text => text.trim());
  if (title.trim().length < 3 || title.length > 200 || description.length > 1000 || options.length < 2 || options.length > 100 ||
      options.some(text => !text || text.length > 200) || new Set(options.map(t => t.toLowerCase())).size !== options.length) throw new ApiError('invalid', 'Check the question and distinct answer options.');
  await writeRecord({ ...previous.data, title: title.trim(), description, options: options.map((text, i) => ({ id: previous.data.options?.[i]?.id ?? uuid(), text })),
    maxSelections: previous.data.pollType === 'SINGLE_CHOICE' ? 1 : options.length,
  }, { previousCid: previous.cid });
  return getVote('poll', id);
}

export async function castAccountVote(kind: VoteKind, id: string, choice: AnonChoice): Promise<{ receipt: string }> {
  const my = me();
  if (!my) throw new ApiError('device-locked');
  const v = view();
  const record = await v.head(kind, id);
  if (!record || !(kind === 'poll' ? await canViewPoll(v, record.data, my) : await canViewElection(v, record.data, my, Date.now()))) {
    throw new ApiError('not-found');
  }
  const d = record.data;
  if (d.anonymous === true || d.isAnonymous === true) throw new ApiError('invalid', 'Anonymous votes must use the anonymous ballot path.');
  const closed = votingClosedReason(kind, d);
  if (closed) throw new ApiError('voting-closed', closed);
  const ineligible = await ineligibleReason(v, kind, d, my);
  if (ineligible) throw new ApiError('not-eligible', ineligible);
  const normalized = await validateChoice(v, kind, d, choice);
  const type = kind === 'poll' ? 'ballot' : 'election-ballot';
  const ballotId = `${id}|${my}`;
  const previous = await v.head(type, ballotId);
  const signed = await writeRecord({ type, id: ballotId,
    ...(kind === 'poll' ? { pollId: id } : { electionId: id }), ...normalized,
  }, { previousCid: previous?.cid });
  return { receipt: signed.cid };
}

export async function getAccountBallot(kind: VoteKind, id: string): Promise<string[] | null> {
  const my = me();
  if (!my) return null;
  const detail = await getVote(kind, id);
  if (detail.anonymous) return null;
  const ballot = await view().head(kind === 'poll' ? 'ballot' : 'election-ballot', `${id}|${my}`);
  return !ballot || ballot.data.withdrawn ? null : ballot.data.ranking ?? ballot.data.selections ?? [];
}

export type VoteKind = 'poll' | 'election';
export type VoteStatus = 'draft' | 'pending-approval' | 'scheduled' | 'open' | 'closed' | 'cancelled';

export const VOTE_STATUS_LABEL: Record<VoteStatus, string> = {
  draft: 'Draft',
  'pending-approval': 'Awaiting approval',
  scheduled: 'Scheduled',
  open: 'Voting open',
  closed: 'Voting closed',
  cancelled: 'Cancelled',
};

/** Same eyebrow wording as the web poll page (KIND_EYEBROW). */
export type VoteContext = 'poll' | 'proposal' | 'rules' | 'removal' | 'election';
export const CONTEXT_LABEL: Record<VoteContext, string> = {
  poll: 'Poll', proposal: 'Proposal vote', rules: 'Rule change vote',
  removal: 'Removal vote', election: 'Community election',
};

export interface VoteSummary {
  kind: VoteKind;
  id: string;
  communityId: string | null;
  title: string;
  context: VoteContext;
  anonymous: boolean;
  status: VoteStatus;
  statusLabel: string;
  startDate: string | null;
  endDate: string | null;
  updatedAt: string | null;
  /** This device's anonymous-vote progress (null: attributed vote, or
   *  the device is locked). Receipt and choice are only returned by
   *  getMyAnonVote (the vote screen), never in lists. */
  my: AnonProgress | null;
}

/** `withdrawn`: the latest queued/cast version on this device is a
 *  withdrawal (local secrets — the status states alone can't tell a
 *  travelling withdrawal from a travelling vote). */
export type AnonProgress = Omit<AnonVoteStatus, 'receipt' | 'choice'> & { withdrawn: boolean };

/** The device's own anonymous vote, choice + receipt included — local
 *  secrets only, shown to its owner on this device and nowhere else. */
export type MyAnonVote = AnonVoteStatus & { withdrawn: boolean };

export type AnonChoice = { selections?: string[]; ranking?: string[]; note?: string };

export interface AnonBlock {
  phase: 'open' | 'closed' | 'sealing';
  ballots: number;
  issued: number;
  disputed: boolean;
  unlocked: number;
  locked: number;
  t: number;
  poolSize: number;
  isPanelMember: boolean;
  smallElectorate: boolean;
}

export interface VoteOption { id: string; text: string; description?: string; proposerId?: string; mine?: boolean }

export interface VoteResults {
  tally: TallyResult;
  /** Ballots counted (anonymous: unlocked choices only). */
  total: number;
  options: { id: string; text: string; count: number }[];
}

export interface VoteDetail extends VoteSummary {
  canPublish: boolean;
  ownedByMe: boolean;
  storedStatus: string;
  description: string;
  options: VoteOption[];
  ranked: boolean;
  maxSelections: number;
  minSelections: number;
  /** Elections: web METHOD_LABEL text; null for polls/unknown. */
  methodLabel: string | null;
  eligibleCount: number | null;
  /** The web cast gate passes (poll route / validateElection). */
  votingOpen: boolean;
  /** Web error text for why a ballot can't be taken now; null when open. */
  closedReason: string | null;
  /** In the electorate (null while locked). */
  eligible: boolean | null;
  /** Web error text when not in the electorate. */
  ineligibleReason: string | null;
  anon: AnonBlock | null;
  /** Attributed votes: whether this account has a counted ballot. */
  myAttributedVote: boolean | null;
  /** Only when voting closed (and, for anonymous votes, ballots unlocked). */
  results: VoteResults | null;
  /** Why results are absent, in plain words; null when shown. */
  resultsNote: string | null;
  /** The vote's community is public — results carry the ADR 019 Sybil
   *  notice. The virtual 'global' community is public by definition. */
  publicCommunity: boolean;
  /** Round three (ADR 079): the advisory notice of a place group. */
  placeNotice: string | null;
  /** The community's decision effect ('binding' unless advisory). */
  decisionEffect: 'binding' | 'advisory';
  /** 5b: decision-poll plumbing for consent/objection/challenge votes. */
  pollType?: string;
  stage?: string;
  proposalId?: string | null;
  /** 5b/H: the author's "for" argument plus (on objection votes) the
   *  revealed objection notes, without names. */
  argument?: {
    for?: { text: string };
    /** 5d: the holder's reply on a removal vote. */
    reply?: { text: string };
    againstNotes: string[];
    /** This account is the proposal author and no argument exists yet. */
    canPublish?: boolean;
  };
  /** 5c/D: the closed choice poll's outcome. */
  choice?: { adopted: boolean; winnerLabel: string | null; decidedRound: number | null; ballots: number } | null;
  /** 5c/F: per-option arguments keyed by option id. */
  optionArguments?: Record<string, { text: string; authorId: string }>;
  /** Consent polls: responses counted so far (anon ballots). */
  respondedCount?: number;
}

const voteContext = (kind: VoteKind, proposalId?: string | null, pollId?: string): VoteContext => {
  if (kind === 'election') return 'election';
  // M5d: review polls link by id `moderation|<type>|<target>` on records
  // written by this node, and by proposalId `moderation:<type>:<target>`
  // on records the web POST /api/reports created.
  if (pollId?.startsWith('moderation|') || proposalId?.startsWith('moderation:')) return 'removal';
  if (!proposalId) return 'poll';
  if (proposalId.startsWith('rules:')) return 'rules';
  return 'proposal';
};

export function pollStatus(pd: any, now = Date.now()): VoteStatus {
  if (pd.status === 'DRAFT') return 'draft';
  if (pd.status === 'CLOSED' || pd.status === 'ARCHIVED') return 'closed';
  if (pd.endDate && Date.parse(pd.endDate) <= now) return 'closed';
  if (pd.startDate && Date.parse(pd.startDate) > now) return 'scheduled';
  return 'open';
}

/** effectiveElectionStatus (lib/community-election.ts) mapped to VoteStatus. */
export function electionStatus(ed: any, now = Date.now()): VoteStatus {
  const s = ed.status;
  if (s === 'CANCELLED' || s === 'REJECTED') return 'cancelled';
  if (s === 'DRAFT') return 'draft';
  if (s === 'COMPLETED') return 'closed';
  const start = ed.startDate ? Date.parse(ed.startDate) : null;
  const end = ed.endDate ? Date.parse(ed.endDate) : null;
  if (start !== null && now < start) return 'scheduled';
  if (end !== null && now >= end) return 'closed';
  if (s === 'PENDING_APPROVAL') return 'pending-approval';
  return 'open';
}

const pollCreator = (pd: any) => pd.createdById ?? pd.ownerId ?? pd.authorId;
const electionCreator = (ed: any) => ed.createdBy ?? ed.ownerId ?? ed.authorId;

/** canViewPoll port. Exported for moderation.ts (report targets, review
 *  polls) — keep it the single implementation of the web rule. */
export async function canViewPoll(v: ReplicaView, pd: any, my: string | null): Promise<boolean> {
  if (pd.status === 'DRAFT') return !!my && pollCreator(pd) === my;
  if (pd.isPublic) return true;
  if (!my) return false;
  if (pollCreator(pd) === my) return true;
  if (Array.isArray(pd.eligibleVoterIds)) return pd.eligibleVoterIds.includes(my);
  return memberOf(v, pd.communityId, my);
}

/** canViewElection port — exported for moderation.ts report targets. */
export async function canViewElection(v: ReplicaView, ed: any, my: string | null, now: number): Promise<boolean> {
  if (electionStatus(ed, now) === 'draft') {
    return !!my && (electionCreator(ed) === my || (await memberOf(v, ed.communityId, my)));
  }
  if (ed.isPublic) return true;
  if (!my) return false;
  if (electionCreator(ed) === my) return true;
  if (Array.isArray(ed.eligibleVoterIds)) return ed.eligibleVoterIds.includes(my);
  return memberOf(v, ed.communityId, my);
}

async function readMyAnonVote(kind: VoteKind, id: string): Promise<MyAnonVote> {
  const st = await getAnonVoteStatus(kind, id);
  const v = (await getVoteSecrets(kind, id))?.voter;
  return { ...st, withdrawn: v?.withdraw === true };
}

async function myProgress(kind: VoteKind, id: string, anonymous: boolean): Promise<AnonProgress | null> {
  if (!anonymous || !me()) return null;
  try {
    const { receipt: _r, choice: _c, ...rest } = await readMyAnonVote(kind, id);
    return rest;
  } catch {
    return null; // secrets unreadable while locked / corrupt — never guessed
  }
}

async function summarize(kind: VoteKind, rec: SignedObject<any>, now: number): Promise<VoteSummary> {
  const d = rec.data;
  const status = kind === 'poll' ? pollStatus(d, now) : electionStatus(d, now);
  const anonymous = d.anonymous === true;
  return {
    kind,
    id: d.id,
    communityId: d.communityId ?? null,
    title: typeof d.title === 'string' ? d.title : '(untitled)',
    context: voteContext(kind, d.proposalId, d.id),
    anonymous,
    status,
    statusLabel: VOTE_STATUS_LABEL[status],
    startDate: d.startDate ?? null,
    endDate: d.endDate ?? null,
    updatedAt: d.updatedAt ?? d.createdAt ?? null,
    my: await myProgress(kind, d.id, anonymous),
  };
}

/** Polls and elections of a community this account may see. */
export async function listVotes(communityId: string): Promise<VoteSummary[]> {
  const v = view();
  const my = me();
  const now = Date.now();
  const out: VoteSummary[] = [];
  for (const p of await v.heads('poll', (d) => d.communityId === communityId)) {
    if (await canViewPoll(v, p.data, my)) out.push(await summarize('poll', p, now));
  }
  for (const e of await v.heads('election', (d) => d.communityId === communityId)) {
    if (await canViewElection(v, e.data, my, now)) out.push(await summarize('election', e, now));
  }
  return out.sort(byUpdatedDesc);
}

/** anon-block.ts port (no shareholder flag — not shown on mobile yet). */
async function anonBlock(v: ReplicaView, kind: VoteKind, id: string, my: string | null, now: number) {
  const panel = await votePanel(v, kind, id).catch(() => undefined);
  const tally = await anonTally(v, kind, id, now);
  const parent = await v.head(kind, id);
  const m = parent?.data?.eligibleVoterIds?.length ?? 0;
  const block: AnonBlock = {
    phase: tally.phase,
    ballots: tally.ballots,
    issued: tally.issued,
    disputed: tally.disputed,
    unlocked: tally.unlocked,
    locked: tally.locked,
    t: panel?.t ?? 0,
    poolSize: panel?.pool.length ?? 0,
    isPanelMember: !!my && !!panel && panel.pool.includes(my),
    smallElectorate: m > 0 && m < 5,
  };
  return { block, choices: tally.choices };
}

async function electionOptions(v: ReplicaView, ed: any, my: string | null): Promise<VoteOption[]> {
  const noms = await v.heads('candidacy', (d) => d.electionId === ed.id);
  const approvals = await v.heads('candidacy-approval', (d) => d.electionId === ed.id);
  const approved = new Set(approvals.filter((a) => a.data?.approved === true).map((a) => a.data.candidateId));
  const snap: string[] = Array.isArray(ed.candidateSnapshotIds) ? ed.candidateSnapshotIds : [];
  const isCreator = !!my && electionCreator(ed) === my;
  const out: VoteOption[] = [];
  for (const n of noms) {
    const d = n.data;
    const cid = d.accountId ?? d.authorId;
    if (d.status === 'withdrawn') continue;
    if (snap.length ? !snap.includes(cid) : !(approved.has(cid) || isCreator)) continue;
    out.push({
      id: cid,
      // The account profile name wins; the typed name on older
      // nominations is only a fallback (shared candidateName).
      text: (await candidateName(v, cid, d.name)) ?? cid,
      description: typeof d.statement === 'string' && d.statement ? d.statement : undefined,
    });
  }
  return out;
}

function countResults(options: VoteOption[], ballots: AnonChoice[], method: DecisionMethod): VoteResults {
  const counted = tally(method, ballots.map(b => ({ single: b.selections?.[0], multiple: b.selections, ranked: b.ranking })),
    { candidateIds: options.map(o => o.id) });
  const counts = new Map(counted.results.map(r => [r.candidateId, r.votes]));
  return {
    tally: counted,
    total: ballots.length,
    options: options.map((o) => ({ id: o.id, text: o.text, count: counts.get(o.id) ?? 0 })),
  };
}

/** One poll or election, read-only. */
export async function getVote(kind: VoteKind, id: string): Promise<VoteDetail> {
  const v = view();
  const rec = await v.head(kind, id);
  if (!rec) throw new ApiError('not-found');
  const my = me();
  const now = Date.now();
  const d = rec.data;
  const visible = kind === 'poll' ? await canViewPoll(v, d, my) : await canViewElection(v, d, my, now);
  if (!visible) throw new ApiError('not-found'); // indistinguishable from missing, like the web
  const base = await summarize(kind, rec, now);
  // 5c/D: a choice-stage poll stores only the fixed options — the full
  // ballot derives the counted alternatives and Neither.
  let options: VoteOption[] = kind === 'poll'
    ? (d.options ?? []).map((o: any) => ({
        id: String(o.id), text: String(o.text ?? ''),
        description: typeof o.description === 'string' && o.description ? o.description : undefined,
      }))
    : await electionOptions(v, d, my);
  let choiceBlock: { adopted: boolean; winnerLabel: string | null; decidedRound: number | null; ballots: number } | null = null;
  let optionArguments: Record<string, { text: string; authorId: string }> = {};
  const proposerOf: Record<string, string | undefined> = {};
  if (kind === 'poll' && d.stage === 'choice' && d.proposalId) {
    const proposal = await v.head('proposal', d.proposalId).catch(() => undefined);
    const rules = d.communityId ? await effectiveRules(v, d.communityId, now).catch(() => null) : null;
    if (proposal && rules) {
      const ct = await choiceTally(v, rec, rules, now).catch(() => null);
      if (ct) {
        const altAuthors = new Map<string, string>();
        for (const o of ct.options) {
          if (o.kind === 'alternative') {
            const alt = await v.head('alternative', o.id).catch(() => undefined);
            if (alt) altAuthors.set(o.id, alt.data.authorId);
          }
        }
        options = ct.options.map((o) => {
          const proposerId = o.kind === 'fixed' ? proposal.data.authorId
            : o.kind === 'alternative' ? altAuthors.get(o.id) : undefined;
          return { id: o.id, text: o.label, proposerId, mine: !!my && proposerId === my };
        });
        if (!ct.pending) {
          choiceBlock = {
            adopted: ct.adopted, winnerLabel: ct.winnerLabel ?? null,
            decidedRound: ct.decidedRound ?? null, ballots: ct.counted,
          };
        }
        for (const o of ct.options) {
          const arg = await v.head('argument', `${d.id}|${o.id}`).catch(() => undefined);
          if (arg) optionArguments[o.id] = { text: arg.data.text, authorId: arg.data.authorId };
        }
      }
    }
  }
  if (kind === 'poll' && d.stage === 'election') {
    const names = await displayNames(v, options.map((o) => o.text), { alwaysTag: true });
    options = options.map((o) => ({ ...o, text: names.get(o.text) ?? o.text }));
  }
  const ranked = (kind === 'poll' ? d.pollType : d.electionType) === 'RANKED_CHOICE';
  const method: DecisionMethod = ranked ? 'ranked-choice' : kind === 'election' && d.electionType === 'MAJORITY' ? 'majority'
    : kind === 'poll' && d.pollType === 'MULTIPLE_CHOICE' ? 'approval' : 'plurality';
  let anon: AnonBlock | null = null;
  let results: VoteResults | null = null;
  let resultsNote: string | null = null;
  let myAttributedVote: boolean | null = null;
  const closed = base.status === 'closed';
  if (base.anonymous) {
    const a = await anonBlock(v, kind, id, my, now);
    anon = a.block;
    if (a.block.phase === 'open') {
      resultsNote = `Results appear when voting closes. Ballots so far: ${a.block.ballots} · Voting tokens issued: ${a.block.issued}.`;
    } else if (a.block.phase === 'sealing') {
      resultsNote = 'Counting is in progress. The result appears once the panel devices confirm which ballots they held when voting closed; at least one of them needs to open demOS.';
    } else if (a.block.locked > 0 && a.block.unlocked === 0) {
      resultsNote = `Unlocking ballots: ${a.block.unlocked} of ${a.block.ballots}`;
    } else {
      results = countResults(options, a.choices, method);
      if (a.block.locked > 0) resultsNote = `Unlocking ballots: ${a.block.unlocked} of ${a.block.ballots}`;
    }
  } else {
    const ballots = kind === 'poll' ? await pollBallots(v, id) : await electionBallots(v, id);
    myAttributedVote = my ? ballots.some((b) => b.data.authorId === my) : null;
    if (!closed) resultsNote = 'Results appear here when voting closes.';
    else results = countResults(options, ballots.map((b) => b.data), method);
  }
  const closedReason = votingClosedReason(kind, d, now);
  const inel = my ? await ineligibleReason(v, kind, d, my) : undefined;
  const community = d.communityId ? await v.head('community', d.communityId).catch(() => undefined) : undefined;
  const publicCommunity = !!d.communityId &&
    (d.communityId === 'global' || (community?.data?.visibility ?? 'public') !== 'private');
  const place = d.communityId ? await placeOf(v, d.communityId).catch(() => null) : null;
  const effectRules = d.communityId ? await effectiveRules(v, d.communityId, now).catch(() => null) : null;
  return {
    ...base,
    canPublish: kind === 'poll' && d.status === 'DRAFT' && d.ownerId === my,
    ownedByMe: !!my && d.ownerId === my,
    storedStatus: d.status,
    description: typeof d.description === 'string' ? d.description : '',
    options,
    ranked,
    maxSelections: typeof d.maxSelections === 'number' ? d.maxSelections : 1,
    minSelections: typeof d.minSelections === 'number' ? d.minSelections : 1,
    methodLabel: kind === 'election' ? (METHOD_LABEL[d.electionType] ?? null) : null,
    eligibleCount: Array.isArray(d.eligibleVoterIds) ? d.eligibleVoterIds.length : null,
    votingOpen: closedReason === null,
    closedReason,
    eligible: inel === undefined ? null : inel === null,
    ineligibleReason: inel ?? null,
    anon,
    myAttributedVote,
    results,
    resultsNote,
    publicCommunity,
    placeNotice: place ? placeAdvisoryNotice(place.name) : null,
    decisionEffect: effectRules?.decisionEffect === 'advisory' ? 'advisory' : 'binding',
    pollType: kind === 'poll' ? d.pollType : undefined,
    stage: kind === 'poll' ? d.stage : undefined,
    proposalId: d.proposalId ?? null,
    argument: await argumentBlock(v, kind, id, d, my),
    respondedCount: d.pollType === 'CONSENT' && anon ? anon.ballots : undefined,
    choice: choiceBlock,
    optionArguments,
  };
}

/** 5b/H: the argument columns — the proposal author's 'for' argument
 *  record, and (on an objection vote) the revealed objection notes of
 *  the consent poll it answers, names never attached. */
async function argumentBlock(
  v: ReplicaView, kind: VoteKind, id: string, d: any, my: string | null,
): Promise<VoteDetail['argument']> {
  if (kind !== 'poll' || (!d.proposalId && d.stage !== 'removal')) return undefined;
  const reply = d.stage === 'removal'
    ? await v.head('argument', `${id}|reply`).catch(() => undefined)
    : undefined;
  const arg = await v.head('argument', `${id}|for`).catch(() => undefined);
  const proposal = await v.head('proposal', d.proposalId).catch(() => undefined);
  const againstNotes: string[] = [];
  if (d.stage === 'objection-vote') {
    const consent = await v.head('poll', `${d.proposalId}|consent`).catch(() => undefined);
    if (consent) {
      const tallyNow = await anonTally(v, 'poll', consent.data.id, Date.now());
      const byText = new Map((consent.data.options ?? []).map((o: any) => [o.id, o.text]));
      for (const c of tallyNow.choices) {
        if (byText.get(c.selections?.[0]) === 'Object' && c.note?.trim()) {
          againstNotes.push(c.note.trim());
        }
      }
    }
  }
  return {
    ...(arg ? { for: { text: arg.data.text } } : {}),
    ...(reply ? { reply: { text: reply.data.text } } : {}),
    againstNotes,
    canPublish: !!my && proposal?.data.authorId === my && !arg,
  };
}

/** 5b/H: the proposal author publishes the 'for' argument on a
 *  deciding poll — one deterministic record; the engine refuses
 *  'against' until removal replies land (5d). */
export async function publishArgument(pollId: string, text: string, side = 'for'): Promise<void> {
  if (!me()) throw new ApiError('device-locked');
  const rec = await view().head('poll', pollId);
  if (!rec) throw new ApiError('not-found');
  if (typeof text !== 'string' || !text.trim()) throw new ApiError('invalid', 'Write the argument first.');
  // 5c/F: on a choice poll the side is the option id; the engine
  // enforces that only that option's proposer writes it.
  const argId = `${pollId}|${side}`;
  if (await view().head('argument', argId)) {
    throw new ApiError('invalid', 'An argument is already published.');
  }
  try {
    await writeRecord({ type: 'argument', id: argId, pollId, side, text: text.trim() });
  } catch (e) {
    if (e instanceof RecordRejected) throw new ApiError('rejected', e.reason);
    throw e;
  }
}

/* ----------------------- M5c: casting anonymous votes ----------------------- */

/** Web METHOD_LABEL (app/elections/[id]/page.tsx). */
export const METHOD_LABEL: Record<string, string> = {
  FIRST_PAST_THE_POST: 'First past the post',
  MAJORITY: 'Majority',
  RANKED_CHOICE: 'Ranked choice',
};

/**
 * Why this vote can't take a ballot right now, or null when it can —
 * the web's gates verbatim: POST /api/polls/[id]/vote (poll) and
 * validateElection (app/api/elections/[electionId]/votes/utils.ts).
 */
export function votingClosedReason(kind: VoteKind, d: any, now = Date.now()): string | null {
  if (kind === 'poll') {
    if (d.status !== 'PUBLISHED') return 'This poll is not currently accepting votes';
    if (d.startDate && Date.parse(d.startDate) > now) return 'Voting has not started yet';
    if (d.endDate && Date.parse(d.endDate) < now) return 'Voting has ended';
    return null;
  }
  if (d.status === 'DRAFT') return 'This election is still a draft';
  if (d.status === 'CANCELLED' || d.status === 'COMPLETED' || d.status === 'REJECTED') return 'This election is finished';
  if (d.startDate && now < Date.parse(d.startDate)) return 'Election has not started yet';
  if (d.endDate && now >= Date.parse(d.endDate)) return 'Election has already ended';
  if (d.status !== 'SCHEDULED' && d.status !== 'IN_PROGRESS') return 'Election is not accepting votes';
  return null;
}

/** Electorate gates, web wording: poll route lines "private poll
 *  without a community" + "community votes use the snapshot";
 *  elections: assertEligible. */
/** Exported for moderation.ts's attributed review-poll cast — same gate. */
export async function ineligibleReason(v: ReplicaView, kind: VoteKind, d: any, my: string): Promise<string | null> {
  if (kind === 'poll') {
    if (!d.communityId && !d.isPublic) {
      const ok = Array.isArray(d.eligibleVoterIds) ? d.eligibleVoterIds.includes(my) : pollCreator(d) === my;
      if (!ok) return 'This vote is restricted to its invited electorate';
    }
    if (d.communityId) {
      if (Array.isArray(d.eligibleVoterIds)) {
        if (!d.eligibleVoterIds.includes(my)) return 'You were not eligible when this vote opened.';
      } else if (!(await memberOf(v, d.communityId, my))) return 'Community members only';
    }
    return null;
  }
  if (Array.isArray(d.eligibleVoterIds)) {
    return d.eligibleVoterIds.includes(my) ? null : 'You were not eligible when this election opened.';
  }
  if (d.communityId && !(await memberOf(v, d.communityId, my))) return 'Community members only';
  return null;
}

/** The candidate set a ballot may name — electionCandidateIds
 *  (lib/community-election.ts): the scheduled snapshot, else approved. */
async function electionCandidateIds(v: ReplicaView, ed: any): Promise<string[]> {
  if (Array.isArray(ed.candidateSnapshotIds) && ed.candidateSnapshotIds.length > 0) return ed.candidateSnapshotIds;
  const approvals = await v.heads('candidacy-approval', (x) => x.electionId === ed.id);
  return approvals.filter((a) => a.data?.approved === true).map((a) => String(a.data.candidateId));
}

/** Choice validation with the web's error strings — the poll route's
 *  option/selection checks and validateElectionBallot. Returns the
 *  normalized choice in the shape the web stores in secrets:
 *  ranked → { ranking } in preference order, otherwise { selections }. */
async function validateChoice(v: ReplicaView, kind: VoteKind, d: any, choice: AnonChoice): Promise<AnonChoice> {
  const bad = (reason: string) => new ApiError('invalid', reason);
  if (kind === 'poll') {
    const ranked = d.pollType === 'RANKED_CHOICE';
    const ids = (ranked ? choice.ranking : choice.selections) ?? [];
    if (!Array.isArray(ids) || ids.some((x) => typeof x !== 'string')) throw bad('Choose at least one option');
    if (new Set(ids).size !== ids.length) throw bad('Each option can only be selected once');
    if (d.pollType === 'SINGLE_CHOICE' && ids.length > 1) throw bad('This vote allows only one option');
    // 5c/D: a choice-stage poll stores only the fixed options — the
    // counted alternatives are derived ballot options.
    let validIds = (d.options ?? []).map((o: any) => String(o.id));
    if (d.stage === 'choice' && d.proposalId) {
      const proposal = await v.head('proposal', d.proposalId).catch(() => undefined);
      const rules = d.communityId ? await effectiveRules(v, d.communityId).catch(() => null) : null;
      if (proposal && rules) {
        const cutoff = (await suggestionCutoffMs(v, d.proposalId, rules).catch(() => undefined)) ?? Date.now();
        const poll = await v.head('poll', d.id).catch(() => undefined);
        if (poll) validIds = (await choiceBallotOptions(v, proposal, poll, cutoff)).map((o) => o.id);
      }
    }
    const valid = new Set(validIds);
    const invalid = ids.filter((x) => !valid.has(x));
    if (invalid.length) throw bad(`Invalid option IDs: ${invalid.join(', ')}`);
    const min = typeof d.minSelections === 'number' ? d.minSelections : 1;
    const max = typeof d.maxSelections === 'number' ? d.maxSelections : 1;
    if (ids.length < min) throw bad(`You must select at least ${min} option${min > 1 ? 's' : ''}`);
    if (ids.length > max) throw bad(`You can select at most ${max} option${max > 1 ? 's' : ''}`);
    // Consent responses may carry a sealed reason, capped at the
    // community's argument length (the engine can't see inside the seal).
    const note = d.pollType === 'CONSENT' && typeof choice.note === 'string' && choice.note.trim()
      ? choice.note.trim().slice(0, d.ruleSnapshot?.argumentMaxChars ?? 1500)
      : undefined;
    return ranked ? { ranking: [...ids] } : { selections: [...ids], ...(note ? { note } : {}) };
  }
  const allowed = new Set(await electionCandidateIds(v, d));
  const type = d.electionType ?? d.type;
  if (type === 'RANKED_CHOICE') {
    const ids = choice.ranking ?? [];
    if (!Array.isArray(ids) || ids.length < 1) throw bad('Ranked ballots must rank at least one candidate');
    if (ids.some((x) => typeof x !== 'string' || !allowed.has(x))) throw bad('Ballot names a candidate that is not on this ballot');
    if (new Set(ids).size !== ids.length) throw bad('Each candidate may be ranked once');
    return { ranking: [...ids] };
  }
  if (type === 'FIRST_PAST_THE_POST' || type === 'MAJORITY') {
    const ids = choice.selections ?? [];
    if (!Array.isArray(ids) || ids.length !== 1) throw bad('Choose exactly one candidate');
    if (typeof ids[0] !== 'string' || !allowed.has(ids[0])) throw bad('Ballot names a candidate that is not on this ballot');
    return { selections: [ids[0]] };
  }
  throw bad('This election method is not supported');
}

async function anonVoteRecord(kind: VoteKind, id: string): Promise<{ v: ReplicaView; d: any; my: string }> {
  const my = me();
  if (!my) throw new ApiError('device-locked');
  const v = view();
  const rec = await v.head(kind, id);
  if (!rec) throw new ApiError('not-found');
  const d = rec.data;
  const visible = kind === 'poll' ? await canViewPoll(v, d, my) : await canViewElection(v, d, my, Date.now());
  if (!visible) throw new ApiError('not-found');
  // Attributed voting from the phone is out of M5c scope — never write
  // an account-linked ballot through this path.
  if (d.anonymous !== true) throw new ApiError('invalid', 'Voting on attributed votes from this app is not available yet.');
  return { v, d, my };
}

/** This device's own anonymous vote (state, tokens, receipt, choice,
 *  withdrawn) — null when the vote is attributed or the device locked. */
export async function getMyAnonVote(kind: VoteKind, id: string): Promise<MyAnonVote | null> {
  const rec = await view().head(kind, id);
  if (!rec) throw new ApiError('not-found');
  if (rec.data.anonymous !== true || !me()) return null;
  try {
    return await readMyAnonVote(kind, id);
  } catch {
    return null; // secrets unreadable — never guessed
  }
}

/**
 * Cast (or change) this device's anonymous vote: validates exactly as
 * the web routes do, then queues through requestAnonVote — the choice
 * lands in encrypted local secrets; the duty loop mints the blinded
 * token and relays a ballot-key-signed record. A change re-queues with
 * the same ballot key/token, producing a new version (new receipt).
 */
export async function castAnonVote(kind: VoteKind, id: string, choice: AnonChoice): Promise<MyAnonVote> {
  const { v, d, my } = await anonVoteRecord(kind, id);
  const closed = votingClosedReason(kind, d);
  if (closed) throw new ApiError('voting-closed', closed);
  const inel = await ineligibleReason(v, kind, d, my);
  if (inel) throw new ApiError('not-eligible', inel);
  const normalized = await validateChoice(v, kind, d, choice);
  await requestAnonVote(kind, id, normalized);
  return readMyAnonVote(kind, id);
}

/** Change of mind while voting is open — the same path as casting. */
export const changeVote = castAnonVote;

/**
 * Withdraw this device's anonymous vote — a ballot-key-signed withdrawn
 * version queued through the relay. Nothing pending or cast →
 * ApiError('no-ballot', 'No ballot found') (the web's 404 text).
 */
export async function withdrawMyVote(kind: VoteKind, id: string): Promise<MyAnonVote> {
  const { d } = await anonVoteRecord(kind, id);
  const closed = votingClosedReason(kind, d);
  if (closed) throw new ApiError('voting-closed', closed);
  try {
    await withdrawAnonVote(kind, id);
  } catch (e) {
    if ((e as Error)?.message === 'no-ballot') throw new ApiError('no-ballot', 'No ballot found');
    throw e;
  }
  return readMyAnonVote(kind, id);
}

/* -------------- M5c: receipt verification (lib/vote-verification) -------------- */

export interface ReceiptResult {
  found: boolean;
  verified: boolean;
  kind?: 'poll' | 'election';
  pollId?: string;
  electionId?: string;
  signatureValid?: boolean;
  status?: 'counted' | 'replaced' | 'withdrawn' | 'not-counted';
  optionIds?: string[];
  log?: LogInclusion | null;
  summary?: string;
  reason?: string;
}

const NOT_FOUND: ReceiptResult = {
  found: false,
  verified: false,
  reason: 'No vote with this receipt was found. Check the receipt for typos — or the vote may not have been recorded.',
};

async function findVersion(receipt: string) {
  for (const type of ['ballot', 'election-ballot', 'anon-ballot'] as const) {
    const all = await allVersionsOf(type);
    for (const o of all) {
      if (o.cid === receipt) {
        return { obj: o, kind: type === 'ballot' ? 'poll' as const : 'election' as const };
      }
    }
  }
  return null;
}

/** Private community → members only; outsiders get NOT_FOUND. */
async function privateGate(v: ReplicaView, communityId: string | undefined, userId: string | null): Promise<boolean> {
  if (!communityId) return true;
  const community = await v.head('community', communityId);
  if (community?.data?.visibility !== 'private') return true;
  return userId ? await isMember(v, communityId, userId).catch(() => false) : false;
}

const positionText = (log: LogInclusion | null) => log
  ? ` at position ${log.seq} of the community's signed log` +
    (log.witnesses.length ? `, witnessed by ${log.witnesses.length} member${log.witnesses.length === 1 ? '' : 's'}` : '')
  : '';

/**
 * Port of demos/app/lib/vote-verification.ts `verifyReceipt` over the
 * phone's node: serverView → nodeView, hybridStorage → the node store.
 * Same ReceiptResult shape and summary strings. One deliberate
 * tightening: an anon-ballot whose vote this node cannot see (a sealed
 * poll in a private community this account can't decrypt) returns
 * NOT_FOUND — the web's private check would be skipped there because
 * the community can't be resolved, and the phone must not answer for
 * a community it holds no key for.
 */
export async function verifyMyReceipt(receipt: string): Promise<ReceiptResult> {
  const r = receipt.trim();
  if (!r) return NOT_FOUND;
  const v = view();
  const userId = me();
  const hit = await findVersion(r);
  if (!hit) return NOT_FOUND;
  const { obj, kind } = hit;
  const d = obj.data ?? {};

  if (d.type === 'anon-ballot') {
    const vk = (d.voteKind === 'election' ? 'election' : 'poll') as 'poll' | 'election';
    const vId = d.voteId as string;
    if (!(await v.head(vk, vId).catch(() => undefined))) return NOT_FOUND; // mobile tightening (above)
    const communityId = await communityIdOf(v, d).catch(() => undefined);
    if (!(await privateGate(v, communityId, userId))) return NOT_FOUND;
    const versions = await v.versions('anon-ballot', d.id);
    const head = resolveHead(versions).head;
    const stored = await _storage.get(obj.cid).catch(() => undefined);
    const signatureValid = await _storage.verifyData((stored ?? obj) as any).catch(() => false);
    const countedHeads = await v.heads('anon-ballot',
      (x: any) => x.voteKind === vk && x.voteId === vId && x.withdrawn !== true);
    const inCount = countedHeads.some((h) => h.cid === obj.cid);
    let status: ReceiptResult['status'];
    if (head?.data?.withdrawn === true) status = 'withdrawn';
    else if (inCount) status = 'counted';
    else if ((head ? head.cid : undefined) !== obj.cid) status = 'replaced';
    else status = 'not-counted';
    const log = communityId ? await logInclusion(v, communityId, obj.cid).catch(() => null) : null;
    const tally = await anonTally(v, vk, vId, Date.now()).catch(() => undefined);
    const choice = tally?.phase === 'closed' ? tally.choices.find((c) => c.cid === obj.cid) : undefined;
    const verified = signatureValid && status === 'counted';
    const position = positionText(log);
    const summary =
      status === 'counted'
        ? `This ballot is counted${position ? ` and sits${position}` : ''}.`
        : status === 'replaced'
          ? 'This ballot was replaced by a newer ballot — check the latest receipt.'
          : status === 'withdrawn'
            ? 'This ballot was withdrawn and is not counted.'
            : 'This ballot was recorded but is not counted.';
    return {
      found: true,
      kind: vk,
      ...(vk === 'poll' ? { pollId: vId } : { electionId: vId }),
      signatureValid,
      status,
      optionIds: choice ? (choice.selections ?? choice.ranking ?? []) : [],
      log,
      verified,
      summary,
    };
  }

  const communityId = await communityIdOf(v, d).catch(() => undefined);
  if (!(await privateGate(v, communityId, userId))) return NOT_FOUND;
  const versions = await v.versions(d.type, d.id);
  const head = resolveHead(versions).head;
  const headCid = head ? head.cid : undefined;
  const stored = await _storage.get(obj.cid).catch(() => undefined);
  const signatureValid = await _storage.verifyData((stored ?? obj) as any).catch(() => false);
  const { counted } = await countedBallots(v, kind, d.type === 'ballot' ? d.pollId : d.electionId);
  const inCount = counted.some((c) => c.cid === obj.cid);
  let status: ReceiptResult['status'];
  if (head?.data?.withdrawn === true) status = 'withdrawn';
  else if (inCount) status = 'counted';
  else if (headCid !== obj.cid) status = 'replaced';
  else status = 'not-counted';
  const log = communityId ? await logInclusion(v, communityId, obj.cid).catch(() => null) : null;
  const verified = signatureValid && status === 'counted';
  const position = positionText(log);
  const summary =
    status === 'counted'
      ? `Your ballot is counted${position ? ` and sits${position}` : ''}.`
      : status === 'replaced'
        ? 'This ballot was replaced by a newer ballot — check your latest receipt.'
        : status === 'withdrawn'
          ? 'This ballot was withdrawn and is not counted.'
          : 'This ballot was recorded but is not counted.';
  return {
    found: true,
    kind,
    ...(d.pollId !== undefined ? { pollId: d.pollId } : {}),
    ...(d.electionId !== undefined ? { electionId: d.electionId } : {}),
    signatureValid,
    status,
    optionIds: d.withdrawn ? [] : (d.selections ?? d.ranking ?? []),
    log,
    verified,
    summary,
  };
}

/** The device's own anonymous-vote progression for a vote (the brief's
 *  getVoteStatus) — null when attributed or locked. */
export async function getVoteStatus(kind: VoteKind, id: string): Promise<AnonProgress | null> {
  const rec = await view().head(kind, id);
  if (!rec) throw new ApiError('not-found');
  return myProgress(kind, id, rec.data.anonymous === true);
}
