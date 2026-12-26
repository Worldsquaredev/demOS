/**
 * Proposals — semantics of api/communities/[id] (proposal list),
 * api/proposals/[id] (GET) and lib/ui/proposal-stage (phase): drafts are
 * hidden from non-members; a proposal is readable by its owner, an
 * accepted/invited collaborator, or a member of its community. Seconds
 * are `second` entries, revisions `proposalVersion` records, and the
 * decision is the proposal's (single) decision poll.
 */
import type { SignedObject } from '../../vendor/hybrid/storage/types';
import type { ReplicaView } from '../../vendor/core/records/types';
import {
  activeSeconds, decisionPoll, effectiveRules, proposalRules, entryHead, membersOf, pollBallots, roleOf, firstPublishedAt,
  proposalStatus,
} from '../../vendor/core/records/views';
import { evaluateBinaryDecision, ruleChangeGate } from '../../vendor/core/records/rules';
import { applyLinksChange, describeLinksChange, diffLinks, isLinksChange, type LinksChange } from '../../vendor/core/records/links';
import { communityLinks } from '../../vendor/core/governance/links';
import {
  agendaBarSeconds, suggestionCutoffMs, countedAlternatives, textChangeable,
  SUGGESTION_DECLINE_MS, stagePolls, stageOfPollId, consentRounds,
} from '../../vendor/core/governance/flow';
import {
  proposalOutcome, communityRegister,
  type ProposalOutcome as GovernanceOutcome, type RegisterEntry,
} from '../../vendor/core/governance/outcome';
import { anonTally } from '../../vendor/core/voting/anon';
import { writeRecord, RecordRejected } from '../write';
import { ApiError, byUpdatedDesc, me, memberOf, profileName, uuid, view } from './common';
import { delivery } from './delivery';
import { DeliveryError } from '../../vendor/core/community-delivery';
import { MAX_TAGS_PER_PROPOSAL } from '../../vendor/core/tags';
import { displayNames } from '../../vendor/core/identity/names';

export type ProposalPhase = 'needs-second' | 'ready' | 'voting' | 'closed';
export type ProposalStage = 'draft' | 'archived' | ProposalPhase;

/** Same labels as demos/app/lib/ui/proposal-stage.ts PHASE_LABEL. */
export const STAGE_LABEL: Record<ProposalStage, string> = {
  draft: 'Draft',
  archived: 'Archived',
  'needs-second': 'Needs a second',
  ready: 'Ready for a vote',
  voting: 'Vote open',
  closed: 'Vote closed',
};

export type ProposalOutcome = 'passed' | 'not-passed' | 'counting';
export const OUTCOME_LABEL: Record<ProposalOutcome, string> = {
  passed: 'Passed',
  'not-passed': 'Did not pass',
  counting: 'Counting ballots',
};

export interface ProposalSummary {
  id: string;
  communityId: string | null;
  title: string;
  summary: string;
  /** Stored status (draft / in_review / published / archived). */
  status: string | null;
  stage: ProposalStage;
  /** Status chip text, e.g. "Vote closed · Passed". */
  stageLabel: string;
  outcome: ProposalOutcome | null;
  authorId: string | null;
  /** Display name in the list's context (ADR 078: ID tag on collision). */
  authorName?: string | null;
  updatedAt: string | null;
  decisionPollId: string | null;
}

export interface ProposalSection { title: string; content: string }

export interface ProposalDetail extends ProposalSummary {
  authorName: string | null;
  sections: ProposalSection[];
  /** Number of stored revisions; a never-edited proposal is version 1. */
  versionCount: number;
  seconds: number;
  secondsRequired: number;
  discussionEndsAt: string | null;
  canOpenVote: boolean;
  /** Whether the unlocked account holds an active second entry. */
  secondedByMe: boolean;
  /** A decision poll exists — text edits, seconds and collaborators freeze. */
  frozen: boolean;
  /** Engine role of the unlocked account (null = no collaborator record). */
  myRole: 'owner' | 'admin' | 'editor' | 'viewer' | null;
  /** True while this account holds an 'invited' collaboration entry. */
  invitedByMe: boolean;
  /** author/admin/editor — mirrors the web PUT's canEdit rule. */
  canEdit: boolean;
  collaborators: CollaboratorItem[];
  attachments: AttachmentItem[];
  autoSubmitTo: string | null;
  tagIds: string[];
  submissionNotice: string | null;
  /** 5b/G: derived outcome (stage polls, challenge, review) — null
   *  outside a community. */
  decisionOutcome: GovernanceOutcome | null;
  /** 5b/L: response progress while a consent poll is open — "n of N
   *  have responded · closes <time>". */
  responses: { responded: number; eligible: number; closes: string | null } | null;
  createdAt: string | null;
  /** 5c/E: the proposal's own ballot options (ranked choice from the
   *  start), when it has any. */
  options?: string[];
  /** Set when the proposal changes the community's exterior comms links. */
  linksChange?: LinksChange;
  /** 5c: the community's decision method is not 'classic' and this is
   *  not a rule change — revisions, suggestions and alternatives apply. */
  governed: boolean;
}

/** One proposalVersion record — the durable revision appended on every
 *  edit (api/proposals/[id]/versions GET shape). */
export interface ProposalRevision {
  id: string;
  version: number;
  title: string;
  description: string;
  sections: ProposalSection[];
  tagIds: string[];
  authorId: string | null;
  authorName: string | null;
  createdAt: string | null;
}

/** Entry-model collaborator (collaboratorsOf shape): 'invited' shows as
 *  'pending'; 'revoked' entries are history and never listed. */
export interface CollaboratorItem {
  userId: string;
  name: string | null;
  role: string;
  status: 'pending' | 'accepted' | 'declined';
  invitedById: string | null;
  invitedAt: string | null;
  acceptedAt: string | null;
}

/** proposal-attachment record — metadata only. On mobile there is no
 *  file upload: the record carries name/type/size references. */
export interface AttachmentItem {
  id: string;
  storageName?: string;
  contentHash?: string;
  name: string;
  type: string;
  size: number | null;
  createdAt: string | null;
  uploadedById: string | null;
}

const isClosed = (pd: any, now: number) =>
  pd.status === 'CLOSED' || pd.status === 'ARCHIVED' ||
  (!!pd.endDate && Date.parse(pd.endDate) < now);

/** For/Against outcome of a closed decision poll — the same evaluation
 *  as effectiveRules / the poll route's governanceOutcome. */
async function outcomeOf(v: ReplicaView, poll: SignedObject<any>, ruleChange: boolean): Promise<ProposalOutcome> {
  const pd = poll.data;
  const optIds = new Map<string, string>((pd.options ?? []).map((o: any) => [o.id, o.text]));
  let forCount = 0, againstCount = 0, ballotsCast = 0;
  const count = (sel?: string) => {
    const t = sel !== undefined ? optIds.get(sel) : undefined;
    if (t === 'For') forCount++;
    else if (t === 'Against') againstCount++;
  };
  if (pd.anonymous === true) {
    const tally = await anonTally(v, 'poll', pd.id, Date.now());
    if (tally.locked > 0) return 'counting';
    ballotsCast = tally.choices.length;
    for (const c of tally.choices) count(c.selections?.[0]);
  } else {
    const ballots = await pollBallots(v, pd.id);
    ballotsCast = ballots.length;
    for (const b of ballots) count(b.data.selections?.[0]);
  }
  const rules = pd.communityId ? await effectiveRules(v, pd.communityId).catch(() => null) : null;
  const snap = pd.ruleSnapshot ?? {};
  const o = evaluateBinaryDecision({
    forCount, againstCount, ballotsCast,
    eligibleCount: pd.eligibleVoterIds?.length ?? 0,
    quorumPercent: snap.quorumPercent ?? rules?.quorumPercent ?? 0,
    approvalThreshold: ruleChange
      ? (snap.ruleChangeThresholdPercent ?? rules?.ruleChangeThresholdPercent ?? 67) / 100
      : undefined,
  });
  return o.passed ? 'passed' : 'not-passed';
}

async function stageOf(v: ReplicaView, p: SignedObject<any>, now: number) {
  const d = p.data;
  const poll = await decisionPoll(v, d.id).catch(() => undefined);
  const rules = d.communityId ? await proposalRules(v, d).catch(() => null) : null;
  const windowStart = now - (rules?.secondsWindowDays ?? 60) * 86400000;
  const seconds = [...(await activeSeconds(v, d.id).catch(() => new Map<string, number>())).values()].filter(t => t >= Math.max(0, windowStart)).length;
  const secondsRequired = d.ruleChange && rules ? ruleChangeGate(rules).secondsRequired
    : rules && rules.decisionMethod !== 'classic' ? agendaBarSeconds(rules)
    : (rules?.secondsRequired ?? 1);
  let stage: ProposalStage;
  let outcome: ProposalOutcome | null = null;
  const status = proposalStatus(d);
  if (status === 'draft') stage = 'draft';
  else if (status === 'archived') stage = 'archived';
  else if (poll) {
    stage = isClosed(poll.data, now) ? 'closed' : 'voting';
    if (stage === 'closed') outcome = await outcomeOf(v, poll, !!d.ruleChange).catch(() => null);
  } else stage = seconds >= secondsRequired ? 'ready' : 'needs-second';
  const stageLabel = outcome ? `${STAGE_LABEL[stage]} · ${OUTCOME_LABEL[outcome]}` : STAGE_LABEL[stage];
  return { stage, stageLabel, outcome, seconds, secondsRequired, poll, rules };
}

async function summarize(v: ReplicaView, p: SignedObject<any>, now: number): Promise<ProposalSummary> {
  return (await summarizeWith(v, p, now)).summary;
}

async function summarizeWith(v: ReplicaView, p: SignedObject<any>, now: number) {
  const d = p.data;
  const s = await stageOf(v, p, now);
  const summary: ProposalSummary = {
    id: d.id,
    communityId: d.communityId ?? null,
    title: typeof d.title === 'string' ? d.title : '(untitled)',
    summary: typeof d.description === 'string' ? d.description : '',
    status: proposalStatus(d),
    stage: s.stage,
    stageLabel: s.stageLabel,
    outcome: s.outcome,
    authorId: d.ownerId ?? d.authorId ?? null,
    updatedAt: d.updatedAt ?? d.createdAt ?? null,
    decisionPollId: s.poll?.data?.id ?? null,
  };
  return { summary, s };
}

/** Proposals of a community. Members (and the community owner) see all;
 *  everyone else only proposals an author moved past draft. */
export async function listProposals(communityId: string): Promise<ProposalSummary[]> {
  const v = view();
  const my = me();
  // The global community is virtual — no record to fetch (ADR 040).
  const comm = communityId === 'global'
    ? { data: { id: 'global', visibility: 'public' } }
    : await v.head('community', communityId);
  if (!comm) throw new ApiError('not-found');
  const canSeeAll = !!my && (comm.data.ownerId === my || comm.data.createdById === my ||
    (await memberOf(v, communityId, my)));
  const heads = await v.heads('proposal', (d) => d.communityId === communityId);
  const visible = heads.filter((p) => canSeeAll || proposalStatus(p.data) !== 'draft');
  const now = Date.now();
  const out: ProposalSummary[] = [];
  for (const p of visible) out.push(await summarize(v, p, now));
  const authors = out.map((p) => p.authorId).filter((a): a is string => !!a);
  const names = await displayNames(v as any, authors, { communityId }).catch(() => new Map<string, string>());
  for (const p of out) p.authorName = p.authorId ? names.get(p.authorId) ?? null : null;
  return out.sort(byUpdatedDesc);
}

/** Whether this account may read a proposal — api/proposals/[id] GET. */
async function canRead(v: ReplicaView, p: SignedObject<any>, my: string | null): Promise<boolean> {
  if (!my) return false;
  if ((await roleOf(v, p.data.id, my).catch(() => null)) !== null) return true;
  const collab = await v.head('collaboration', `${p.data.id}|${my}`).catch(() => undefined);
  if (collab && (collab.data.status === 'accepted' || collab.data.status === 'invited')) return true;
  return memberOf(v, p.data.communityId, my);
}

export async function getProposal(id: string): Promise<ProposalDetail> {
  const v = view();
  const p = await v.head('proposal', id);
  if (!p) throw new ApiError('not-found');
  const my = me();
  if (!(await canRead(v, p, my))) throw new ApiError(my ? 'members-only' : 'device-locked');
  const now = Date.now();
  const { summary: base, s } = await summarizeWith(v, p, now);
  const d = p.data;
  const sections: ProposalSection[] = (Array.isArray(d.sections) ? d.sections : [])
    .filter((x: any) => x && typeof x === 'object')
    .sort((a: any, b: any) => (a.order ?? 0) - (b.order ?? 0))
    .map((x: any) => ({
      title: typeof x.title === 'string' ? x.title : '',
      content: typeof x.content === 'string' ? x.content : '',
    }));
  const revisions = await v.heads('proposalVersion', (x) => x.proposalId === id).catch(() => []);
  const myRole = my ? await roleOf(v, id, my).catch(() => null) : null;
  const collabHeads = await v.heads('collaboration', (x) => x.proposalId === id).catch(() => []);
  const myEntry = my ? collabHeads.find((h) => h.data.collaboratorId === my) : undefined;
  const collaborators: CollaboratorItem[] = [];
  for (const h of collabHeads) {
    const cd = h.data;
    if (cd.status === 'revoked') continue; // history, not access (web rule)
    collaborators.push({
      userId: cd.collaboratorId,
      name: await profileName(v, cd.collaboratorId),
      role: cd.role ?? 'viewer',
      status: cd.status === 'invited' ? 'pending' : cd.status,
      invitedById: cd.authorId ?? null,
      invitedAt: cd.createdAt ?? null,
      acceptedAt: cd.status === 'accepted' ? cd.updatedAt ?? cd.createdAt ?? null : null,
    });
  }
  let submissionNotice: string | null = null;
  if (d.autoSubmitTo && s.stage === 'closed' && base.outcome === 'passed' && await memberOf(v, d.communityId, my)) {
    try { await delivery().automatic(id); }
    catch (e) { if (e instanceof DeliveryError) submissionNotice = e.message; else throw e; }
  }
  const attachmentHeads = await v.heads('proposal-attachment', (x) => x.proposalId === id)
    .catch(() => []);
  const attachments: AttachmentItem[] = attachmentHeads
    .map((h) => ({
      id: h.data.id,
      name: typeof h.data.name === 'string' ? h.data.name : '(file)',
      // The record's `type` is 'proposal-attachment'; the file's media
      // type rides as `mimeType` (web stores the mime in a field that
      // its own `type:` stamp overwrites — see local-attachment-storage).
      type: typeof h.data.mimeType === 'string' ? h.data.mimeType : 'application/octet-stream',
      size: typeof h.data.size === 'number' ? h.data.size : null,
      createdAt: h.data.createdAt ?? null,
      uploadedById: h.data.uploadedById ?? h.data.authorId ?? null,
      storageName: typeof h.data.storageName === 'string' ? h.data.storageName : undefined,
      contentHash: typeof h.data.contentHash === 'string' ? h.data.contentHash : undefined,
    }))
    .sort((a, b) => (Date.parse(b.createdAt ?? '') || 0) - (Date.parse(a.createdAt ?? '') || 0));
  const publishedAt = await firstPublishedAt(v, id);
  const discussionDays = d.ruleChange && s.rules ? ruleChangeGate(s.rules).discussionDays
    : s.rules && s.rules.decisionMethod !== 'classic'
      ? (s.rules.decisionMethod === 'majority' || s.rules.decisionMethod === 'supermajority' ? s.rules.discussionPeriodDays : 0)
      : (s.rules?.discussionPeriodDays ?? 7);
  const discussionEndsAt = publishedAt === null ? null : new Date(publishedAt + discussionDays * 86400000).toISOString();
  const mySecond = my ? await entryHead(v, 'second', id, my) : undefined;
  return {
    ...base,
    authorName: await profileName(v, base.authorId),
    sections,
    versionCount: Math.max(1, revisions.length),
    seconds: s.seconds,
    secondsRequired: s.secondsRequired,
    discussionEndsAt,
    canOpenVote: !s.poll && base.stage === 'ready' && await memberOf(v, d.communityId, my) && (!discussionEndsAt || Date.parse(discussionEndsAt) <= now) &&
      // Non-classic communities decide through their method's stage
      // polls — the devices write them, nobody opens a vote by hand.
      (!!d.ruleChange || (s.rules?.decisionMethod ?? 'classic') === 'classic'),
    secondedByMe: mySecond?.data.active === true && mySecond.timestamp >= Math.max(0, now - (s.rules?.secondsWindowDays ?? 60) * 86400000),
    frozen: !!s.poll,
    myRole,
    invitedByMe: myEntry?.data.status === 'invited',
    canEdit: myRole === 'owner' || myRole === 'admin' || myRole === 'editor',
    collaborators,
    attachments,
    createdAt: d.createdAt ?? null,
    autoSubmitTo: d.autoSubmitTo ?? null,
    tagIds: Array.isArray(d.tagIds) ? d.tagIds.filter((t: unknown) => typeof t === 'string').slice(0, MAX_TAGS_PER_PROPOSAL) : [],
    submissionNotice,
    // 5b/G: derived outcome line (stage polls, challenge, review).
    decisionOutcome: d.communityId
      ? await proposalOutcome(v, id).catch(() => null)
      : null,
    responses: await (async () => {
      if (!s.poll || s.poll.data.pollType !== 'CONSENT' || s.stage !== 'voting') return null;
      const ballots = await pollBallots(v, s.poll.data.id).catch(() => []);
      const anon = s.poll.data.anonymous === true
        ? await anonTally(v, 'poll', s.poll.data.id, now).catch(() => null)
        : null;
      const responded = anon ? anon.ballots : ballots.length;
      return {
        responded,
        eligible: s.poll.data.eligibleVoterIds?.length ?? 0,
        closes: s.poll.data.endDate ?? null,
      };
    })(),
    linksChange: isLinksChange(d.linksChange) ? d.linksChange : undefined,
    options: Array.isArray(d.options) ? d.options.filter((o: unknown) => typeof o === 'string') : undefined,
    governed: !d.ruleChange && !d.linksChange && (s.rules?.decisionMethod ?? 'classic') !== 'classic',
  };
}

/** Exposed for comments.ts (thread visibility inherits the target). */
export async function canReadProposal(id: string): Promise<boolean> {
  const v = view();
  const p = await v.head('proposal', id);
  return !!p && canRead(v, p, me());
}

/* ============================ M5b writes ============================ */

const COLLABORATOR_ROLES = ['admin', 'editor', 'viewer', 'commenter'] as const;
export type CollaboratorRole = (typeof COLLABORATOR_ROLES)[number];
export const PROPOSAL_FROZEN_MESSAGE = 'This proposal is frozen because voting has opened.';

const wrapRejected = (e: unknown): never => {
  if (e instanceof RecordRejected) {
    throw new ApiError(e.reason === 'device-locked' ? 'device-locked' : 'rejected', e.reason);
  }
  throw e;
};

/** Input shape for compose/edit — sections arrive ordered. */
export interface ProposalDraftInput {
  title: string;
  description?: string;
  sections?: { title: string; content: string }[];
  tagIds?: string[];
  autoSubmitTo?: string | null;
  /** 'draft' keeps the proposal out of member feeds; 'published' opens
   *  it for seconds/discussion. Windows POST writes 'published' at
   *  creation; records predating that carry no status and read as
   *  published via proposalStatus. */
  status?: 'draft' | 'published';
  /** 5b/J: optional review date — the feed asks "keep, change or end?"
   *  when it arrives. `reviewOf` marks this proposal as the review of
   *  an earlier decision. */
  reviewAt?: string;
  reviewOf?: string;
  /** 5d: tag to a mandate role — the role page lists it for reports. */
  mandateRoleId?: string;
  /** 5c/E: 2-5 option labels — the proposal goes straight to a ranked
   *  choice poll instead of consent rounds. */
  options?: string[];
  /** Set by proposeLinksChange. */
  linksChange?: LinksChange;
}

/** api/proposals POST field rules (title ≤200, description ≤2000,
 *  ≤50 sections of title ≤200 / content ≤100_000). */
function normalizeDraft(input: ProposalDraftInput, proposalId: string) {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title || title.length > 200) throw new ApiError('invalid', 'bad-title');
  const description = input.description ?? '';
  if (typeof description !== 'string' || description.length > (input.linksChange ? 5000 : 2000)) {
    throw new ApiError('invalid', 'bad-description');
  }
  if (input.tagIds !== undefined && (!Array.isArray(input.tagIds) || input.tagIds.length > MAX_TAGS_PER_PROPOSAL || input.tagIds.some(t => typeof t !== 'string' || !t || t.length > 60))) throw new ApiError('invalid', 'bad-tags');
  const raw = input.sections ?? [];
  if (!Array.isArray(raw) || raw.length > 50) throw new ApiError('invalid', 'bad-sections');
  const sections = raw.map((s, i) => {
    const st = typeof s?.title === 'string' ? s.title : '';
    const sc = typeof s?.content === 'string' ? s.content : '';
    if (st.length > 200 || sc.length > 100_000) throw new ApiError('invalid', 'bad-sections');
    // Mobile keeps no per-section file URLs: attachments are their own
    // proposal-attachment records (metadata only — see addAttachment).
    return { id: `section-${i}`, title: st, content: sc, order: i, attachments: [] };
  });
  const options = input.options === undefined ? undefined
    : input.options.map((o) => (typeof o === 'string' ? o.trim() : '')).filter(Boolean);
  if (options !== undefined && (options.length < 2 || options.length > 5 || options.some((o) => o.length > 200))) {
    throw new ApiError('invalid', 'Options must be 2-5 non-empty labels of at most 200 characters');
  }
  return { proposalId, title, description, sections, options };
}

/** Mirror of appendProposalRevision (hybrid-storage-proposal.ts):
 *  a proposal with no stored revisions gets its pre-edit state
 *  backfilled as version 1, then the post-edit state is appended as
 *  the next version. Every write is the signer's own record — the
 *  engine checks roleOf(proposalId, authorId). */
async function appendRevision(
  proposalId: string,
  before: Record<string, any> | null,
  after: Record<string, any>,
): Promise<void> {
  const v = view();
  const existing = await v.heads('proposalVersion', (x) => x.proposalId === proposalId);
  const maxVersion = existing.reduce((m, x) => Math.max(m, x.data.version ?? 0), 0);
  if (existing.length === 0 && before) {
    await writeRecord({
      type: 'proposalVersion', id: uuid(), proposalId, version: 1,
      title: before.title, description: before.description ?? '',
      content: before.content ?? {}, sections: before.sections ?? [],
      tagIds: before.tagIds ?? [],
      createdAt: before.updatedAt ?? before.createdAt ?? new Date().toISOString(),
    }).catch(wrapRejected);
  }
  await writeRecord({
    type: 'proposalVersion', id: uuid(), proposalId,
    version: maxVersion + (existing.length === 0 && before ? 2 : 1),
    title: after.title, description: after.description ?? '',
    content: after.content ?? {}, sections: after.sections ?? [],
    tagIds: after.tagIds ?? [],
    createdAt: new Date().toISOString(),
  }).catch(wrapRejected);
}

/** POST /api/proposals — community proposals belong to members; the
 *  record carries NO embedded collaborators/seconds (engine
 *  'banned-fields') — the author is implicit in the signature. A
 *  version-1 revision is written at creation like the web POST. */
export async function createProposal(
  communityId: string, input: ProposalDraftInput,
): Promise<ProposalDetail> {
  const my = me();
  if (!my) throw new ApiError('device-locked');
  const v = view();
  // The global community is virtual — no record to fetch (ADR 040).
  const comm = communityId === 'global'
    ? { data: { id: 'global', visibility: 'public' } }
    : await v.head('community', communityId);
  if (!comm) throw new ApiError('not-found');
  if (!(await memberOf(v, communityId, my))) throw new ApiError('members-only');
  if (input.autoSubmitTo) {
    const destination = await v.head('institution', input.autoSubmitTo);
    if (!destination?.data.active || destination.data.communityId !== communityId) throw new ApiError('invalid', 'Choose an active institution in this community.');
  }
  const draft = normalizeDraft(input, uuid());
  if (input.status !== undefined && !['draft', 'published'].includes(input.status)) {
    throw new ApiError('invalid', 'bad-status');
  }
  if (input.reviewAt !== undefined &&
      (!Number.isFinite(Date.parse(input.reviewAt)) || Date.parse(input.reviewAt) <= Date.now())) {
    throw new ApiError('invalid', 'bad-review-date');
  }
  if (input.reviewOf !== undefined) {
    const target = await v.head('proposal', input.reviewOf);
    if (!target || target.data.communityId !== communityId) {
      throw new ApiError('invalid', 'bad-review-target');
    }
  }
  const status = input.status ?? 'draft';
  try {
    await writeRecord({
      type: 'proposal', id: draft.proposalId,
      title: draft.title, description: draft.description,
      communityId, content: {},
      sections: draft.sections, tagIds: input.tagIds ?? [],
      status, autoSubmitTo: input.autoSubmitTo ?? null,
      ...(input.reviewAt ? { reviewAt: input.reviewAt } : {}),
      ...(input.reviewOf ? { reviewOf: input.reviewOf } : {}),
      ...(input.mandateRoleId ? { mandateRoleId: input.mandateRoleId } : {}),
      ...(draft.options ? { options: draft.options } : {}),
      ...(input.linksChange ? { linksChange: input.linksChange } : {}),
      ...(status === 'published' ? { publishedAt: new Date().toISOString() } : {}),
    });
  } catch (e) { wrapRejected(e); }
  // Revision history starts at creation: version 1 is the saved draft.
  await appendRevision(draft.proposalId, null, {
    title: draft.title, description: draft.description, content: {},
    sections: draft.sections, tagIds: input.tagIds ?? [],
  });
  return getProposal(draft.proposalId);
}

/** Propose adding, renaming or removing exterior comms links. Nothing
 *  changes until the group's decision passes (web: POST .../links). */
export async function proposeLinksChange(communityId: string, change: LinksChange): Promise<ProposalDetail> {
  const v = view();
  if (!isLinksChange(change)) throw new ApiError('invalid', 'Links must be https addresses.');
  const comm = await v.head('community', communityId);
  if (!comm) throw new ApiError('not-found');
  const { links } = await communityLinks(v, communityId);
  if (!diffLinks(links, applyLinksChange(links, change))) {
    throw new ApiError('invalid', 'That would not change the links.');
  }
  const description = describeLinksChange(change).join('\n');
  return createProposal(communityId, {
    title: `Change the links for ${comm.data.name}`,
    description,
    status: 'published',
    linksChange: change,
  });
}

/** PUT /api/proposals/[id] — LWW write with previousCid, author/
 *  admin/editor only, frozen once any poll links, revision appended. */
export async function editProposal(
  id: string, patch: Omit<ProposalDraftInput, 'status'> & { status?: 'draft' | 'in_review' | 'published' | 'archived' },
): Promise<ProposalDetail> {
  const my = me();
  if (!my) throw new ApiError('device-locked');
  const v = view();
  const head = await v.head('proposal', id);
  if (!head) throw new ApiError('not-found');
  const role = await roleOf(v, id, my);
  if (role !== 'owner' && role !== 'admin' && role !== 'editor') {
    // Web 403 'Forbidden'; the brief's surface code is not-author.
    throw new ApiError('rejected', 'not-author');
  }
  const polls = await v.heads('poll', (x) => x.proposalId === id).catch(() => []);
  const archiveOnly = patch.status === 'archived' && patch.title === head.data.title && patch.description === undefined && patch.sections === undefined && patch.tagIds === undefined && patch.autoSubmitTo === undefined &&
    polls.every(p => isClosed(p.data, Date.now()));
  // 5c/A: governed (non-classic, non-ruleChange) proposals follow the
  // engine's revision rules — writeRecord rejects what is truly frozen.
  const rules = head.data.communityId && head.data.communityId !== 'global' && !head.data.ruleChange
    ? await effectiveRules(v, head.data.communityId).catch(() => null) : null;
  const governed = !!head.data.linksChange || (!!rules && rules.decisionMethod !== 'classic');
  if (polls.length > 0 && !archiveOnly && !governed) throw new ApiError('rejected', 'frozen');
  const merged: Record<string, any> = { ...head.data };
  if (patch.title !== undefined || patch.description !== undefined || patch.sections !== undefined) {
    const d = normalizeDraft({ title: patch.title ?? merged.title, description: patch.description ?? merged.description ?? '', sections: patch.sections ?? merged.sections ?? [], linksChange: merged.linksChange }, id);
    merged.title = d.title;
    merged.description = d.description;
    merged.sections = d.sections;
  }
  if (patch.tagIds !== undefined) {
    normalizeDraft({ title: merged.title, tagIds: patch.tagIds }, id);
    merged.tagIds = [...new Set(patch.tagIds)];
  }
  if (patch.autoSubmitTo !== undefined) {
    if (patch.autoSubmitTo && patch.autoSubmitTo !== head.data.autoSubmitTo) {
      const destination = await v.head('institution', patch.autoSubmitTo);
      if (!destination?.data.active || destination.data.communityId !== merged.communityId) throw new ApiError('invalid', 'Choose an active institution in this community.');
    }
    merged.autoSubmitTo = patch.autoSubmitTo;
  }
  // 5c/A: a text change on a governed proposal must carry revision+1 —
  // it supersedes the open consent round.
  if (governed && polls.length > 0) {
    const textChanged = (patch.title !== undefined && patch.title.trim() !== head.data.title)
      || (patch.description !== undefined && patch.description !== head.data.description);
    if (textChanged) merged.revision = (typeof head.data.revision === 'number' ? head.data.revision : 0) + 1;
  }
  if (patch.status !== undefined) {
    if (!['draft', 'in_review', 'published', 'archived'].includes(patch.status)) {
      throw new ApiError('invalid', 'bad-status');
    }
    if (patch.status === 'published' && role !== 'owner' && role !== 'admin') {
      // Web: 'Only admins or the author can publish proposals' (403).
      throw new ApiError('rejected', 'not-author');
    }
    merged.status = patch.status;
    if (patch.status === 'published' && !merged.publishedAt) {
      merged.publishedAt = new Date().toISOString();
    }
  }
  const { authorId, chainSeq, updatedAt, ...rest } = merged;
  const before = { ...head.data };
  let updated: any;
  try {
    const signed = await writeRecord(
      { ...rest, id, type: 'proposal' }, { previousCid: head.cid });
    updated = signed.data;
  } catch (e) { wrapRejected(e); }
  await appendRevision(id, before, updated);
  return getProposal(id);
}

/** GET /api/proposals/[id]/versions — revisions newest first. */
export async function proposalHistory(id: string): Promise<ProposalRevision[]> {
  const v = view();
  const p = await v.head('proposal', id);
  if (!p) throw new ApiError('not-found');
  if (!(await canRead(v, p, me()))) throw new ApiError('members-only');
  const heads = await v.heads('proposalVersion', (x) => x.proposalId === id);
  const out: ProposalRevision[] = [];
  for (const h of heads) {
    const d = h.data;
    out.push({
      id: d.id,
      version: d.version ?? 0,
      title: typeof d.title === 'string' ? d.title : '',
      description: typeof d.description === 'string' ? d.description : '',
      sections: (Array.isArray(d.sections) ? d.sections : [])
        .map((s: any) => ({ title: s?.title ?? '', content: s?.content ?? '' })),
      tagIds: Array.isArray(d.tagIds) ? d.tagIds : [],
      authorId: d.authorId ?? null,
      authorName: await profileName(v, d.authorId),
      createdAt: d.createdAt ?? null,
    });
  }
  return out.sort((a, b) => b.version - a.version);
}

export async function restoreProposalRevision(id: string, revisionId: string): Promise<ProposalDetail> {
  const revision = (await proposalHistory(id)).find(r => r.id === revisionId);
  if (!revision) throw new ApiError('not-found');
  return editProposal(id, { title: revision.title, description: revision.description, sections: revision.sections, tagIds: revision.tagIds });
}

/** POST /api/proposals/[id]/second — toggles this account's second
 *  entry (`${proposalId}|${me}`). Author, non-members and frozen
 *  proposals are refused exactly like the route. */
export async function secondProposal(id: string): Promise<{
  seconds: number; seconded: boolean; secondsRequired: number; readyForVote: boolean;
}> {
  const my = me();
  if (!my) throw new ApiError('device-locked');
  const v = view();
  const p = await v.head('proposal', id);
  if (!p) throw new ApiError('not-found');
  const d = p.data;
  // ownerId is the author (head authorId rotates to the latest editor).
  if (d.ownerId === my) throw new ApiError('rejected', 'owner-second');
  const role = await roleOf(v, id, my);
  if (d.communityId) {
    if (!(await memberOf(v, d.communityId, my))) throw new ApiError('members-only');
  } else if (!role) {
    throw new ApiError('members-only');
  }
  const polls = await v.heads('poll', (x) => x.proposalId === id).catch(() => []);
  if (polls.length > 0) throw new ApiError('rejected', 'frozen');
  const rules = d.communityId ? await effectiveRules(v, d.communityId).catch(() => null) : null;
  const windowStart = Math.max(0, Date.now() - (rules?.secondsWindowDays ?? 60) * 86400000);
  const entry = await entryHead(v, 'second', id, my).catch(() => undefined);
  const nextActive = entry?.data.active !== true || entry.timestamp < windowStart;
  try {
    await writeRecord({
      type: 'second', id: `${id}|${my}`, proposalId: id, active: nextActive,
    }, { previousCid: entry?.cid });
  } catch (e) { wrapRejected(e); }
  const act = await activeSeconds(v, id);
  const seconds = [...act.values()].filter(t => t >= windowStart).length;
  const secondsRequired = rules?.secondsRequired ?? 1;
  return {
    seconds,
    seconded: nextActive,
    secondsRequired,
    readyForVote: seconds >= secondsRequired,
  };
}

/** POST collaborators — invite an account by DID. Author/admin only;
 *  the engine enforces the 'invited'-by-admin creation rule. */
export async function inviteCollaborator(
  proposalId: string, accountId: string, role: CollaboratorRole = 'viewer',
): Promise<CollaboratorItem[]> {
  const my = me();
  if (!my) throw new ApiError('device-locked');
  if (!(COLLABORATOR_ROLES as readonly string[]).includes(role)) {
    throw new ApiError('invalid', 'bad-role');
  }
  const v = view();
  const p = await v.head('proposal', proposalId);
  if (!p) throw new ApiError('not-found');
  const callerRole = await roleOf(v, proposalId, my);
  if (callerRole !== 'owner' && callerRole !== 'admin') {
    throw new ApiError('rejected', 'not-author');
  }
  const polls = await v.heads('poll', (x) => x.proposalId === proposalId).catch(() => []);
  if (polls.length > 0) throw new ApiError('rejected', 'frozen');
  const target = accountId.trim();
  if (!target) throw new ApiError('invalid', 'bad-invitee');
  if (target === p.data.ownerId) {
    // Web: 'The author is already the proposal owner' — the engine's code.
    // (ownerId, not authorId: authorId rotates to the latest editor.)
    throw new ApiError('rejected', 'owner-cannot-collaborate');
  }
  if (target === my) throw new ApiError('invalid', 'self-invite');
  const prev = await entryHead(v, 'collaboration', proposalId, target).catch(() => undefined);
  if (prev && (prev.data.status === 'invited' || prev.data.status === 'accepted')) {
    throw new ApiError('invalid', 'already-invited');
  }
  try {
    await writeRecord({
      type: 'collaboration', id: `${proposalId}|${target}`, proposalId,
      collaboratorId: target, role, status: 'invited',
    }, { previousCid: prev?.cid });
  } catch (e) { wrapRejected(e); }
  return (await getProposal(proposalId)).collaborators;
}

/** PATCH collaborators/[id] — the invitee answers their own pending
 *  invitation ('accepted' | 'declined'); nobody else may. */
export async function answerCollaboratorInvite(
  proposalId: string, accept: boolean,
): Promise<ProposalDetail> {
  const my = me();
  if (!my) throw new ApiError('device-locked');
  const v = view();
  const p = await v.head('proposal', proposalId);
  if (!p) throw new ApiError('not-found');
  const prev = await entryHead(v, 'collaboration', proposalId, my).catch(() => undefined);
  if (!prev || prev.data.status !== 'invited') throw new ApiError('invalid', 'no-invite');
  try {
    await writeRecord({
      type: 'collaboration', id: `${proposalId}|${my}`, proposalId,
      collaboratorId: my, role: prev.data.role ?? 'viewer',
      status: accept ? 'accepted' : 'declined',
    }, { previousCid: prev.cid });
  } catch (e) { wrapRejected(e); }
  return getProposal(proposalId);
}

/** DELETE collaborators/[id] — author/admin writes 'revoked'. */
export async function revokeCollaborator(
  proposalId: string, accountId: string,
): Promise<ProposalDetail> {
  const my = me();
  if (!my) throw new ApiError('device-locked');
  const v = view();
  const p = await v.head('proposal', proposalId);
  if (!p) throw new ApiError('not-found');
  if (accountId === p.data.ownerId) {
    // ownerId only — authorId on the head is the latest editor.
    throw new ApiError('invalid', 'author-immovable');
  }
  const prev = await entryHead(v, 'collaboration', proposalId, accountId).catch(() => undefined);
  if (!prev || prev.data.status === 'revoked') throw new ApiError('not-found');
  const callerRole = await roleOf(v, proposalId, my);
  if (callerRole !== 'owner' && callerRole !== 'admin') {
    throw new ApiError('rejected', 'not-author');
  }
  const polls = await v.heads('poll', (x) => x.proposalId === proposalId).catch(() => []);
  if (polls.length > 0) throw new ApiError('rejected', 'frozen');
  try {
    await writeRecord({
      type: 'collaboration', id: `${proposalId}|${accountId}`, proposalId,
      collaboratorId: accountId, role: prev.data.role ?? 'viewer', status: 'revoked',
    }, { previousCid: prev.cid });
  } catch (e) { wrapRejected(e); }
  return getProposal(proposalId);
}

const MAX_ATTACHMENTS = 10;

/** POST attachments — a proposal-attachment record (id = fresh uuid).
 *  Mobile stores METADATA ONLY: name/type/size, no file bytes — the
 *  web's storageName/download URL has no mobile counterpart. Write
 *  access mirrors checkAttachmentAccess: author/admin/editor. */
export async function addAttachment(
  proposalId: string, file: { name: string; type?: string; size?: number; storageName?: string; contentHash?: string },
): Promise<AttachmentItem[]> {
  const my = me();
  if (!my) throw new ApiError('device-locked');
  const v = view();
  const p = await v.head('proposal', proposalId);
  if (!p) throw new ApiError('not-found');
  const role = await roleOf(v, proposalId, my);
  if (role !== 'owner' && role !== 'admin' && role !== 'editor') {
    throw new ApiError('rejected', 'not-author');
  }
  const polls = await v.heads('poll', (x) => x.proposalId === proposalId).catch(() => []);
  if (polls.length > 0) throw new ApiError('rejected', 'frozen');
  const name = (file.name ?? '').trim().slice(0, 200);
  if (!name) throw new ApiError('invalid', 'bad-name');
  if (file.storageName !== undefined && !/^[a-f0-9-]{36}\.[a-z0-9]{2,5}$/.test(file.storageName)) throw new ApiError('invalid', 'bad-storage-name');
  if (file.contentHash !== undefined && !/^[a-f0-9]{64}$/.test(file.contentHash)) throw new ApiError('invalid', 'bad-content-hash');
  const existing = await v.heads('proposal-attachment', (x) => x.proposalId === proposalId);
  if (existing.length >= MAX_ATTACHMENTS) throw new ApiError('rejected', 'attachment-limit');
  try {
    await writeRecord({
      type: 'proposal-attachment', id: uuid(), proposalId,
      name, mimeType: file.type ?? 'application/octet-stream',
      ...(typeof file.size === 'number' ? { size: file.size } : {}),
      ...(file.storageName ? { storageName: file.storageName } : {}),
      ...(file.contentHash ? { contentHash: file.contentHash } : {}),
      uploadedById: my,
      uploadedByName: (await profileName(v, my)) ?? null,
    });
  } catch (e) { wrapRejected(e); }
  return (await getProposal(proposalId)).attachments;
}

/** 5b/G: the community decision register (newest close first). */
export async function getRegister(communityId: string): Promise<RegisterEntry[]> {
  return communityRegister(view(), communityId);
}

export type { RegisterEntry } from '../../vendor/core/governance/outcome';

/* ----------------------- 5b/I: challenges ----------------------- */

export interface ChallengeState {
  challenge: { id: string; reason: string; authorId: string } | null;
  supportCount: number;
  supportedBy: string[];
  needed: number;
  met: boolean;
  outcomeState: string | null;
  closedAt: number | null;
  windowDays: number;
  iSupport: boolean;
}

/** The challenge state for a decided proposal (the web's
 *  GET /api/proposals/[id]/challenge body). */
export async function getChallenge(proposalId: string): Promise<ChallengeState | null> {
  const v = view();
  const my = me();
  const proposal = await v.head('proposal', proposalId);
  if (!proposal) return null;
  const ch = await v.head('challenge', `${proposalId}|challenge`);
  const supports = ch
    ? await v.heads('challenge-support', (x) => x.challengeId === ch.data.id)
    : [];
  const rules = await effectiveRules(v, proposal.data.communityId, Date.now());
  const members = await membersOf(v, proposal.data.communityId, Date.now());
  const needed = Math.ceil(members.size * Math.max(0, rules.challengeSupporters) / 100);
  const outcome = await proposalOutcome(v, proposalId, Date.now());
  const supportedBy = [ch?.data.authorId, ...supports.map((s) => s.data.authorId)].filter(Boolean) as string[];
  return {
    challenge: ch ? { id: ch.data.id, reason: ch.data.reason, authorId: ch.data.authorId } : null,
    supportCount: supports.length + (ch ? 1 : 0),
    supportedBy,
    needed,
    met: !!ch && supports.length + 1 >= Math.max(1, needed),
    outcomeState: outcome?.state ?? null,
    closedAt: outcome?.closedAt ?? null,
    windowDays: rules.challengeWindowDays,
    iSupport: !!my && supportedBy.includes(my),
  };
}

/** A member challenges the outcome within the window. */
export async function submitChallenge(proposalId: string, reason: string): Promise<void> {
  if (!me()) throw new ApiError('device-locked');
  if (typeof reason !== 'string' || !reason.trim()) {
    throw new ApiError('invalid', 'Write the reason first.');
  }
  if (await view().head('challenge', `${proposalId}|challenge`)) {
    throw new ApiError('invalid', 'This outcome is already challenged.');
  }
  try {
    await writeRecord({ type: 'challenge', id: `${proposalId}|challenge`, proposalId, reason: reason.trim() });
  } catch (e) { wrapRejected(e); }
}

/** Add your name to an open challenge. */
export async function supportChallenge(challengeId: string): Promise<void> {
  const my = me();
  if (!my) throw new ApiError('device-locked');
  const ch = await view().head('challenge', challengeId);
  if (!ch) throw new ApiError('not-found');
  const id = `${challengeId}|${my}`;
  if (await view().head('challenge-support', id)) {
    throw new ApiError('invalid', 'You already support this challenge.');
  }
  try {
    await writeRecord({ type: 'challenge-support', id, challengeId });
  } catch (e) { wrapRejected(e); }
}

/* ---------------------- 5b/J: follow-through ---------------------- */

export interface FollowThrough {
  responsibleId: string;
  responsibleName: string | null;
  status: 'proposed' | 'not-started' | 'under-way' | 'done';
  mine: boolean;
}

export async function getFollowThrough(proposalId: string): Promise<FollowThrough | null> {
  const v = view();
  const ft = await v.head('follow-through', `${proposalId}|follow`);
  if (!ft) return null;
  const my = me();
  return {
    responsibleId: ft.data.responsibleId,
    responsibleName: await profileName(v, ft.data.responsibleId),
    status: ft.data.status,
    mine: !!my && ft.data.responsibleId === my,
  };
}

/** The proposal author names the responsible member. */
export async function nameFollowThrough(proposalId: string, responsibleId: string): Promise<void> {
  if (!me()) throw new ApiError('device-locked');
  if (await view().head('follow-through', `${proposalId}|follow`)) {
    throw new ApiError('invalid', 'Follow-through already exists.');
  }
  try {
    await writeRecord({
      type: 'follow-through', id: `${proposalId}|follow`, proposalId,
      responsibleId, status: 'proposed',
    });
  } catch (e) { wrapRejected(e); }
}

/** The responsible member updates the status. */
export async function updateFollowThrough(proposalId: string, status: 'not-started' | 'under-way' | 'done'): Promise<void> {
  if (!me()) throw new ApiError('device-locked');
  const prev = await view().head('follow-through', `${proposalId}|follow`);
  if (!prev) throw new ApiError('not-found');
  try {
    await writeRecord({
      type: 'follow-through', id: `${proposalId}|follow`, proposalId,
      responsibleId: prev.data.responsibleId, status,
    }, { previousCid: prev.cid });
  } catch (e) { wrapRejected(e); }
}

/* ============================ 5c: revisions, suggestions, alternatives ============================ */

export interface SuggestionItem {
  id: string;
  title: string | null;
  body: string;
  note: string | null;
  authorId: string;
  createdAt: number;
  response: { accepted: boolean; reason: string | null; createdAt: number } | null;
  declined: boolean;
  alternative: { id: string; counted: boolean } | null;
}

export interface SuggestionBoard {
  suggestions: SuggestionItem[];
  cutoff: number | null;
  textChangeable: boolean | 'unknown';
  supersededRounds: number;
  governed: boolean;
  /** Every deciding round in order (consent n, objection vote, vote,
   *  choice, challenge) — the "results show every round" list. */
  rounds: { id: string; stage: string; round?: number; superseded: boolean; endDate: string | null }[];
}

/** The suggestion board for a proposal — mirror of
 *  GET /api/proposals/[id]/suggest. Empty when the proposal is not in a
 *  governed (non-classic, non-ruleChange) community. */
export async function listSuggestions(proposalId: string): Promise<SuggestionBoard> {
  const v = view();
  const head = await v.head('proposal', proposalId);
  if (!head) throw new ApiError('not-found');
  const d = head.data;
  const rules = d.communityId && d.communityId !== 'global' && !d.ruleChange && !d.linksChange
    ? await effectiveRules(v, d.communityId).catch(() => null) : null;
  if (!rules || rules.decisionMethod === 'classic') {
    return { suggestions: [], cutoff: null, textChangeable: false, supersededRounds: 0, governed: false, rounds: [] };
  }
  const now = Date.now();
  const cutoff = await suggestionCutoffMs(v, proposalId, rules).catch(() => undefined);
  const counted = cutoff !== undefined
    ? new Set((await countedAlternatives(v, proposalId, cutoff)).map((a) => a.data.id))
    : new Set<string>();
  const alts = await v.heads('alternative', (x) => x.proposalId === proposalId);
  const suggestions: SuggestionItem[] = [];
  for (const s of await v.heads('suggestion', (x) => x.proposalId === proposalId)) {
    const resp = await v.head('suggestion-response', `${s.data.id}|response`);
    // Only a response stamped inside the 48 h window counts.
    const timely = resp &&
      (resp.timestamp ?? 0) <= (s.timestamp ?? 0) + SUGGESTION_DECLINE_MS;
    const declined = timely ? !resp.data.accepted : now - (s.timestamp ?? 0) > SUGGESTION_DECLINE_MS;
    const alt = alts.find((a) => a.data.suggestionId === s.data.id);
    suggestions.push({
      id: s.data.id,
      title: s.data.title ?? null,
      body: s.data.body,
      note: s.data.note ?? null,
      authorId: s.data.authorId,
      createdAt: s.timestamp ?? 0,
      response: timely ? { accepted: resp.data.accepted, reason: resp.data.reason ?? null, createdAt: resp.timestamp } : null,
      declined,
      alternative: alt ? { id: alt.data.id, counted: counted.has(alt.data.id) } : null,
    });
  }
  const polls = await stagePolls(v, proposalId);
  const supersededIds = new Set(
    (await consentRounds(v, proposalId))
      .filter((r) => r.superseded)
      .map((r) => r.poll.data.id));
  return {
    suggestions: suggestions.sort((a, b) => b.createdAt - a.createdAt),
    cutoff: cutoff ?? null,
    textChangeable: await textChangeable(v, proposalId, now, rules),
    supersededRounds: supersededIds.size,
    governed: true,
    rounds: polls.map((p) => {
      const info = stageOfPollId(proposalId, p.data.id);
      return {
        id: p.data.id,
        stage: info?.stage ?? 'vote',
        round: info?.round,
        superseded: supersededIds.has(p.data.id),
        endDate: p.data.endDate ?? null,
      };
    }),
  };
}

/** POST /api/proposals/[id]/suggest — a member proposes replacement
 *  text while the text can still change. */
export async function suggestChange(
  proposalId: string, input: { title?: string; body: string; note?: string },
): Promise<void> {
  const my = me();
  if (!my) throw new ApiError('device-locked');
  if (typeof input.body !== 'string' || !input.body.trim()) {
    throw new ApiError('invalid', 'Replacement text is required');
  }
  try {
    await writeRecord({
      type: 'suggestion', id: uuid(), proposalId,
      ...(input.title?.trim() ? { title: input.title.trim().slice(0, 200) } : {}),
      body: input.body.slice(0, 10_000),
      ...(input.note?.trim() ? { note: input.note.trim().slice(0, 1000) } : {}),
    });
  } catch (e) { wrapRejected(e); }
}

/** POST suggest/[sugId]/respond — the author's accept or decline.
 *  Accepting first writes the proposal revision carrying the
 *  suggestion's text and fromSuggestionId (the engine requires the
 *  version to exist and match verbatim). */
export async function respondToSuggestion(
  proposalId: string, suggestionId: string, accepted: boolean, reason?: string,
): Promise<void> {
  const my = me();
  if (!my) throw new ApiError('device-locked');
  const v = view();
  const head = await v.head('proposal', proposalId);
  if (!head) throw new ApiError('not-found');
  if (head.data.authorId !== my) throw new ApiError('rejected', 'not-author');
  const sug = await v.head('suggestion', suggestionId);
  if (!sug || sug.data.proposalId !== proposalId) throw new ApiError('not-found');
  if (await v.head('suggestion-response', `${suggestionId}|response`)) {
    throw new ApiError('rejected', 'already-answered');
  }
  if (accepted) {
    const before = { ...head.data };
    const merged = {
      ...head.data,
      ...(sug.data.title ? { title: sug.data.title } : {}),
      description: sug.data.body,
      revision: (typeof head.data.revision === 'number' ? head.data.revision : 0) + 1,
      fromSuggestionId: suggestionId,
    };
    const { authorId, chainSeq, updatedAt, ...rest } = merged;
    let updated: any;
    try {
      updated = (await writeRecord({ ...rest, id: proposalId, type: 'proposal' },
        { previousCid: head.cid })).data;
    } catch (e) { wrapRejected(e); }
    await appendRevision(proposalId, before, updated);
  }
  try {
    await writeRecord({
      type: 'suggestion-response', id: `${suggestionId}|response`,
      suggestionId, accepted,
      ...(reason?.trim() ? { reason: reason.trim().slice(0, 1000) } : {}),
    });
  } catch (e) { wrapRejected(e); }
}

/** POST suggest/[sugId]/alternative — put a declined suggestion on the
 *  ranked-choice ballot (declined-only, cutoff and one-per-suggestion
 *  are engine-enforced). */
export async function putForwardAlternative(proposalId: string, suggestionId: string): Promise<void> {
  if (!me()) throw new ApiError('device-locked');
  try {
    await writeRecord({
      type: 'alternative', id: `${suggestionId}|alternative`,
      proposalId, suggestionId,
    });
  } catch (e) { wrapRejected(e); }
}
