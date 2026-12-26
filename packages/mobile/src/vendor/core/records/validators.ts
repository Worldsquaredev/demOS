/**
 * Per-type record validators — the M2 authorization rules, evaluated
 * purely over a ReplicaView. Shared helpers at top; the dispatch map at
 * the bottom is consumed by engine.ts.
 */
import type { SignedObject } from '../../hybrid/storage/types';
import { CID } from 'multiformats/cid';
import { bls12_381 } from '@noble/curves/bls12-381';
import { sha256 } from '@noble/hashes/sha256';
import { hexToBytes, bytesToHex } from '@noble/hashes/utils';
import { mergeData } from '../crdt-merge';
import type { ReplicaView, Verdict } from './types';
import { secp256k1 } from '@noble/curves/secp256k1';
import { verifyPop, verifyAggregateToken, tokenMessage, votePanel, ringVerify, isCanonicalPointHex } from '../voting';
import { gpollInCatalogue, validChoice, gpollAnswerSeq, gpollAnswerSuperseded, GPOLL_RING_MAX, isPreResetAnswer } from '../gpolls';
import { REMOVED_ACCOUNTS, isRetiredGeoId } from './removed';
import {
  entryHead, isMember, membersOf, roleOf, activeSeconds, firstPublishedAt,
  decisionPoll, effectiveRules, proposalRules, historicalView, RULE_ADOPTION_GRACE_MS, placeOf,
} from './views';
import { describeLinksChange, isLinksChange } from './links';
import { resolveCommunityRules, ruleChangeGate, placeClaim, PLACE_ADJUSTABLE } from './rules';
import { checkRulebook, checkRulebookForIngest, MIN_NOTICE_MS } from './guardrails';
import {
  stageOfPollId, stageOptions, stageWindowMs, effectiveEnd, stageTally,
  agendaBarSeconds, stagePolls, consentRounds, stagePollId,
  countedAlternatives, choiceFixedLabels, choicePollOptions,
  suggestionDeclined, SUGGESTION_DECLINE_MS, textChangeable, suggestionCutoffMs,
} from '../governance/flow';
import { proposalOutcome } from '../governance/outcome';
import { automaticSubmissionPlan, completedSubmissionSource, submissionOutcome, DeliveryError } from '../community-delivery';
import { accountReviewId, accountReviewWindows, accountReviewPanel, accountReviewOutcome, accountAppealEndsAt, accountRemovalAllowed } from '../voting/review';
import {
  checkpointHash, communityIdOf, headsHash, logEntries, revokedAfterLogPosition,
} from './logchain';
import { pubKeyToAddress } from './sealed';
import { generatedName, isGeneratedFormat } from '../identity/names';

const ok: Verdict = { ok: true };
const no = (reason: string, retry = false): Verdict => ({ ok: false, reason, retry });
const DAY = 24 * 60 * 60 * 1000;

const str = (v: unknown, min: number, max: number): v is string =>
  typeof v === 'string' && v.length >= min && v.length <= max;
const isoDate = (v: unknown): v is string =>
  typeof v === 'string' && !Number.isNaN(Date.parse(v));

type D = Record<string, any>;
/** `local` marks a record this device is writing (vs one being
 *  ingested) — rulebook guardrails apply in full only then; at ingest
 *  0.1.5-era payloads limited to the legacy rule keys are stored even
 *  when they fail (D13). */
type V = (obj: SignedObject<D>, view: ReplicaView, ctx: { local: boolean }) => Promise<Verdict>;

const VERSIONED = new Set([
  'profile', 'community', 'membership', 'invite', 'proposal', 'collaboration',
  'second', 'poll', 'ballot', 'election', 'election-ballot', 'comment', 'like',
  'document', 'event', 'institution', 'submission', 'submission-vote', 'submission-second',
  'anon-ballot', 'tally-share', 'log-checkpoint',
  'poll-key',
  // 5h: a member's real name shared inside one private community.
  'real-name',
  // 5b/J: the responsible member updates the follow-through status.
  'follow-through',
  // ADR 076: a newer binding replaces the duty key.
  'duty-key',
  // 5d: versioned role records (volunteer flag, statements, pins, reports).
  'role-volunteer', 'candidate-statement', 'pin', 'role-report',
]);

/**
 * Record types signed by a one-time BALLOT KEY, not an account device —
 * the engine skips sigchain authorship entirely for these and the
 * per-type validator checks data.ballotKey === obj.publicKey plus the
 * absence of any account fields. Never fall back to account authorship.
 */
export const ANON_TYPES = new Set(['anon-ballot', 'anon-reveal', 'gpoll-answer']);

/**
 * Creation/version rules shared by all versioned records. Returns the
 * previous version (undefined on creation) or a Verdict.
 */
/** The cid that identifies a record across replicas. A decrypted envelope
 *  projection carries its envelope's cid as `cid` and the sealed record's
 *  own cid as `innerCid`; raced-root comparisons must compare like with
 *  like (inner against inner), or each of two raced projections "wins"
 *  against the other's envelope cid and they evict each other forever
 *  (lab phone, 2026-12-19: ~24,000 re-validations a minute). */
export const rootCid = (o: SignedObject<any>): string =>
  (o as { innerCid?: string }).innerCid ?? o.cid;
/** A version that is the record itself (its own projection, or vice versa). */
const sameRecord = (v: SignedObject<any>, obj: SignedObject<any>): boolean =>
  v.cid === obj.cid || rootCid(v) === rootCid(obj);

async function checkVersion(
  obj: SignedObject<D>, view: ReplicaView,
): Promise<SignedObject<D> | undefined | Verdict> {
  const { type, id } = obj.data;
  const versions = (await view.versions(type, id)).filter((v) => !sameRecord(v, obj));
  const mergeOf: string[] | undefined = obj.data.mergeOf;

  if (mergeOf) {
    if (mergeOf.length !== 2) return no('bad-merge');
    const [a, b] = await Promise.all(mergeOf.map((c) => view.getByCid(c)));
    if (!a || !b) return no('missing-parent', true);
    if (a.data.id !== id || b.data.id !== id || a.data.type !== type || b.data.type !== type) {
      return no('bad-merge-parents');
    }
    const expect = mergeData(a, b) as D;
    const strip = (d: D) => {
      const { authorId: _a, chainSeq: _s, updatedAt: _u, mergeOf: _m, ...rest } = d as D;
      return rest;
    };
    if (JSON.stringify(strip(obj.data)) !== JSON.stringify(strip(expect))) return no('merge-mismatch');
    return b;
  }

  if (obj.previousCid) {
    const prev = versions.find((v) => v.cid === obj.previousCid);
    if (!prev) return no('missing-parent', true);
    return prev;
  }
  if (versions.length > 0) {
    // Raced root writes of one deterministic id (duty-written stage
    // polls, log checkpoints, second devices of one account):
    // first-arrival keeps different records on different replicas, and
    // every derivation on top (panel seeds, membership heads, witness
    // sets) diverges with it. Canonically the lowest ROOT cid wins on
    // every replica — a competing root that undercuts every held root
    // is accepted and the losers are evicted on ingest or projection
    // (genesisReplacements). The rule is chain-aware: a held chain
    // (root + previousCid/mergeOf children) does not lock the id — the
    // winner replaces the root and the loser's whole chain with it.
    // Orphaned children have no root left to attach to and are refused
    // 'missing-parent' when they re-arrive.
    const heldRoots = versions.filter((v) => !v.previousCid &&
      !(v.data as { mergeOf?: unknown[] } | undefined)?.mergeOf?.length);
    // …but only for ids that CAN be raced by honest writers: a
    // deterministic community id (stage polls — every duty run derives
    // the same id) or a same-author re-write (the author's other
    // device). An arbitrary same-id write by a different author is a
    // squat attempt — refusing it is deterministic too (first-arrival
    // is wrong either way; the divergence is confined to the forger's
    // own records).
    const deterministic = obj.data.type === 'poll' &&
      typeof obj.data.proposalId === 'string' &&
      stageOfPollId(obj.data.proposalId, obj.data.id) !== null;
    const sameAuthor = heldRoots.length > 0 &&
      heldRoots.every((v) => v.data.authorId === obj.data.authorId);
    if (heldRoots.length > 0 && (deterministic || sameAuthor) &&
        heldRoots.every((v) => rootCid(obj) < rootCid(v))) {
      genesisReplacements.set(obj, versions.map((v) => v.cid));
      return undefined;
    }
    return no('id-exists');
  }
  return undefined;
}

/** Set by checkVersion when an incoming genesis record wins a raced
 *  same-id collision: the caller that puts the record must evict these
 *  cids (stored objects or cached projections) so every replica ends
 *  up holding the lowest cid only. */
export const genesisReplacements = new WeakMap<SignedObject<any>, string[]>();

/** Per-account entry id: `${parent}|${account}` only by that account. */
function entrySelf(obj: SignedObject<D>, parentId: string): Verdict | null {
  if (obj.data.id !== `${parentId}|${obj.data.authorId}`) return no('entry-not-self');
  return null;
}

/* ----------------------------- validators ----------------------------- */

const profile: V = async (obj, view) => {
  const d = obj.data;
  if (d.id !== d.authorId) return no('not-self');
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as any)) return prev as Verdict;
  if (!str(d.name, 1, 80)) return no('bad-name');
  // 5h: the generated fallback format is reserved — nobody may claim
  // another account's "User XXXXX" as a custom nickname.
  if (isGeneratedFormat(d.name) && d.name !== generatedName(d.authorId)) {
    return no('reserved-name');
  }
  if (d.bio !== undefined && !str(d.bio, 0, 500)) return no('bad-bio');
  return ok;
};

/** 5h: a member's real name, shared inside ONE private community. The
 *  record is always sealed in a private-envelope before storing
 *  (sealCommunityOf), so this validator only ever sees the decrypted
 *  inner — it exists to refuse public/Global use and wrong authors. */
const realName: V = async (obj, view) => {
  const d = obj.data;
  if (d.id !== `real-name|${d.communityId}|${d.authorId}`) {
    return no('entry-id-mismatch');
  }
  if (typeof d.communityId !== 'string' || d.communityId === 'global') {
    return no('not-private');
  }
  const comm = await view.head('community', d.communityId);
  if (!comm) return no('missing-community', true);
  if (comm.data.visibility !== 'private') return no('not-private');
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as any)) return prev as Verdict;
  if (!str(d.name, 1, 80)) return no('bad-name');
  if (d.withdrawn !== undefined && typeof d.withdrawn !== 'boolean') {
    return no('bad-withdrawn');
  }
  return ok;
};

const community: V = async (obj, view, ctx) => {
  const d = obj.data;
  if (d.id === 'global') return no('reserved-id');
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as any)) return prev as Verdict;
  if (prev === undefined) {
    if (d.closed !== undefined) return no('bad-closed');
    if (!str(d.name, 1, 120)) return no('bad-name');
    if (d.visibility !== 'public' && d.visibility !== 'private') return no('bad-visibility');
    if (d.ownerId !== d.authorId) return no('owner-mismatch');
    // Round three (ADR 079): a place claim names the place, and a group
    // that speaks for everyone in a place is open to everyone in it.
    if ('place' in d) {
      if (!placeClaim(d)) return no('bad-place');
      if (d.visibility !== 'public') return no('place-must-be-public');
    }
  } else {
    const p = (prev as SignedObject<D>).data;
    // Owner, 2026-12-21: a deleted group is final.
    if (p.closed === 'deleted') return no('community-closed');
    if (d.closed !== undefined) {
      if (d.closed !== 'deleted') return no('bad-closed');
      // Only the creator, and only while nobody else has ever joined.
      if (d.authorId !== p.ownerId) return no('not-owner');
      const others = await view.heads('membership', (m) => m.communityId === d.id && m.accountId !== p.ownerId);
      if (others.length > 0) return no('has-members', true);
    }
    if (d.ownerId !== p.ownerId) return no('owner-immutable');
    if (d.visibility !== p.visibility) return no('visibility-immutable');
    if (JSON.stringify(d.geo) !== JSON.stringify(p.geo)) return no('geo-immutable');
    if (JSON.stringify(d.place) !== JSON.stringify(p.place)) return no('place-immutable');
    if (d.parentId !== p.parentId) return no('parent-immutable');
    if (!(await isMember(view, d.id, d.authorId))) return no('not-member', true);
    // 5.8: once 'profile' is granted to a role, only its holders edit.
    const gate = await powerGate(view, d.id, d.authorId, 'profile', obj.timestamp);
    if (gate) return gate;
  }
  if (d.description !== undefined && !str(d.description, 0, 2000)) return no('bad-description');
  if ('memberIds' in d) return no('banned-fields');
  if ('rules' in d) {
    const check = ctx.local ? checkRulebook : checkRulebookForIngest;
    const violation = check(d.rules)[0];
    if (violation) return no(violation.reason);
  }
  return ok;
};

const membership: V = async (obj, view) => {
  const d = obj.data;
  if (d.communityId === 'global') {
    if (d.status === 'left') return no('cannot-leave-global');
    if (d.status === 'joined') return no('global-join-implicit');
    return no('bad-status');
  }
  if (d.accountId !== d.authorId) return no('not-self');
  const bad = entrySelf(obj, d.communityId);
  if (bad) return bad;
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as any)) return prev as Verdict;
  if (await revokedAfterLogPosition(view, obj)) return no('revoked-before-log');
  if (d.status !== 'joined' && d.status !== 'left') return no('bad-status');
  if (d.status !== 'joined') return ok;
  const comm = await view.head('community', d.communityId);
  if (!comm) return no('missing-community', true);
  if (comm.data.ownerId === d.authorId && prev === undefined) return ok;
  if (comm.data.visibility === 'public') return ok;
  const invite = await entryHead(view, 'invite', d.communityId, d.authorId);
  if (!invite || invite.data.status !== 'active') return no('invite-required');
  if (!(await isMember(view, d.communityId, invite.data.authorId, invite.timestamp))) {
    return no('inviter-not-member', true);
  }
  return ok;
};

const invite: V = async (obj, view) => {
  const d = obj.data;
  if (!d.inviteeId) return no('bad-invite');
  if (obj.data.id !== `${d.communityId}|${d.inviteeId}`) return no('entry-id-mismatch');
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as any)) return prev as Verdict;
  if (d.status !== 'active' && d.status !== 'revoked') return no('bad-status');
  if (!(await isMember(view, d.communityId, d.authorId, obj.timestamp))) return no('not-member', true);
  // 5.8: once 'admit' is granted to a role, only its holders invite.
  if (d.status === 'active') {
    const gate = await powerGate(view, d.communityId, d.authorId, 'admit', obj.timestamp);
    if (gate) return gate;
  }
  return ok;
};

async function frozen(view: ReplicaView, proposalId: string, at: number): Promise<boolean> {
  // Only records that existed at `at` freeze anything — a stage poll
  // written later cannot retroactively freeze an earlier record.
  const hv = historicalView(view, at);
  const poll = await decisionPoll(hv, proposalId);
  if (!poll) return false;
  // 5c/A: a superseded consent round never decided anything — it does
  // not freeze seconds, collaborators or text.
  if (stageOfPollId(proposalId, poll.data.id)?.stage === 'consent') {
    const versions = (await hv.versions('proposal', proposalId))
      .sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0) || (a.cid < b.cid ? -1 : 1));
    const bump = versions.find((v) => (v.data.revision ?? 0) > (poll.data.proposalRevision ?? 0));
    if (bump && (bump.timestamp ?? 0) < (await effectiveEnd(hv, poll))) return false;
  }
  const versions = await hv.versions('poll', poll.data.id);
  return versions.some((v) => v.data.status === 'PUBLISHED' && (v.timestamp ?? 0) <= at);
}

const proposal: V = async (obj, view, ctx) => {
  const d = obj.data;
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as any)) return prev as Verdict;
  if ('collaborators' in d || 'seconds' in d) return no('banned-fields');
  if (prev === undefined) {
    if (!str(d.title, 1, 200)) return no('bad-title');
    if (d.ownerId !== d.authorId) return no('owner-mismatch');
    if (d.communityId && !(await isMember(view, d.communityId, d.authorId))) {
      return no('not-member', true);
    }
  } else {
    const role = await roleOf(view, d.id, d.authorId);
    if (role !== 'owner' && role !== 'admin' && role !== 'editor') return no('not-editor');
    const p = (prev as SignedObject<D>).data;
    if (d.ownerId !== p.ownerId) return no('owner-immutable');
  }
  if (d.status !== undefined &&
      !['draft', 'in_review', 'published', 'archived'].includes(d.status)) return no('bad-status');
  if (d.description !== undefined && !str(d.description, 0, 5000)) return no('bad-description');
  if (d.mandateRoleId !== undefined) {
    if (typeof d.mandateRoleId !== 'string' || d.mandateRoleId.length > 200) {
      return no('bad-mandate');
    }
    if (d.communityId) {
      const defs = await (await rolesMod()).rolesOf(view, d.communityId, obj.timestamp).catch(() => []);
      const def = defs.find((r: any) => r.roleId === d.mandateRoleId);
      if (!def || !def.mandate) return no('bad-mandate');
    }
  }
  if (d.ruleChange !== undefined) {
    const check = ctx.local ? checkRulebook : checkRulebookForIngest;
    const violation = check(d.ruleChange)[0];
    if (violation) return no(violation.reason);
    // Round three (ADR 079): a place group's rulebook is fixed. Only the
    // reminder settings can change, and roles can never be given powers.
    if (d.communityId && d.ruleChange && typeof d.ruleChange === 'object' &&
        await placeOf(view, d.communityId, obj.timestamp)) {
      const keys = Object.keys(d.ruleChange);
      if (keys.includes('powerGrants')) return no('place-no-powers');
      if (keys.some((k) => !(PLACE_ADJUSTABLE as readonly string[]).includes(k))) {
        return no('place-rules-fixed');
      }
    }
  }
  if (d.linksChange !== undefined && (!d.communityId || d.communityId === 'global' ||
      d.ruleChange !== undefined || d.options !== undefined || d.removal !== undefined ||
      !isLinksChange(d.linksChange) ||
      // Voters read the description, so it must say exactly what would change.
      d.description !== describeLinksChange(d.linksChange).join('\n'))) {
    return no('bad-links');
  }
  for (const f of ['fromCatalogue', 'fromSuggestion']) {
    if (d[f] !== undefined && !str(d[f], 1, 100)) return no('bad-attribution');
  }
  if (d.options !== undefined) {
    // 5c/E: multi-option proposals publish their options at creation,
    // on non-classic communities only — 2 to 5 entries, 200 chars each.
    const badOpts = !Array.isArray(d.options) || d.options.length < 2 ||
      d.options.length > 5 ||
      !d.options.every((o: any) => typeof o === 'string' && o.trim().length > 0 && o.length <= 200);
    if (badOpts || prev !== undefined) return no('bad-options');
    if (d.ruleChange || !d.communityId ||
        (await effectiveRules(view, d.communityId, obj.timestamp)).decisionMethod === 'classic') {
      return no('bad-options');
    }
  }
  if (d.fromSuggestionId !== undefined) {
    // 5c/B: accepting a suggestion = the response plus a revision+1
    // version carrying the suggestion's exact text.
    const sug = await view.head('suggestion', d.fromSuggestionId);
    if (!sug) return no('missing-suggestion', true);
    const p = ((prev as SignedObject<D> | undefined)?.data ?? {}) as D;
    if (sug.data.proposalId !== d.id ||
        d.revision !== ((p.revision as number | undefined) ?? 0) + 1 ||
        d.description !== sug.data.body ||
        d.title !== (sug.data.title ?? p.title)) {
      return no('suggestion-mismatch');
    }
  }
  if (prev !== undefined && d.communityId && !d.ruleChange) {
    const rules = await proposalRules(view, d as Record<string, unknown>, obj.timestamp ?? Date.now());
    if (rules.decisionMethod !== 'classic') {
      // 5c/A: governed proposals keep editing under the revision rules
      // — a text change is free before the first stage poll, needs
      // revision+1 while a consent round is open (superseding it) or
      // in the consensus-fallback revise window, and is frozen in
      // every other case.
      const p = (prev as SignedObject<D>).data;
      const textChanged = ['title', 'description', 'content', 'sections', 'options', 'ruleChange', 'linksChange']
        .some((f) => JSON.stringify(d[f]) !== JSON.stringify(p[f]));
      if (textChanged) {
        const gate = await governedTextEdit(obj, view, d, p, rules);
        if (gate) return gate;
      }
      return ok;
    }
  }
  if (await frozen(view, d.id, obj.timestamp ?? Date.now())) {
    const p = ((prev as SignedObject<D> | undefined)?.data ?? {}) as D;
    for (const f of ['title', 'description', 'content', 'sections', 'ruleChange', 'linksChange']) {
      if (JSON.stringify(d[f]) !== JSON.stringify(p[f])) return no('frozen');
    }
  }
  return ok;
};

/** 5c/A: whether a text change to a governed (non-classic,
 *  non-ruleChange) proposal is allowed at this version's timestamp.
 *  null = allowed; a verdict = rejected. */
async function governedTextEdit(
  obj: SignedObject<D>, view: ReplicaView, d: D, p: D,
  rules: Awaited<ReturnType<typeof effectiveRules>>,
): Promise<Verdict | null> {
  // Only the stage polls that existed at this version's timestamp
  // decide — a later poll cannot retroactively freeze an earlier edit.
  const t = obj.timestamp ?? 0;
  const hv = historicalView(view, t);
  const polls = await stagePolls(hv, d.id);
  if (!polls.length) return null; // no deciding stage poll yet — free
  if (polls.some((x) => {
    const s = stageOfPollId(d.id, x.data.id)?.stage;
    return s === 'objection-vote' || s === 'vote' || s === 'choice' || s === 'challenge-vote';
  })) return no('frozen');
  const rounds = await consentRounds(hv, d.id);
  const last = rounds[rounds.length - 1];
  if (!last) return null;
  const bumped = d.revision === ((p.revision as number | undefined) ?? 0) + 1;
  if (last.superseded) return bumped ? null : no('frozen');
  const end = await effectiveEnd(hv, last.poll);
  if (t < end) return bumped ? null : no('frozen'); // latest round still open
  if (rules.decisionMethod === 'consensus-fallback') {
    const tally = await stageTally(hv, last.poll, t);
    if (tally.pending) return no('frozen', true);
    if (tally.objections.length > 0) {
      // Closed with objections, no later stage poll: the revise window.
      return bumped ? null : no('frozen');
    }
  }
  return no('frozen');
}

const collaboration: V = async (obj, view) => {
  const d = obj.data;
  if (obj.data.id !== `${d.proposalId}|${d.collaboratorId}`) return no('entry-id-mismatch');
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as any)) return prev as Verdict;
  if (d.status !== 'invited' && d.status !== 'accepted' &&
      d.status !== 'declined' && d.status !== 'revoked') return no('bad-status');
  if (await revokedAfterLogPosition(view, obj)) return no('revoked-before-log');
  const proposal = await view.head('proposal', d.proposalId);
  if (!proposal) return no('missing-proposal', true);
  if (proposal.data.ownerId === d.collaboratorId) return no('owner-cannot-collaborate');
  const role = await roleOf(view, d.proposalId, d.authorId);
  const isAdmin = role === 'owner' || role === 'admin';
  const self = d.authorId === d.collaboratorId;
  const prior = (prev as SignedObject<D> | undefined)?.data;
  if (prev === undefined) {
    if (d.status !== 'invited' || !isAdmin) return no('bad-invite');
  } else if (d.status === 'accepted' || d.status === 'declined') {
    if (!self || prior?.status !== 'invited') return no('bad-transition');
    if ((d.role ?? 'viewer') !== (prior.role ?? 'viewer')) return no('role-mismatch');
  } else if (d.status === 'revoked') {
    if (!isAdmin) return no('bad-transition');
    if (await frozen(view, d.proposalId, obj.timestamp ?? Date.now())) return no('frozen');
  } else if (d.status === 'invited') {
    if (!isAdmin || (prior?.status !== 'declined' && prior?.status !== 'revoked')) {
      return no('bad-transition');
    }
  }
  return ok;
};

const second: V = async (obj, view) => {
  const d = obj.data;
  const bad = entrySelf(obj, d.proposalId);
  if (bad) return bad;
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as any)) return prev as Verdict;
  if (typeof d.active !== 'boolean') return no('bad-active');
  if (await revokedAfterLogPosition(view, obj)) return no('revoked-before-log');
  const proposal = await view.head('proposal', d.proposalId);
  if (!proposal) return no('missing-proposal', true);
  if (proposal.data.ownerId === d.authorId) return no('owner-second');
  if (await frozen(view, d.proposalId, obj.timestamp ?? Date.now())) return no('frozen');
  if (!d.active) return ok;
  if (proposal.data.communityId) {
    if (!(await isMember(view, proposal.data.communityId, d.authorId))) return no('not-member', true);
  } else {
    const role = await roleOf(view, d.proposalId, d.authorId);
    if (!role || role === 'owner') return no('not-collaborator');
  }
  return ok;
};

const proposalVersion: V = async (obj, view) => {
  const role = await roleOf(view, obj.data.proposalId, obj.data.authorId);
  if (role !== 'owner' && role !== 'admin' && role !== 'editor') return no('not-editor');
  return ok;
};

const proposalSignature: V = async (obj, view) => {
  const bad = entrySelf(obj, obj.data.proposalId);
  if (bad) return bad;
  const role = await roleOf(view, obj.data.proposalId, obj.data.authorId);
  if (!role) return no('not-collaborator');
  return ok;
};

const proposalAttachment: V = async (obj, view) => {
  const role = await roleOf(view, obj.data.proposalId, obj.data.authorId);
  if (!role) return no('not-collaborator');
  return ok;
};

const POLL_STATUS = ['DRAFT', 'PUBLISHED', 'CLOSED', 'ARCHIVED'] as const;
const poll: V = async (obj, view) => {
  const d = obj.data;
  if (String(d.id).startsWith('moderation|')) {
    const parts = String(d.id).split('|');
    const targetType = parts[1];
    const targetId = parts.slice(2).join('|');
    if (!targetType || !targetId) return no('bad-moderation-id');
    if (d.pollType !== 'SINGLE_CHOICE' && d.type !== 'SINGLE_CHOICE') return no('bad-moderation');
    const texts = (d.options ?? []).map((o: any) => o.text);
    if (JSON.stringify(texts) !== JSON.stringify(['For', 'Against'])) return no('bad-moderation');
    const report = await view.head('report', `${targetType}|${targetId}|${d.authorId}`);
    if (!report) return no('missing-report', true);
    // Round three: a group can only be reviewed for claiming a place, by
    // its own members, on a 'place-claim' report.
    if (targetType === 'community') {
      if (report.data.category !== 'place-claim') return no('bad-moderation');
      if (d.communityId !== targetId) return no('bad-moderation');
    }
    // M6b: the review poll must carry a real deadline — at least an hour
    // out from its own write time, never over 30 days. Legacy
    // endDate:null review polls fail new ingest here: a deliberate
    // alpha cutover, identical on both sides of a sync.
    const endMs = typeof d.endDate === 'string' ? Date.parse(d.endDate) : NaN;
    if (Number.isNaN(endMs)) return no('bad-moderation');
    const delta = endMs - (obj.timestamp ?? 0);
    if (delta < 60 * 60 * 1000 || delta > 30 * DAY) return no('bad-moderation');
  }
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as any)) return prev as Verdict;
  if (prev === undefined) {
    if (d.communityId && !(await isMember(view, d.communityId, d.authorId))) return no('not-member', true);
    if (d.ownerId !== d.authorId) return no('owner-mismatch');
  } else {
    const p = (prev as SignedObject<D>).data;
    if (d.ownerId !== p.ownerId) return no('owner-immutable');
    const order = POLL_STATUS.indexOf(d.status);
    const prior = POLL_STATUS.indexOf(p.status);
    if (order < 0 || prior < 0) return no('bad-status');
    if (d.status !== p.status && order !== prior + 1) return no('bad-transition');
    if (d.status !== p.status && d.authorId !== p.ownerId) return no('not-owner', true);
    if (p.status === 'PUBLISHED' && JSON.stringify(d.options) !== JSON.stringify(p.options)) {
      return no('options-immutable');
    }
    // M4b: the anonymous flag freezes when voting opens — republishing
    // may not flip it either way.
    if (p.status === 'PUBLISHED' && (d.anonymous === true) !== (p.anonymous === true)) {
      return no('anonymous-immutable');
    }
    if (p.status === 'PUBLISHED' && (d.finality ?? null) !== (p.finality ?? null)) {
      return no('finality-immutable');
    }
  }
  if (d.finality !== undefined && d.finality !== 'sealed') return no('bad-finality');
  if (d.finality === 'sealed' && d.anonymous !== true) return no('sealed-not-anonymous');
  if (d.status === 'PUBLISHED') {
    if (!Array.isArray(d.eligibleVoterIds)) return no('bad-electorate', true);
    const comm = d.communityId ? await view.head('community', d.communityId) : undefined;
    if (d.communityId && d.communityId !== 'global' && !comm) return no('missing-community', true);
    if (comm || d.communityId === 'global') {
      const members = await membersOf(view, d.communityId, obj.timestamp);
      const cooldown = (await effectiveRules(view, d.communityId, obj.timestamp)).votingCooldownDays;
      for (const id of d.eligibleVoterIds) {
        const joinedAt = members.get(id);
        if (joinedAt === undefined) return no('ineligible-voter', true);
        if ((d.communityId === 'global' || comm?.data.visibility === 'public') &&
            joinedAt > (obj.timestamp ?? 0) - cooldown * DAY) return no('cooldown-violation');
      }
      const subject = d.proposalId && d.stage !== 'election'
        ? (await view.head('proposal', d.proposalId))?.data : undefined;
      const pollRules = { communityId: d.communityId, linksChange: subject?.linksChange };
      const rules = await proposalRules(view, pollRules, obj.timestamp);
      if (d.ruleSnapshot && JSON.stringify(d.ruleSnapshot) !== JSON.stringify(rules)) {
        // Bounded honest-lag grace: a poll stamped while an adoption's
        // tally-seal was still in transit matches the rules derivable
        // with the last RULE_ADOPTION_GRACE_MS of seals excluded. A seal
        // that arrives later moves the derivation, so the verdict stays
        // retryable; once the sealing records are held both sides of
        // the comparison are deterministic.
        const lagged = await proposalRules(view, pollRules,
          (obj.timestamp ?? Date.now()) - RULE_ADOPTION_GRACE_MS);
        if (JSON.stringify(d.ruleSnapshot) !== JSON.stringify(lagged)) {
          return no('rules-mismatch', true);
        }
      }
    }
    if (d.proposalId) {
      // 5d: an election stage poll's `proposalId` carries the roleId —
      // the role definition, not a proposal, is the thing decided.
      if (d.stage === 'election') return electionStagePoll(obj, view, d);
      const proposal = await view.head('proposal', d.proposalId);
      if (!proposal) return no('missing-proposal', true);
      if (proposal.data.status === 'archived') return no('proposal-archived');
      if (proposal.data.ruleChange && d.anonymous === true && d.finality !== 'sealed') {
        // 0.1.6: rule-change adoption is gated on the sealed counted
        // set, so a new anonymous decision poll must declare sealed
        // finality — a missing flag would silently re-enable the
        // convergence-dependent legacy tally path. Retryable: a raced
        // proposal head may not show ruleChange yet.
        return no('finality-required', true);
      }
      const rules = await proposalRules(view,
        { communityId: d.communityId, linksChange: proposal.data.linksChange }, obj.timestamp);
      if (d.stage !== undefined) {
        const bad = await stageDecisionPoll(obj, view, d, proposal, rules);
        if (bad) return bad;
      } else {
        // A non-classic community decides every ordinary proposal through
        // its method's stage polls — a stageless proposal poll would
        // bypass the method (ruleChange polls keep the stageless shape).
        if (!proposal.data.ruleChange && rules.decisionMethod !== 'classic') {
          return no('stage-required');
        }
      // Non-classic communities (governance 5a): a rule change needs
      // `ruleChangeSeconds` active seconds and no discussion period.
      const gate = proposal.data.ruleChange ? ruleChangeGate(rules)
        : { secondsRequired: rules.secondsRequired, discussionDays: rules.discussionPeriodDays };
      const publishedAt = await firstPublishedAt(view, d.proposalId);
      if (publishedAt !== null &&
          (obj.timestamp ?? 0) < publishedAt + gate.discussionDays * DAY) {
        return no('discussion-open');
      }
      const seconds = await activeSeconds(view, d.proposalId, obj.timestamp);
      const windowStart = (obj.timestamp ?? 0) - rules.secondsWindowDays * DAY;
      const counted = [...seconds.values()].filter((t) => t >= Math.max(0, windowStart)).length;
      if (counted < gate.secondsRequired) return no('seconds-short');
      const others = await view.heads('poll', (x) => x.proposalId === d.proposalId && x.id !== d.id);
      if (others.length > 0) return no('second-decision-poll');
      }
    }
  }
  return ok;
};

/**
 * 5b decision-flow poll (governance.md 6.2): deterministic stage id,
 * fixed options, fixed window, electorate = the joined members at write
 * time, sequence checked against the proposal's flow. The earliest
 * valid version wins — a second root with the same id is refused by
 * checkVersion's id-exists.
 */
async function stageDecisionPoll(
  obj: SignedObject<D>, view: ReplicaView, d: D,
  proposal: SignedObject<D>, rules: Awaited<ReturnType<typeof effectiveRules>>,
): Promise<Verdict | null> {
  const method = rules.decisionMethod;
  const info = stageOfPollId(d.proposalId, d.id);
  if (!info || info.stage !== d.stage) return no('bad-stage-id');
  // A challenge vote can arise in any community — including classic
  // ones, which otherwise never use stage polls (5b/I).
  if ((rules.decisionMethod === 'classic' || proposal.data.ruleChange) &&
      info.stage !== 'challenge-vote') return no('bad-stage');
  if (info.stage === 'removal') {
    // 5d: a removal poll exists only on a proposal carrying a removal
    // payload — and it never runs by consent (5.9).
    const rem = proposal.data.removal;
    if (typeof rem !== 'object' || rem === null ||
        typeof rem.roleId !== 'string' || typeof rem.holderId !== 'string') {
      return no('bad-removal');
    }
  } else if (info.stage === 'election') {
    return no('bad-stage'); // election polls never reach this path
  }
  const want = info.stage === 'choice'
    ? choiceFixedLabels(proposal.data) : stageOptions(method, info.stage);
  const got = (d.options ?? []).map((o: any) => o?.text);
  if (JSON.stringify(got) !== JSON.stringify([...want])) return no('bad-options');
  if (info.stage === 'choice') {
    const ids = (d.options ?? []).map((o: any) => o?.id);
    const exp = choicePollOptions(d.id, want as string[]).map((o) => o.id);
    if (JSON.stringify(ids) !== JSON.stringify(exp)) return no('bad-options');
  }
  if (d.anonymous !== true) return no('not-anonymous');
  if (info.stage === 'consent' && d.pollType !== 'CONSENT') return no('bad-poll-type');
  if (info.stage === 'choice' && d.pollType !== 'RANKED_CHOICE') return no('bad-poll-type');
  // Choice polls snapshot the electorate at the cutoff (5c/D), every
  // other stage at write time.
  const eligibleAt = info.stage !== 'choice' ? (obj.timestamp ?? 0) : await (async () => {
    if (Array.isArray(proposal.data.options) && proposal.data.options.length) {
      return (await firstPublishedAt(view, d.proposalId)) ?? proposal.timestamp ?? 0;
    }
    const lasts = (await view.heads('poll', (x) => x.proposalId === d.proposalId && x.id !== d.id))
      .filter((p) => stageOfPollId(d.proposalId, p.data.id)?.stage === 'consent')
      .sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
    if (lasts.length) return effectiveEnd(view, lasts[lasts.length - 1]);
    const publishedAt = await firstPublishedAt(view, d.proposalId);
    return (publishedAt ?? proposal.timestamp ?? 0) + rules.discussionPeriodDays * DAY;
  })();
  const gotE = [...(d.eligibleVoterIds ?? [])].sort();
  let electorateOk =
    JSON.stringify(gotE) ===
    JSON.stringify([...(await membersOf(view, d.communityId, eligibleAt)).keys()].sort());
  if (!electorateOk && info.stage === 'choice') {
    // The cutoff rides on the last consent poll's effective end, which a
    // decision-close moves after the fact — an author that stamped the
    // electorate before (or without) the close derived a different
    // cutoff. Accept the close-free cutoff too: both sets are
    // deterministic once the closing records are held.
    const lasts = (await view.heads('poll', (x) => x.proposalId === d.proposalId && x.id !== d.id))
      .filter((p) => stageOfPollId(d.proposalId, p.data.id)?.stage === 'consent')
      .sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
    if (lasts.length) {
      const rawEnd = Date.parse(lasts[lasts.length - 1].data.endDate ?? '');
      if (Number.isFinite(rawEnd)) {
        electorateOk = JSON.stringify(gotE) ===
          JSON.stringify([...(await membersOf(view, d.communityId, rawEnd)).keys()].sort());
      }
    }
  }
  if (!electorateOk) return no('bad-electorate', true);
  const t = obj.timestamp ?? 0;
  const endMs = Date.parse(d.endDate);
  const window = stageWindowMs(rules, info.stage);
  if (!Number.isFinite(endMs) || endMs - t > window || endMs - t < MIN_NOTICE_MS) {
    return no('bad-window', true);
  }

  const usesConsent = method === 'consent' || method === 'agreement-then-vote' || method === 'consensus-fallback';
  const bar = agendaBarSeconds(rules);
  const barMet = async (): Promise<boolean> => {
    if (bar === 0) return true;
    const seconds = await activeSeconds(view, d.proposalId, t);
    const windowStart = t - rules.secondsWindowDays * DAY;
    const counted = [...seconds.values()].filter((x) => x >= Math.max(0, windowStart)).length;
    return counted >= bar;
  };
  const consentPolls = (await view.heads('poll', (x) => x.proposalId === d.proposalId && x.id !== d.id))
    .filter((p) => stageOfPollId(d.proposalId, p.data.id)?.stage === 'consent')
    .sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));

  if (info.stage === 'consent') {
    if (!usesConsent) return no('bad-stage');
    if (d.authorId !== proposal.data.authorId) return no('not-author');
    const round = info.round ?? 1;
    const maxRound = Math.max(0, ...consentPolls.map((p) =>
      stageOfPollId(d.proposalId, p.data.id)?.round ?? 1));
    if (round !== maxRound + 1) return no('bad-round');
    // 5c/A: the round records the proposal revision it responds to. One
    // already superseded by a higher-revision version that landed while
    // the round was open is dead on arrival (and would be ignored
    // anyway); one claiming a revision this device has not seen yet may
    // still arrive.
    if (!Number.isInteger(d.proposalRevision) || d.proposalRevision < 0) {
      return no('bad-revision');
    }
    const headRev = (proposal.data.revision as number | undefined) ?? 0;
    if (d.proposalRevision > headRev) return no('revision-ahead', true);
    if (d.proposalRevision < headRev) {
      const versions = (await view.versions('proposal', d.proposalId))
        .sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0) || (a.cid < b.cid ? -1 : 1));
      const bump = versions.find((v) => (v.data.revision ?? 0) > d.proposalRevision);
      if (bump && (bump.timestamp ?? 0) < endMs) return no('revision-superseded');
    }
    if (round > 1) {
      const crs = await consentRounds(view, d.proposalId);
      const prevRound = crs.filter((r) => r.round !== round)
        .sort((a, b) => b.round - a.round)[0];
      if (!prevRound) return no('missing-round', true);
      if (prevRound.superseded) {
        // The text restarted that round — the next round is open to
        // every consent-family method once the agenda bar is met.
      } else if (method === 'consensus-fallback') {
        if (crs.filter((r) => !r.superseded && r.round !== round).length >=
            rules.consensusRounds) return no('rounds-exhausted');
        const lastEnd = await effectiveEnd(view, prevRound.poll);
        if (t <= lastEnd) return no('round-open');
        const tally = await stageTally(view, prevRound.poll, t);
        if (tally.pending) return no('consent-unresolved', true);
        if (tally.objections.length === 0) return no('no-objection');
        // 5c/A: a revision bump replaced the updatedAt heuristic.
        if (headRev <= (prevRound.poll.data.proposalRevision ?? 0)) {
          return no('not-revised');
        }
      } else {
        return no('consent-exists');
      }
    }
    if (!(await barMet())) return no('bar-unmet');
    return null;
  }

  if (!(await isMember(view, d.communityId, d.authorId))) return no('not-member', true);

  if (info.stage === 'objection-vote') {
    if (method !== 'consent' && method !== 'agreement-then-vote') return no('bad-stage');
    const last = consentPolls[consentPolls.length - 1];
    if (!last) return no('missing-consent');
    if (t <= (await effectiveEnd(view, last))) return no('consent-open');
    const tally = await stageTally(view, last, t);
    if (tally.pending) return no('consent-unresolved', true);
    if (tally.objections.length === 0) return no('no-objection');
    return null;
  }

  if (info.stage === 'vote') {
    if (method === 'majority' || method === 'supermajority') {
      const publishedAt = await firstPublishedAt(view, d.proposalId);
      if (publishedAt !== null && t < publishedAt + rules.discussionPeriodDays * DAY) {
        return no('discussion-open');
      }
      if (!(await barMet())) return no('bar-unmet');
      return null;
    }
    if (method === 'consensus-fallback') {
      const last = consentPolls[consentPolls.length - 1];
      if (!last) return no('missing-consent');
      if (t <= (await effectiveEnd(view, last))) return no('consent-open');
      const tally = await stageTally(view, last, t);
      if (tally.pending) return no('consent-unresolved', true);
      if (tally.objections.length === 0) return no('no-objection');
      // Before the last round only the author's own device may send the
      // question to the vote early.
      if (consentPolls.length < rules.consensusRounds && d.authorId !== proposal.data.authorId) {
        return no('rounds-left');
      }
      return null;
    }
    return no('bad-stage');
  }

  if (info.stage === 'choice') {
    // 5c/E: a proposal with options goes straight to the choice poll —
    // no alternatives are required (none can ever arise).
    if (Array.isArray(proposal.data.options) && proposal.data.options.length) {
      if (!(await barMet())) return no('bar-unmet');
      return null;
    }
    // 5c/C: otherwise at least one counted alternative must exist at
    // the cutoff, and the cutoff must have passed.
    const cutoff = eligibleAt;
    if (t < cutoff) return no('cutoff-open');
    const alts = await countedAlternatives(view, d.proposalId, cutoff);
    if (!alts.length) return no('no-alternative');
    if (method === 'majority' || method === 'supermajority') return null;
    // Consent family: the last round must be closed and its tally
    // resolved, exactly like the objection vote.
    const last = consentPolls[consentPolls.length - 1];
    if (!last) return no('missing-consent');
    if (t <= (await effectiveEnd(view, last))) return no('consent-open');
    const tally = await stageTally(view, last, t);
    if (tally.pending) return no('consent-unresolved', true);
    return null;
  }

  if (info.stage === 'challenge-vote') {
    // 5b/I: a challenge stands once its support threshold is met;
    // any member's device may then open the challenge vote.
    const challenge = await view.head('challenge', `${d.proposalId}|challenge`);
    if (!challenge) return no('missing-challenge', true);
    const members = await membersOf(view, d.communityId, t);
    const need = Math.ceil(members.size * Math.max(0, rules.challengeSupporters) / 100);
    const supports = await view.heads('challenge-support',
      (x) => x.challengeId === challenge.data.id);
    if (supports.length < need) return no('support-short', true);
    return null;
  }

  if (info.stage === 'removal') {
    // 5.9: any member's device may open the vote once the removal
    // proposal exists; the payload shape was checked above.
    return null;
  }

  return no('bad-stage');
}

/**
 * 5d election stage poll (governance 5.7): id `${roleId}|t${term}|election`,
 * `proposalId` carries the roleId. Options are the accepted nominees
 * sorted by nominee id with `${pollId}|opt${i}` ids; anonymous, ranked,
 * 72 h, electorate = joined members at write. Written by any member's
 * device once nominations closed with more accepted nominees than seats
 * (duty key allowed — it is a deterministic stage poll).
 */
async function electionStagePoll(
  obj: SignedObject<D>, view: ReplicaView, d: D,
): Promise<Verdict> {
  const info = stageOfPollId(d.proposalId, d.id);
  if (!info || info.stage !== 'election' || d.stage !== 'election') return no('bad-stage-id');
  const roleId = d.proposalId;
  const communityId = (await view.head('proposal', roleId.split('|')[0]))?.data?.communityId;
  if (!communityId) return no('missing-proposal', true);
  const rules = await effectiveRules(view, communityId, obj.timestamp);
  if (rules.decisionMethod === 'classic') return no('bad-stage');
  const roles = await rolesMod();
  const def = (await roles.rolesOf(view, communityId, obj.timestamp))
    .find((r) => r.roleId === roleId);
  if (!def || def.method !== 'election') return no('bad-stage');
  const term = info.round ?? 1;
  const nominees = await roles.acceptedNominees(view, roleId, term, obj.timestamp);
  // More accepted nominees than seats is what triggers the vote —
  // equal fills unopposed, fewer reopens nominations.
  if (nominees.length <= def.seats) return no('election-not-due', true);
  const want = nominees.map((n) => ({ id: `${d.id}|opt${nominees.indexOf(n)}`, text: n }));
  const got = d.options ?? [];
  if (got.length !== want.length ||
      !want.every((w, i) => got[i]?.id === w.id && got[i]?.text === w.text)) {
    return no('bad-options');
  }
  if (d.anonymous !== true) return no('not-anonymous');
  if (d.pollType !== 'RANKED_CHOICE') return no('bad-poll-type');
  const expected = [...(await membersOf(view, communityId, obj.timestamp)).keys()].sort();
  const gotE = [...(d.eligibleVoterIds ?? [])].sort();
  if (JSON.stringify(gotE) !== JSON.stringify(expected)) return no('bad-electorate', true);
  if (!(await isMember(view, communityId, d.authorId))) return no('not-member', true);
  const t = obj.timestamp ?? 0;
  const endMs = Date.parse(d.endDate);
  const window = stageWindowMs(rules, 'election');
  if (!Number.isFinite(endMs) || endMs - t > window || endMs - t < MIN_NOTICE_MS) {
    return no('bad-window', true);
  }
  return ok;
}

async function ballotLike(
  obj: SignedObject<D>, view: ReplicaView,
  opts: { parentType: 'poll' | 'election'; idField: 'pollId' | 'electionId' },
): Promise<Verdict> {
  const d = obj.data;
  const parentId = d[opts.idField];
  const bad = entrySelf(obj, parentId);
  if (bad) return bad;
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as any)) return prev as Verdict;
  const parent = await view.head(opts.parentType, parentId);
  if (!parent) return no(`missing-${opts.parentType}`, true);
  if (await revokedAfterLogPosition(view, obj)) return no('revoked-before-log');
  const pd = parent.data;
  // Pre-open parent states are retry verdicts: a later version (or a
  // sealed envelope's projection) can still open voting. Terminal
  // states (CLOSED/COMPLETED/CANCELLED) stay definitive.
  if (opts.parentType === 'poll' && pd.status !== 'PUBLISHED') {
    return no('poll-not-open', pd.status === 'DRAFT');
  }
  // A SCHEDULED election is open once its start date passes (the window is
  // checked against the ballot timestamp below); stored status is only
  // advanced to IN_PROGRESS by an explicit owner transition, if ever.
  if (opts.parentType === 'election' && pd.status !== 'IN_PROGRESS' && pd.status !== 'SCHEDULED') {
    return no('election-not-open', pd.status === 'DRAFT');
  }
  // M4b: an anonymous vote takes ONLY ballot-key records — an attributed
  // ballot would defeat the anonymity the parent promised (ADR 037).
  if (pd.anonymous === true) return no('anonymous-vote');
  const eligible: string[] | undefined = pd.eligibleVoterIds;
  if (Array.isArray(eligible) && !eligible.includes(d.authorId)) return no('ineligible-voter', true);
  if (d.withdrawn === true) return ok;
  const t = obj.timestamp ?? 0;
  if (pd.startDate && t < Date.parse(pd.startDate)) return no('outside-window');
  if (pd.endDate && t > Date.parse(pd.endDate)) return no('outside-window');
  const optionIds = new Set((pd.options ?? []).map((o: any) => o.id));
  if (opts.parentType === 'election') {
    const snap: string[] = pd.candidateSnapshotIds ?? [];
    for (const c of [...(d.selections ?? []), ...(d.ranking ?? [])]) {
      if (!snap.includes(c)) return no('unknown-candidate');
    }
  }
  if (d.selections !== undefined) {
    const max = pd.maxSelections ?? 1;
    if (!Array.isArray(d.selections)) return no('bad-selections');
    if (new Set(d.selections).size !== d.selections.length) return no('duplicate-selections');
    if (d.selections.length < 1 || d.selections.length > max) return no('bad-selections');
    for (const s of d.selections) {
      if (opts.parentType === 'poll' && !optionIds.has(s)) return no('unknown-option');
    }
  }
  if (d.ranking !== undefined) {
    if (!Array.isArray(d.ranking) || d.ranking.length < 1) return no('bad-ranking');
    if (new Set(d.ranking).size !== d.ranking.length) return no('duplicate-ranking');
    for (const r of d.ranking) {
      if (opts.parentType === 'poll' && !optionIds.has(r)) return no('unknown-option');
    }
  }
  if (d.selections === undefined && d.ranking === undefined) return no('empty-ballot');
  // M4a: no data-level receipt — the receipt IS the version's cid.
  return ok;
}

const ballot: V = (obj, view) => ballotLike(obj, view, { parentType: 'poll', idField: 'pollId' });
const electionBallot: V = (obj, view) =>
  ballotLike(obj, view, { parentType: 'election', idField: 'electionId' });

const election: V = async (obj, view) => {
  const d = obj.data;
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as any)) return prev as Verdict;
  if (prev === undefined) {
    if (d.ownerId !== d.authorId) return no('owner-mismatch');
    if (d.communityId && !(await isMember(view, d.communityId, d.authorId))) return no('not-member', true);
  } else {
    const p = (prev as SignedObject<D>).data;
    if (d.ownerId !== p.ownerId) return no('owner-immutable');
    if (d.status !== p.status && d.authorId !== p.ownerId) return no('not-owner', true);
    if (['COMPLETED', 'CANCELLED', 'REJECTED'].includes(p.status)) return no('election-finished');
    // M4b: the anonymous flag freezes when voting opens.
    if (['SCHEDULED', 'IN_PROGRESS'].includes(p.status) &&
        (d.anonymous === true) !== (p.anonymous === true)) {
      return no('anonymous-immutable');
    }
    if (['SCHEDULED', 'IN_PROGRESS'].includes(p.status) &&
        (d.finality ?? null) !== (p.finality ?? null)) {
      return no('finality-immutable');
    }
  }
  if (d.finality !== undefined && d.finality !== 'sealed') return no('bad-finality');
  if (d.finality === 'sealed' && d.anonymous !== true) return no('sealed-not-anonymous');
  if ((d.status === 'IN_PROGRESS' || d.status === 'SCHEDULED') &&
      prev !== undefined && (prev as SignedObject<D>).data.status !== d.status) {
    if (!Array.isArray(d.eligibleVoterIds)) return no('bad-electorate', true);
    if (d.communityId) {
      const comm = await view.head('community', d.communityId);
      if (!comm && d.communityId !== 'global') return no('missing-community', true);
      const members = await membersOf(view, d.communityId, obj.timestamp);
      const cooldown = (await effectiveRules(view, d.communityId, obj.timestamp)).votingCooldownDays;
      for (const id of d.eligibleVoterIds) {
        const joinedAt = members.get(id);
        if (joinedAt === undefined) return no('ineligible-voter', true);
        if ((d.communityId === 'global' || comm?.data.visibility === 'public') &&
            joinedAt > (obj.timestamp ?? 0) - cooldown * DAY) return no('cooldown-violation');
      }
    }
  }
  // Candidate snapshot checks run whenever this version OPENS voting —
  // on creation directly at IN_PROGRESS too, not only on transitions.
  if (d.status === 'IN_PROGRESS' &&
      (prev === undefined || (prev as SignedObject<D>).data.status !== 'IN_PROGRESS')) {
    if (!Array.isArray(d.candidateSnapshotIds)) return no('bad-candidates');
    for (const cid of d.candidateSnapshotIds) {
      const cand = await entryHead(view, 'candidacy', d.id, cid);
      if (!cand) return no('candidate-not-nominated', true);
      if (cand.data.status !== 'nominated') return no('candidate-not-nominated');
      const appr = await entryHead(view, 'candidacy-approval', d.id, cid);
      if (!appr) return no('candidate-not-approved', true);
      if (appr.data.approved !== true) return no('candidate-not-approved');
    }
  }
  return ok;
};

const candidacy: V = async (obj, view) => {
  const d = obj.data;
  const bad = entrySelf(obj, d.electionId);
  if (bad) return bad;
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as any)) return prev as Verdict;
  const election = await view.head('election', d.electionId);
  if (!election) return no('missing-election', true);
  if (election.data.status !== 'DRAFT') return no('election-open');
  if (d.statement !== undefined && !str(d.statement, 0, 2000)) return no('bad-statement');
  if (d.status !== 'nominated' && d.status !== 'withdrawn') return no('bad-status');
  if (election.data.communityId &&
      !(await isMember(view, election.data.communityId, d.authorId))) return no('not-member', true);
  return ok;
};

const candidacyApproval: V = async (obj, view) => {
  const d = obj.data;
  if (obj.data.id !== `${d.electionId}|${d.candidateId}`) return no('entry-id-mismatch');
  const election = await view.head('election', d.electionId);
  if (!election) return no('missing-election', true);
  if (election.data.status !== 'DRAFT') return no('election-open');
  if (election.data.ownerId !== d.authorId) return no('not-owner', true);
  if (typeof d.approved !== 'boolean') return no('bad-approved');
  const cand = await entryHead(view, 'candidacy', d.electionId, d.candidateId);
  if (!cand) return no('missing-candidacy', true);
  return ok;
};

const comment: V = async (obj, view) => {
  const d = obj.data;
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as any)) return prev as Verdict;
  const isCreate = prev === undefined;
  if (!isCreate) {
    const p = (prev as SignedObject<D>).data;
    if (p.authorId !== d.authorId) return no('not-author');
  }
  if (!isCreate && d.deleted === true) return ok;
  if (!str(d.body, 1, 5000)) return no('bad-body');
  // A reply is read-gated by its thread's root target (carried on the parent),
  // never by the parent comment's own data.
  const parent = d.parentId ? await view.head('comment', d.parentId) : null;
  if (d.parentId && !parent) return no('missing-target', true);
  const targetType = parent ? parent.data.targetType : d.targetType;
  const targetId = parent ? parent.data.targetId : d.targetId;
  if (parent && ((d.targetType ?? targetType) !== targetType || (d.targetId ?? targetId) !== targetId)) {
    return no('target-mismatch');
  }
  const target = parent && !targetType ? parent : await view.head(targetType, targetId);
  if (!target) return no('missing-target', true);
  const td = target.data;
  if (targetType === 'proposal') {
    const role = await roleOf(view, td.id, d.authorId);
    const memberOk = td.communityId && td.status !== 'draft' &&
      (await isMember(view, td.communityId, d.authorId));
    if (!role && !memberOk) return no('target-unreadable');
  } else if ((targetType === 'poll' || targetType === 'election') && td.communityId) {
    const comm = await view.head('community', td.communityId);
    if (comm?.data.visibility === 'private' &&
        !(await isMember(view, td.communityId, d.authorId))) return no('target-unreadable');
  }
  return ok;
};

const like: V = async (obj, view) => {
  const d = obj.data;
  const bad = entrySelf(obj, d.targetId);
  if (bad) return bad;
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as any)) return prev as Verdict;
  if (typeof d.active !== 'boolean') return no('bad-active');
  const target = await view.head(d.targetType ?? 'proposal', d.targetId);
  if (!target) return no('missing-target', true);
  return ok;
};

const share: V = async (obj, view) => {
  const d = obj.data;
  const target = await view.head(d.targetType ?? 'proposal', d.targetId);
  if (!target) return no('missing-target', true);
  return ok;
};

const report: V = async (obj, view) => {
  const d = obj.data;
  if (d.targetType === 'account') {
    if (d.id !== `account|${d.targetId}|${d.authorId}`) return no('entry-not-self');
    if ((await view.versions(d.type, d.id)).length) return no('id-exists');
  }
  const target = d.targetType === 'account'
    ? (await view.heads('sigchain-link', x => x.op === 'genesis' && x.accountId === d.targetId))[0]
    : await view.head(d.targetType, d.targetId);
  if (!target) return no('missing-target', true);
  return ok;
};

const accountReview: V = async (obj, view) => {
  const d = obj.data;
  const second = d.id === accountReviewId(d.targetId, 2);
  if (d.id !== accountReviewId(d.targetId) && !second) return no('bad-review-id');
  if ((await view.versions(d.type, d.id)).length) return no('id-exists');
  const created = Date.parse(d.createdAt);
  if (!Number.isFinite(created) || created > obj.timestamp || obj.timestamp - created > 60000) return no('bad-review-window');
  const windows = accountReviewWindows(created);
  if (Object.entries(windows).some(([k, v]) => d[k] !== v)) return no('bad-review-window');
  if (!await view.head('report', `account|${d.targetId}|${d.authorId}`)) return no('missing-report', true);
  if (!Array.isArray(d.evidenceIds) || !d.evidenceIds.length || new Set(d.evidenceIds).size !== d.evidenceIds.length) return no('bad-evidence');
  for (const cid of d.evidenceIds) {
    const r = await view.getByCid(cid);
    if (!r) return no('missing-evidence', true);
    if (r.data.type !== 'report' || r.data.targetType !== 'account' || r.data.targetId !== d.targetId || r.timestamp > obj.timestamp) return no('bad-evidence');
  }
  const ownReport = await view.head('report', `account|${d.targetId}|${d.authorId}`);
  if (!d.evidenceIds.includes(ownReport!.cid)) return no('bad-evidence');
  if (second) {
    const firstId = accountReviewId(d.targetId);
    if (d.appealOf !== firstId) return no('bad-appeal');
    const first = await view.head('account-review', firstId);
    const appeal = await view.head('account-appeal', `account-appeal|${firstId}|${d.targetId}`);
    if (!first || !appeal) return no('missing-appeal', true);
    if (appeal.timestamp > obj.timestamp || appeal.timestamp > accountAppealEndsAt(first.data) ||
      !(await accountReviewOutcome(view, firstId, obj.timestamp)).passed) return no('appeal-not-passed');
  } else if (d.appealOf !== undefined) return no('bad-appeal');
  return ok;
};

const accountReviewEntry = (kind: 'response' | 'ballot' | 'appeal'): V => async (obj, view) => {
  const d = obj.data;
  const review = await view.head('account-review', d.reviewId);
  if (!review) return no('missing-review', true);
  const prefix = kind === 'appeal' ? 'account-appeal' : 'account-review';
  if (d.id !== `${prefix}|${d.reviewId}|${d.authorId}`) return no('entry-not-self');
  if ((await view.versions(d.type, d.id)).length) return no('id-exists');
  if (obj.timestamp < review.timestamp) return no('before-review');
  if (kind === 'ballot') {
    if (!(await accountReviewPanel(view, d.reviewId)).includes(d.authorId)) return no('not-panel', true);
    if (d.choice !== 'for' && d.choice !== 'against') return no('bad-choice');
    if (obj.timestamp > Date.parse(review.data.voteEndsAt)) return no('voting-closed');
  } else {
    if (d.authorId !== review.data.targetId) return no('not-accused');
    if (kind === 'response') {
      if (!str(d.body, 1, 5000)) return no('bad-body');
      if (obj.timestamp > Date.parse(review.data.challengeEndsAt)) return no('challenge-closed');
    } else {
      if (d.reviewId !== accountReviewId(review.data.targetId) ||
        obj.timestamp > accountAppealEndsAt(review.data)) return no('appeal-closed');
      if (!(await accountReviewOutcome(view, d.reviewId, obj.timestamp)).passed) return no('appeal-not-passed');
    }
  }
  return ok;
};

const accountRemoval: V = async (obj, view) => {
  const d = obj.data;
  if (d.id !== `account-removal|${d.targetId}`) return no('bad-removal-id');
  if ((await view.versions(d.type, d.id)).length) return no('id-exists');
  return await accountRemovalAllowed(view, d.targetId, obj.timestamp) ? ok : no('review-not-passed');
};

const communityDoc = (type: 'document' | 'event'): V => async (obj, view) => {
  const d = obj.data;
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as any)) return prev as Verdict;
  const p = (prev as SignedObject<D> | undefined)?.data;
  if (prev !== undefined && p && d.authorId !== p.ownerId) return no('not-owner', true);
  if (d.ownerId !== (p ? p.ownerId : d.authorId)) return no('owner-mismatch');
  if (!(await isMember(view, d.communityId, d.authorId))) return no('not-member', true);
  // 5.8: once 'documents' is granted to a role, only its holders manage
  // meetings and documents.
  const gate = await powerGate(view, d.communityId, d.authorId, 'documents', obj.timestamp);
  if (gate) return gate;
  if (type === 'event') {
    if (!isoDate(d.startDate) || !isoDate(d.endDate)) return no('bad-dates');
    if (Date.parse(d.endDate) < Date.parse(d.startDate)) return no('bad-dates');
  }
  return ok;
};

const institution: V = async (obj, view) => {
  const d = obj.data;
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as any)) return prev as Verdict;
  if (!(await isMember(view, d.communityId, d.authorId))) return no('not-member', true);
  if (d.active !== undefined && typeof d.active !== 'boolean') return no('bad-active');
  return ok;
};

const submissionDataOrder = (value: any): any => Array.isArray(value) ? value.map(submissionDataOrder)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(k => [k, submissionDataOrder(value[k])])) : value;
const sameSubmissionData = (a: unknown, b: unknown) => JSON.stringify(submissionDataOrder(a)) === JSON.stringify(submissionDataOrder(b));
const submissionPayload = (data: D) => {
  const { authorId: _a, chainSeq: _c, updatedAt: _u, mergeOf: _m, status: _s, submittedAt: _at, submittedById: _by, deliveryNote: _note, ...payload } = data;
  return payload;
};

const submission: V = async (obj, view) => {
  const d = obj.data;
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as any)) return prev as Verdict;
  const p = prev ? (prev as SignedObject<D>).data : undefined;
  if (!p) {
    if (d.ownerId !== d.authorId) return no('owner-mismatch');
    if (!(await isMember(view, d.communityId, d.authorId))) return no('not-member', true);
    // 5.8: once 'submit' is granted to a role, only its holders file.
    const gate = await powerGate(view, d.communityId, d.authorId, 'submit', obj.timestamp);
    if (gate) return gate;
  } else if (d.authorId !== p.ownerId) return no('not-owner', true);
  const canonical = [d, p].some(r => r && (['poll', 'proposal'].includes(r.sourceType) || r.institutionId !== undefined || r.automatic === true));
  if (!canonical) return ok;
  const past = historicalView(view, obj.timestamp);
  if (p) {
    if (!sameSubmissionData(submissionPayload(d), submissionPayload(p))) return no('submission-payload-frozen');
    if (p.status === 'submitted' || d.status !== 'submitted') return no('bad-submission-status');
    const approved = p.automatic === true ? p.status === 'approved'
      : (await submissionOutcome(past, { ...p, status: 'voting' }, obj.timestamp)).status === 'approved';
    if (!approved) return no('submission-not-approved', true);
    if (p.institutionSnapshot?.deliveryType !== 'manual') return no('delivery-adapter-unavailable');
    if (d.submittedById !== p.ownerId || !isoDate(d.submittedAt) || Date.parse(d.submittedAt) < Date.parse(p.createdAt) ||
        Date.parse(d.submittedAt) > obj.timestamp + 1000 || !str(d.deliveryNote, 0, 4000)) return no('bad-delivery-audit');
    return ok;
  }
  if (d.status !== (d.automatic === true ? 'approved' : 'voting')) return no('bad-submission-status');
  if (!['poll', 'proposal'].includes(d.sourceType) || typeof d.sourceId !== 'string' || typeof d.institutionId !== 'string') return no('bad-submission-source');
  if (!isoDate(d.createdAt) || Math.abs(Date.parse(d.createdAt) - obj.timestamp) > 60000 ||
      d.submittedAt !== undefined || d.submittedById !== undefined || d.deliveryNote !== undefined) return no('bad-submission-dates');
  try {
    if (d.automatic === true) {
      const plan = await automaticSubmissionPlan(past, d.sourceId, d.authorId, obj.timestamp);
      if (!plan) return no('submission-not-approved', true);
      if (!isoDate(d.approvedAt) || Math.abs(Date.parse(d.approvedAt) - Date.parse(d.createdAt)) > 1000) return no('bad-submission-dates');
      const keys = Object.keys(plan).filter(k => k !== 'createdAt' && k !== 'approvedAt') as (keyof typeof plan)[];
      if (!keys.every(k => sameSubmissionData(d[k], plan[k]))) return no('submission-snapshot-mismatch', true);
    } else {
      const completed = await completedSubmissionSource(past, d.sourceType, d.sourceId, d.authorId, obj.timestamp);
      const destination = (await past.head('institution', d.institutionId))?.data;
      const rules = await effectiveRules(past, d.communityId, obj.timestamp);
      const electorate = [...(await membersOf(past, d.communityId)).keys()].sort();
      if (!destination?.active || destination.communityId !== d.communityId || completed.source.communityId !== d.communityId ||
          d.suggestedById !== d.authorId || d.approvedAt !== undefined || !sameSubmissionData(destination, d.institutionSnapshot) ||
          !sameSubmissionData(completed.content, d.content) || d.title !== completed.source.title || !sameSubmissionData(rules, d.ruleSnapshot) ||
          !Array.isArray(d.electorate) || d.electorate.some((id: unknown) => typeof id !== 'string') ||
          !sameSubmissionData([...d.electorate].sort(), electorate)) return no('submission-snapshot-mismatch', true);
      if (!isoDate(d.voteEndsAt) || obj.timestamp >= Date.parse(d.voteEndsAt) ||
          Math.abs(Date.parse(d.voteEndsAt) - Date.parse(d.createdAt) - rules.votingPeriodDays * DAY) > 1000) return no('bad-submission-window');
    }
  } catch (e) {
    if (e instanceof DeliveryError) return no('submission-source-unavailable', true);
    throw e;
  }
  return ok;
};

const submissionEntry = (kind: 'vote' | 'second'): V => async (obj, view) => {
  const d = obj.data;
  const bad = entrySelf(obj, d.submissionId);
  if (bad) return bad;
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as any)) return prev as Verdict;
  if (kind === 'vote' && typeof d.approve !== 'boolean') return no('bad-approval');
  const sub = await view.head('submission', d.submissionId);
  if (!sub) return no('missing-submission', true);
  const electorate: string[] = sub.data.electorate ?? [];
  if (!electorate.includes(d.authorId)) return no('not-electorate', true);
  if (kind === 'vote' && sub.data.status !== 'voting') return no('vote-closed');
  if (kind === 'vote' && (!isoDate(sub.data.voteEndsAt) || obj.timestamp >= Date.parse(sub.data.voteEndsAt))) return no('vote-closed');
  return ok;
};

const tag: V = async (obj) => {
  const d = obj.data;
  if (!str(d.id, 1, 60) || d.id !== d.slug) return no('bad-tag');
  return ok;
};

const nodeNote: V = async () => ok;

/* ------------------ M6d content-purge (ADR 024/043) ------------------ */

/**
 * content-purge — a node's sovereign refusal to hold/serve illegal
 * content, logged publicly by fingerprint only (ADR 024, settled ADR
 * 043). Immutable, id `content-purge|{targetCid}|{authorId}`, category
 * fixed 'illegal'. Carries NO content — anything beyond the
 * fingerprint/type/id/category spine is a banned field. A `sealed`
 * purge (the target is ciphertext the author may never have read)
 * requires an existing `illegal`-category report head on the same
 * target — evidence that a member who could decrypt flagged it; the
 * verdict retries until that report lands. A plaintext purge needs no
 * target existence at all: a node may purge content it never held —
 * the fingerprint IS the substance.
 */
const contentPurge: V = async (obj, view) => {
  const d = obj.data;
  if (typeof d.targetCid !== 'string' ||
      d.id !== `content-purge|${d.targetCid}|${d.authorId}`) return no('entry-id-mismatch');
  const clash = (await view.versions('content-purge', d.id))
    .some((v) => v.cid !== obj.cid);
  if (clash) return no('id-exists');
  if (d.category !== 'illegal') return no('bad-category');
  try {
    CID.parse(d.targetCid);
  } catch {
    return no('bad-cid');
  }
  if (typeof d.targetType !== 'string' || !d.targetType ||
      typeof d.targetId !== 'string' || !d.targetId) return no('bad-target');
  // Never republish: a purge record is a fingerprint, not a document.
  for (const f of ['title', 'body', 'content', 'description', 'reason', 'text']) {
    if (d[f] !== undefined) return no('banned-fields');
  }
  if (d.sealed !== true && d.sealed !== false) return no('bad-sealed');
  if (d.sealed === true) {
    const evidence = await view.heads('report', (r) =>
      r.category === 'illegal' && r.targetType === d.targetType && r.targetId === d.targetId);
    if (!evidence.length) return no('missing-evidence', true);
  }
  return ok;
};

/* ------------------------- M3c sealed records ------------------------ */

const HEX = /^[0-9a-fA-F]+$/;

/**
 * community-key — the owner's wrapped member-key list for one epoch set.
 * id `${communityId}|${seq}`, one immutable record per seq, owner-signed
 * only, seq strictly contiguous (next = count held), epoch non-decreasing.
 * A community-key names member accountIds in cleartext wraps — that
 * membership metadata is disclosed by design (D39, see sealed.ts).
 */
const communityKey: V = async (obj, view) => {
  const d = obj.data;
  if (!Number.isInteger(d.seq) || d.seq < 0) return no('bad-seq');
  if (d.id !== `${d.communityId}|${d.seq}`) return no('entry-id-mismatch');
  const clash = await immutableClash(view, 'community-key', d.id, obj, 'conflicting-version');
  if ('reason' in clash) return clash;
  const comm = await view.head('community', d.communityId);
  if (!comm) return no('missing-community', true);
  if (comm.data.ownerId !== d.authorId) return no('not-owner', true);
  if (!Number.isInteger(d.epoch) || d.epoch < 1) return no('bad-epoch');
  const evicted = genesisReplacements.get(obj);
  const prior = (await view.heads('community-key', (x) => x.communityId === d.communityId))
    .filter((k) => !evicted?.includes(k.cid));
  const maxSeq = prior.reduce((m, k) => Math.max(m, k.data.seq ?? -1), -1);
  // Retryable: pull order is not seq order — a later seq arriving first
  // resolves once the missing predecessor is held.
  if (d.seq !== maxSeq + 1) return no('bad-seq-order', true);
  const prevEpoch = prior.find((k) => k.data.seq === maxSeq)?.data.epoch;
  if (prevEpoch !== undefined && d.epoch < prevEpoch) return no('epoch-regression', true);
  if (!Array.isArray(d.wraps) || d.wraps.length < 1) return no('bad-wraps');
  for (const w of d.wraps) {
    if (typeof w?.accountId !== 'string' ||
        typeof w?.ephPub !== 'string' || !HEX.test(w.ephPub) ||
        typeof w?.wrapNonce !== 'string' || w.wrapNonce.length !== 48 || !HEX.test(w.wrapNonce) ||
        typeof w?.wrappedKey !== 'string' || !HEX.test(w.wrappedKey)) {
      return no('bad-wraps');
    }
  }
  return ok;
};

/**
 * private-envelope — the sealed form of a community-scoped record. Light
 * rules only (the plaintext is opaque to non-members by design, D39):
 * the community must exist and be private, epoch must match a held
 * community-key version, nonce/ciphertext well-formed. Envelopes are
 * immutable: two records at the same id conflict.
 */
const privateEnvelope: V = async (obj, view) => {
  const d = obj.data;
  if (!Number.isInteger(d.seq) || d.seq < 0) return no('bad-seq');
  // T-019: the optional cleartext duty marker is exactly `true`.
  if ('duty' in d && d.duty !== true) return no('bad-duty');
  // ADR 038: author-bound ids `${communityId}|${authorId}|${rand16}` are
  // collision-free across concurrent members; the legacy
  // `${communityId}|${seq}` form still validates.
  const legacyEnvId = d.id === `${d.communityId}|${d.seq}`;
  const envPrefix = `${d.communityId}|${d.authorId}|`;
  const dagEnvId = typeof d.id === 'string' && d.id.startsWith(envPrefix) &&
    DAG_ID.test(d.id.slice(envPrefix.length));
  if (!legacyEnvId && !dagEnvId) return no('entry-id-mismatch');
  const clash = (await view.versions('private-envelope', d.id))
    .some((v) => v.cid !== obj.cid);
  if (clash) return no('conflicting-envelope');
  const comm = await view.head('community', d.communityId);
  if (!comm) return no('missing-community', true);
  if (comm.data.visibility !== 'private') return no('not-private');
  if (!Number.isInteger(d.epoch) || d.epoch < 1) return no('bad-epoch');
  if (typeof d.nonce !== 'string' || d.nonce.length !== 48 || !HEX.test(d.nonce)) return no('bad-nonce');
  if (typeof d.ciphertext !== 'string' || d.ciphertext.length < 32 || !HEX.test(d.ciphertext)) {
    return no('bad-ciphertext');
  }
  const keys = await view.heads('community-key', (x) => x.communityId === d.communityId);
  const maxEpoch = keys.reduce((m, k) => Math.max(m, k.data.epoch ?? 0), 0);
  if (maxEpoch === 0) return no('missing-key', true);
  if (d.epoch > maxEpoch) return no('future-epoch', true);
  if (!keys.some((k) => k.data.epoch === d.epoch)) return no('unknown-epoch');
  return ok;
};

/* --------------------------- community log --------------------------- */

/** Types a log entry may never reference. */
const UNLOGGABLE = new Set([
  'sigchain-link', 'node-note', 'community-log-entry', 'log-checkpoint',
]);

const DAG_ID = /^[0-9a-f]{16}$/;

const communityLogEntry: V = async (obj, view) => {
  const d = obj.data;
  if (!Number.isInteger(d.seq) || d.seq < 0) return no('bad-seq');
  // ADR 038: new entries are author-bound `${communityId}|${authorId}|${rand16}`
  // pointing back at every current head; legacy `${communityId}|${seq}`
  // entries still validate under the old single-parent rules.
  const legacy = d.id === `${d.communityId}|${d.seq}`;
  const prefix = `${d.communityId}|${d.authorId}|`;
  const dag = typeof d.id === 'string' && d.id.startsWith(prefix) &&
    DAG_ID.test(d.id.slice(prefix.length));
  if (!legacy && !dag) return no('entry-id-mismatch');
  const comm = await view.head('community', d.communityId);
  // The global community is virtual (no record, no owner): every known
  // account is a member and any member may open or extend its log —
  // the DAG already tolerates multiple genesis entries (multi-device
  // owners do the same on owned communities).
  const isGlobal = d.communityId === 'global';
  if (!comm && !isGlobal) return no('missing-community', true);
  const isOwner = comm ? comm.data.ownerId === d.authorId : false;
  const entries = await logEntries(view, d.communityId);
  if (entries.some((e) => e.data.id === d.id && e.cid !== obj.cid)) {
    return no('conflicting-entry', true);
  }
  if (legacy) {
    const clash = entries.find((e) => e.data.seq === d.seq && e.cid !== obj.cid &&
      e.data.id === `${d.communityId}|${e.data.seq}`);
    if (clash) return no('conflicting-entry', true);
    if (d.seq === 0) {
      if (d.prevEntryCid !== null && d.prevEntryCid !== undefined) return no('bad-prev-cid', true);
      if (isGlobal ? !(await isMember(view, 'global', d.authorId)) : !isOwner) return no('not-owner', true);
    } else {
      const prev = entries.find((e) => e.data.seq === d.seq - 1);
      if (!prev) return no('missing-prev-entry', true);
      if (d.prevEntryCid !== prev.cid) return no('bad-prev-cid', true);
      if (!isOwner &&
          !(await isMember(view, d.communityId, d.authorId))) return no('not-member', true);
    }
  } else {
    const parents = Array.isArray(d.prevEntryCids) ? d.prevEntryCids : [];
    if (d.prevEntryCid !== undefined && d.prevEntryCid !== null) return no('bad-prev-cid', true);
    if (d.seq === 0) {
      if (parents.length !== 0) return no('bad-prev-cid', true);
      // The community owner opens the log — multi-device owners may each
      // write a genesis; membership is not required of the owner. For the
      // virtual global community, any member may open it.
      if (isGlobal ? !(await isMember(view, 'global', d.authorId)) : !isOwner) return no('not-owner', true);
    } else {
      if (!parents.length || parents.length > 16) return no('bad-prev-cid', true);
      if (parents.some((c) => typeof c !== 'string')) return no('bad-prev-cid', true);
      const sorted = [...new Set(parents)].sort();
      if (sorted.length !== parents.length ||
          parents.some((c, i) => c !== sorted[i])) return no('bad-prev-cid', true);
      let maxSeq = -1;
      for (const pcid of parents) {
        const p = await view.getByCid(pcid);
        if (!p) return no('missing-prev-entry', true);
        if (p.data?.type !== 'community-log-entry' ||
            p.data.communityId !== d.communityId) return no('bad-prev-cid', true);
        maxSeq = Math.max(maxSeq, p.data.seq ?? 0);
      }
      if (d.seq !== maxSeq + 1) return no('bad-seq');
      if (!isOwner &&
          !(await isMember(view, d.communityId, d.authorId))) return no('not-member', true);
    }
  }
  if (!Array.isArray(d.recordsCids) ||
      d.recordsCids.some((c) => typeof c !== 'string')) return no('bad-records');
  const loggedAlready = new Set(entries.flatMap((e) => e.data.recordsCids ?? []));
  for (const cid of d.recordsCids) {
    const rec = await view.getByCid(cid);
    // Entries may precede their referenced records — the ref is a promise.
    if (!rec) continue;
    const t = rec.data?.type;
    if (!t || UNLOGGABLE.has(t)) return no('banned-ref');
    if (t === 'community' && isRetiredGeoId(rec.data.id)) return no('banned-ref');
    const rc = await communityIdOf(view, rec.data);
    if (rc !== undefined && rc !== d.communityId) return no('cross-community-ref');
    // A record signed by a since-revoked device can only enter the log if
    // it was already logged before the revocation — otherwise it is
    // indistinguishable from a backdated write (the log is the clock).
    if (!loggedAlready.has(cid)) {
      let st;
      try { st = await view.sigchain(rec.data.authorId); } catch { st = null; }
      const dev = st?.devices?.[(rec.publicKey ?? '').toLowerCase()];
      if (dev?.revokedAtSeq !== undefined) return no('revoked-device-ref');
    }
  }
  return ok;
};

const logCheckpoint: V = async (obj, view) => {
  const d = obj.data;
  // ADR 038: new checkpoints are LWW records `${communityId}|${authorId}`
  // attesting the witness's current head SET; legacy
  // `${communityId}|${seq}|${authorId}` checkpoints still validate.
  if (d.id === `${d.communityId}|${d.seq}|${d.authorId}` &&
      Number.isInteger(d.seq) && d.seq >= 0) {
    const clash = (await view.versions('log-checkpoint', d.id))
      .some((v) => v.cid !== obj.cid);
    if (clash) return no('conflicting-checkpoint');
    const entries = await logEntries(view, d.communityId);
    const entry = entries.find((e) => e.data.seq === d.seq);
    // Witnesses can only attest heads the node actually holds.
    if (!entry) return no('missing-entry', true);
    if (d.entryCid !== entry.cid) return no('entry-mismatch');
    if (d.headHash !== (await checkpointHash(entry))) return no('hash-mismatch');
    return ok;
  }
  if (d.id !== `${d.communityId}|${d.authorId}`) return no('entry-id-mismatch');
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as any)) return prev as Verdict;
  const headCids = d.headCids;
  if (!Array.isArray(headCids) || !headCids.length || headCids.length > 64 ||
      headCids.some((c) => typeof c !== 'string')) return no('bad-heads');
  const sorted = [...new Set(headCids)].sort();
  if (sorted.length !== headCids.length ||
      headCids.some((c, i) => c !== sorted[i])) return no('bad-heads');
  for (const cid of headCids) {
    // Witnesses can only attest heads the node actually holds.
    const head = await view.getByCid(cid);
    if (!head) return no('missing-entry', true);
    if (head.data?.type !== 'community-log-entry' ||
        head.data.communityId !== d.communityId) return no('entry-mismatch');
  }
  if (d.headsHash !== (await headsHash(d.communityId, headCids))) {
    return no('hash-mismatch');
  }
  return ok;
};

/* -------------------- M4b anonymous voting (ADR 037) -------------------- */

const G1Point = bls12_381.G1.ProjectivePoint;
const SHARE_Y = /^[0-9a-f]{64}$/;

const voteKindOk = (d: D) => d.voteKind === 'poll' || d.voteKind === 'election';
const voteBase = (d: D) => `${d.voteKind}:${d.voteId}`;

/** Parent + panel context for anon-vote records. */
async function voteCtx(
  obj: SignedObject<D>, view: ReplicaView,
): Promise<{ pd: D; panel: { eligible: string[]; pool: string[]; shareholders: string[]; t: number; maxRequests: number } } | Verdict> {
  const d = obj.data;
  const parent = await view.head(d.voteKind, d.voteId);
  if (!parent) return no(`missing-${d.voteKind}`, true);
  const panel = await votePanel(view, d.voteKind, d.voteId);
  if (!panel) return no('missing-vote-seed', true);
  // M4b protocol records only belong on anonymous votes — on an
  // attributed vote they would mint anonymous ballots against nothing.
  if (parent.data.anonymous !== true) return no('not-anonymous');
  return { pd: parent.data, panel };
}

const inWindow = async (obj: SignedObject<D>, view: ReplicaView, pd: D): Promise<Verdict | null> => {
  const t = obj.timestamp ?? 0;
  if (pd.startDate && t < Date.parse(pd.startDate)) return no('outside-window');
  // A decision-close moves the close earlier: a ballot stamped after
  // the effective end can never count (5b/E).
  const end = await effectiveEnd(view, { data: pd, cid: '', timestamp: 0 } as SignedObject<D>);
  if (Number.isFinite(end) && t > end) return no('outside-window');
  return null;
};

/** Non-identity point of the token group (G1 — min-sig scheme). */
function validPoint(v: unknown): boolean {
  if (typeof v !== 'string') return false;
  try {
    const p = G1Point.fromHex(v);
    return !p.equals(G1Point.ZERO);
  } catch {
    return false;
  }
}

/** Immutable-type conflict: a second distinct version of the id.
 *  Same raced-genesis rule as checkVersion: the lowest cid wins on
 *  every replica, losers evicted on ingest (genesisReplacements). */
async function immutableClash(view: ReplicaView, type: string, id: string,
    obj: SignedObject<any>, reason: string) {
  const versions = (await view.versions(type, id)).filter((v) => !sameRecord(v, obj));
  if (!versions.length) return ok;
  // Canonical raced-id rule — same-author only. Immutable ids embed the
  // writer (`…|author`, `voteBase|voter|panel`, `comm|seq` owner-signed),
  // so a different-author collision is a squat attempt, never a race.
  if (versions.every((v) => v.data.authorId === obj.data.authorId &&
      rootCid(obj) < rootCid(v))) {
    genesisReplacements.set(obj, versions.map((v) => v.cid));
    return ok;
  }
  return no(reason);
}

const panelKey: V = async (obj, view) => {
  const d = obj.data;
  if (!voteKindOk(d)) return no('bad-vote-kind');
  if (d.id !== `${voteBase(d)}|${d.authorId}`) return no('entry-id-mismatch');
  const clash = await immutableClash(view, 'panel-key', d.id, obj, 'conflicting-panel-key');
  if ('reason' in clash) return clash;
  const ctx = await voteCtx(obj, view);
  if ('ok' in ctx) return ctx;
  if (!ctx.panel.pool.includes(d.authorId)) return no('not-panel', true);
  if (typeof d.blsPk !== 'string' || typeof d.pop !== 'string' || !verifyPop(d.blsPk, d.pop)) {
    return no('bad-pop');
  }
  const end = ctx.pd.endDate ? Date.parse(ctx.pd.endDate) : NaN;
  if (Number.isFinite(end) && (obj.timestamp ?? 0) > end) return no('vote-closed');
  return ok;
};

const tokenRequest: V = async (obj, view) => {
  const d = obj.data;
  if (!voteKindOk(d)) return no('bad-vote-kind');
  if (d.id !== `${voteBase(d)}|${d.voterId}|${d.panelId}`) return no('entry-id-mismatch');
  if (d.voterId !== d.authorId) return no('entry-not-self');
  const clash = await immutableClash(view, 'token-request', d.id, obj, 'conflicting-token-request');
  if ('reason' in clash) return clash;
  const ctx = await voteCtx(obj, view);
  if ('ok' in ctx) return ctx;
  if (!ctx.panel.eligible.includes(d.authorId)) return no('ineligible-voter', true);
  if (!ctx.panel.pool.includes(d.panelId)) return no('not-panel', true);
  const key = await view.head('panel-key', `${voteBase(d)}|${d.panelId}`);
  if (!key) return no('missing-panel-key', true);
  if (!validPoint(d.blinded)) return no('bad-blinded');
  const win = await inWindow(obj, view, ctx.pd);
  if (win) return win;
  // A raced poll can change the panel without removing earlier requests.
  const matches = (x: D) =>
    x.voteKind === d.voteKind && x.voteId === d.voteId && x.voterId === d.authorId;
  const reqs = view.tokenRequestHeads
    ? (await view.tokenRequestHeads(d.authorId)).filter((r) => matches(r.data))
    : await view.heads('token-request', matches);
  const ids = new Set(reqs.map((r) => r.data.id));
  if (!ids.has(d.id) && ids.size >= ctx.panel.maxRequests) return no('too-many-token-requests');
  return ok;
};

const tokenIssue: V = async (obj, view) => {
  const d = obj.data;
  if (!voteKindOk(d)) return no('bad-vote-kind');
  // Id = the request's `${voteBase}|${voterId}|${panelId}`; panelId lives on
  // the request, and authorship is checked against it below.
  if (typeof d.id !== 'string' ||
      !d.id.startsWith(`${voteBase(d)}|${d.voterId}|`)) return no('entry-id-mismatch');
  const clash = await immutableClash(view, 'token-issue', d.id, obj, 'conflicting-token-issue');
  if ('reason' in clash) return clash;
  const req = await view.head('token-request', d.id);
  if (!req) return no('missing-request', true);
  if (req.data.panelId !== d.authorId) return no('not-panel', true);
  // Light format check only: the engine does no pairing check here — the
  // voter's device verifies e(blindSig) itself before spending the token.
  if (!validPoint(d.blindSig)) return no('bad-blind-sig');
  return ok;
};

/** Shape enforced on every ballot-key-signed record: no account fields,
 *  empty clock, no merge, and the signing key IS data.ballotKey. */
const anonShape = (obj: SignedObject<D>): Verdict | null => {
  const d = obj.data;
  if (d.authorId !== undefined || d.chainSeq !== undefined) return no('anon-authored');
  if (Object.keys(obj.vectorClock ?? {}).length > 0) return no('anon-clock');
  if (d.mergeOf) return no('anon-merge');
  if (typeof d.ballotKey !== 'string' ||
      obj.publicKey?.toLowerCase() !== d.ballotKey.toLowerCase()) {
    return no('ballot-key-mismatch');
  }
  return null;
};

const anonBallot: V = async (obj, view) => {
  const shape = anonShape(obj);
  if (shape) return shape;
  const d = obj.data;
  if (!voteKindOk(d)) return no('bad-vote-kind');
  if (d.id !== `${voteBase(d)}|${d.ballotKey}`) return no('entry-id-mismatch');
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as any)) return prev as Verdict;
  const versions = await view.versions('anon-ballot', d.id);
  if (!versions.some((v) => v.cid === obj.cid) && versions.length >= 20) {
    return no('version-cap');
  }
  if (prev !== undefined) {
    const p = (prev as SignedObject<D>).data;
    if (d.ballotKey !== p.ballotKey ||
        JSON.stringify(d.signers) !== JSON.stringify(p.signers) ||
        d.aggSig !== p.aggSig) return no('ballot-immutable');
  }
  const ctx = await voteCtx(obj, view);
  if ('ok' in ctx) return ctx;
  const t = ctx.panel.t;
  // Panel-derived verdicts are retryable: the panel is derived from the
  // currently held poll version set, which legitimately flips when a
  // raced genesis undercuts the held one (canonical resolution evicts
  // the loser). A ballot that mismatches today's derivation may be
  // correct under the converged one — a terminal refusal strands it.
  if (!Array.isArray(d.signers) || d.signers.length !== t || new Set(d.signers).size !== t) {
    return no('bad-signers', true);
  }
  if (!d.signers.every((s: string) => ctx.panel.pool.includes(s))) return no('bad-signers', true);
  const pks: string[] = [];
  for (const s of d.signers) {
    const k = await view.head('panel-key', `${voteBase(d)}|${s}`);
    if (!k) return no('missing-panel-key', true);
    pks.push(k.data.blsPk);
  }
  if (typeof d.aggSig !== 'string' ||
      !verifyAggregateToken(tokenMessage(d.voteId, d.ballotKey), d.aggSig, pks)) {
    return no('bad-token', true);
  }
  // A withdrawn ballot has no sealed choice — holders/shares/keyHash are
  // not required (the token check above still binds it to the panel).
  if (d.withdrawn !== true &&
      JSON.stringify(d.holders) !== JSON.stringify(ctx.panel.shareholders)) {
    return no('bad-holders', true);
  }
  const win = await inWindow(obj, view, ctx.pd);
  if (win) return win;
  if (d.withdrawn === true) return ok;
  if (!Array.isArray(d.shares) || d.shares.length !== d.holders.length) return no('bad-shares');
  for (let i = 0; i < d.shares.length; i++) {
    const s = d.shares[i];
    if (s?.holder !== d.holders[i] || s?.x !== i + 1) return no('bad-shares');
  }
  if (typeof d.keyHash !== 'string' || !SHARE_Y.test(d.keyHash)) return no('bad-key-hash');
  if (typeof d.nonce !== 'string' || d.nonce.length !== 48 || !HEX.test(d.nonce)) {
    return no('bad-nonce');
  }
  if (typeof d.ciphertext !== 'string' || d.ciphertext.length < 32 || !HEX.test(d.ciphertext)) {
    return no('bad-ciphertext');
  }
  return ok;
};

const anonReveal: V = async (obj, view) => {
  const shape = anonShape(obj);
  if (shape) return shape;
  const d = obj.data;
  if (!voteKindOk(d)) return no('bad-vote-kind');
  if (d.id !== `${voteBase(d)}|${d.ballotCid}`) return no('entry-id-mismatch');
  const ballot = await view.getByCid(d.ballotCid);
  if (!ballot || ballot.data?.type !== 'anon-ballot' || ballot.data.ballotKey !== d.ballotKey) {
    return no('missing-ballot', true);
  }
  const parent = await view.head(d.voteKind, d.voteId);
  if (parent?.data?.anonymous !== true) return no('not-anonymous');
  const end = await effectiveEnd(view, parent!);
  if (!Number.isFinite(end)) return no('missing-end');
  if ((obj.timestamp ?? 0) <= end) return no('vote-open', true);
  // Exactly one of `key` / `sealedKey`. A plaintext key on a private
  // community's vote would hand every sync peer the ballot unlock —
  // members seal it under the community content key instead.
  const hasKey = typeof d.key === 'string';
  const sealed = d.sealedKey as
    { epoch?: unknown; nonce?: unknown; ciphertext?: unknown } | undefined;
  const hasSealed = sealed !== undefined && sealed !== null;
  if (hasKey === hasSealed) return no('bad-key');
  if (hasKey) {
    if (parent.data.communityId) {
      const community = await view.head('community', parent.data.communityId);
      if (community?.data?.visibility === 'private') {
        return no('plaintext-reveal-in-private');
      }
    }
    if (bytesToHex(sha256(hexToBytes(d.key))) !== ballot.data.keyHash) {
      return no('bad-key');
    }
  } else {
    // Non-members can't check keyHash — format checks only. A bad reveal
    // can only hurt the voter's own ballot (it is signed by the ballot key).
    if (!Number.isInteger(sealed?.epoch) || (sealed?.epoch as number) < 1 ||
        typeof sealed?.nonce !== 'string' || !/^[0-9a-f]{48}$/.test(sealed.nonce) ||
        typeof sealed?.ciphertext !== 'string' ||
        !/^[0-9a-f]+$/.test(sealed.ciphertext) || sealed.ciphertext.length < 64) {
      return no('bad-sealed-key');
    }
  }
  return ok;
};

const tallyShare: V = async (obj, view) => {
  const d = obj.data;
  if (!voteKindOk(d)) return no('bad-vote-kind');
  if (d.id !== `${voteBase(d)}|${d.authorId}`) return no('entry-id-mismatch');
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as any)) return prev as Verdict;
  const ctx = await voteCtx(obj, view);
  if ('ok' in ctx) return ctx;
  if (!ctx.panel.shareholders.includes(d.authorId)) return no('not-shareholder', true);
  const end = await effectiveEnd(view, { data: ctx.pd, cid: '', timestamp: 0 } as SignedObject<D>);
  if (!Number.isFinite(end)) return no('missing-end');
  if ((obj.timestamp ?? 0) <= end) return no('vote-open', true);
  if (!Array.isArray(d.shares) || d.shares.length > 5000) return no('bad-shares');
  for (const s of d.shares) {
    if (typeof s?.ballotCid !== 'string' ||
        !Number.isInteger(s?.x) || s.x < 1 || s.x > 255 ||
        typeof s?.y !== 'string' || !SHARE_Y.test(s.y)) return no('bad-shares');
  }
  return ok;
};

/**
 * decision-close (governance 5b/D, per-writer ids since 5d):
 * `${pollId}|close|${authorId}`, written by a member once it holds
 * every eligible response — each member may write at most one.
 * The legacy shared id `${pollId}|close` stays valid for already-
 * written records. Immutable; retryable while this device counts
 * fewer ballots than the electorate — it may simply be behind.
 */
const decisionClose: V = async (obj, view) => {
  const d = obj.data;
  if (d.id !== `${d.pollId}|close` &&
      d.id !== `${d.pollId}|close|${d.authorId}`) return no('entry-id-mismatch');
  const clash = await immutableClash(view, 'decision-close', d.id, obj, 'conflicting-decision-close');
  if ('reason' in clash) return clash;
  const poll = await view.head('poll', d.pollId);
  if (!poll) return no('missing-poll', true);
  const pd = poll.data;
  const start = pd.startDate ? Date.parse(pd.startDate) : NaN;
  if (Number.isFinite(start) && (obj.timestamp ?? 0) < start) return no('before-open');
  if (pd.ruleSnapshot?.closeWhenAllResponded === false) return no('early-close-off');
  if (!(await isMember(view, pd.communityId, d.authorId))) return no('not-member', true);
  if (!Array.isArray(d.ballotCids) ||
      JSON.stringify(d.ballotCids) !== JSON.stringify([...d.ballotCids].sort())) {
    return no('unsorted');
  }
  const eligible = pd.eligibleVoterIds?.length ?? 0;
  if (eligible < 1) return no('bad-electorate', true);
  // The verdict comes from the record's own content — never from the
  // counted heads THIS node happens to hold: a node that ingested a
  // later re-vote must still accept the close the others wrote.
  const seen = new Set<string>();
  for (const cid of d.ballotCids) {
    const rec = await view.getByCid(cid);
    if (!rec) return no('missing-ballot', true); // may not have reached this device yet
    const bd = rec.data;
    if (bd?.type !== 'anon-ballot' || bd.voteKind !== 'poll' || bd.voteId !== d.pollId) {
      return no('bad-ballot');
    }
    if (seen.has(bd.id)) return no('duplicate-ballot');
    seen.add(bd.id);
    if ((rec.timestamp ?? 0) > (obj.timestamp ?? 0)) return no('late-ballot');
  }
  if (d.ballotCids.length !== eligible) return no('ballots-incomplete');
  return ok;
};

/**
 * tally-seal (governance 5b/E): `${voteKind}:${voteId}|seal|${authorId}`
 * — each panel shareholder lists the valid ballots it held at the
 * effective close. Any timestamp at or after the end is accepted: the
 * lateness bound lives in the tally (only seals within 24 h of the
 * first seal count), not in validation — a panel that was all offline
 * at the close must still be able to count the vote later.
 */
const tallySeal: V = async (obj, view) => {
  const d = obj.data;
  if (!voteKindOk(d)) return no('bad-vote-kind');
  if (d.id !== `${voteBase(d)}|seal|${d.authorId}`) return no('entry-id-mismatch');
  const clash = await immutableClash(view, 'tally-seal', d.id, obj, 'conflicting-tally-seal');
  if ('reason' in clash) return clash;
  const ctx = await voteCtx(obj, view);
  if ('ok' in ctx) return ctx;
  if (ctx.pd.finality !== 'sealed') return no('not-sealed');
  if (!ctx.panel.shareholders.includes(d.authorId)) return no('not-shareholder', true);
  const end = await effectiveEnd(view, { data: ctx.pd, cid: '', timestamp: 0 } as SignedObject<D>);
  if (!Number.isFinite(end)) return no('missing-end');
  const t = obj.timestamp ?? 0;
  if (t < end) return no('outside-seal-window', true);
  if (!Array.isArray(d.ballotCids) ||
      JSON.stringify(d.ballotCids) !== JSON.stringify([...d.ballotCids].sort())) {
    return no('unsorted');
  }
  for (const cid of d.ballotCids) {
    const rec = await view.getByCid(cid);
    if (!rec) return no('missing-ballot', true); // may not have reached this device yet
    const bd = rec.data;
    if (bd?.type !== 'anon-ballot' || bd.voteKind !== d.voteKind || bd.voteId !== d.voteId) {
      return no('bad-ballot');
    }
    // The listed version itself decides — a node holding a later
    // re-vote head must reach the same verdict as one holding only
    // this version.
    if (bd.withdrawn === true) return no('withdrawn-ballot');
    if ((rec.timestamp ?? 0) > end) return no('late-ballot');
  }
  return ok;
};

/**
 * argument (5b/H): `${pollId}|${side}` — the proposal author's case for
 * the proposal on a deciding poll. On a role-removal poll the holder's
 * side is 'reply' (5d); objection votes show the revealed objection
 * notes, so 'against' stays refused.
 */
const argument: V = async (obj, view) => {
  const d = obj.data;
  if (d.id !== `${d.pollId}|${d.side}`) return no('entry-id-mismatch');
  if (d.side === 'against') return no('side-reserved');
  const clash = await immutableClash(view, 'argument', d.id, obj, 'conflicting-argument');
  if ('reason' in clash) return clash;
  const poll = await view.head('poll', d.pollId);
  if (!poll) return no('missing-poll', true);
  const proposal = poll.data.proposalId
    ? await view.head('proposal', poll.data.proposalId) : undefined;
  if (!proposal) return no('missing-proposal', true);
  const stage = stageOfPollId(poll.data.proposalId ?? '', d.pollId)?.stage;
  if (stage === 'removal') {
    // 5d: the removal proposer argues 'for'; the holder replies once
    // with an equal-length answer on the same vote page.
    if (d.side === 'for') {
      if (d.authorId !== proposal.data.authorId) return no('not-author');
    } else if (d.side === 'reply') {
      if (d.authorId !== proposal.data.removal?.holderId) return no('not-holder', true);
    } else return no('bad-side');
    const rulesR = await effectiveRules(view, poll.data.communityId, obj.timestamp);
    const maxR = (poll.data.ruleSnapshot?.argumentMaxChars as number | undefined)
      ?? rulesR.argumentMaxChars;
    if (typeof d.text !== 'string' || !d.text.trim() || d.text.length > maxR) {
      return no('too-long');
    }
    return ok;
  }
  if (d.side === 'reply') return no('side-reserved');
  const isChoice = stage === 'choice';
  if (isChoice) {
    // 5c/F: one argument per ballot option, keyed by option id — the
    // author for fixed options, the alternative's writer for its
    // option; Neither gets none.
    if (d.side === `${d.pollId}|neither`) return no('bad-side');
    if (d.side.startsWith(`${d.pollId}|opt`)) {
      if (d.authorId !== proposal.data.authorId) return no('not-author');
    } else {
      const alt = await view.head('alternative', d.side);
      if (!alt || alt.data.proposalId !== proposal.data.id) return no('bad-side');
      const rules0 = await effectiveRules(view, proposal.data.communityId, obj.timestamp);
      const cutoff = await suggestionCutoffMs(view, proposal.data.id, rules0, obj.timestamp);
      if (cutoff === undefined ||
          !(await countedAlternatives(view, proposal.data.id, cutoff))
            .some((a) => a.data.id === d.side)) {
        return no('bad-side');
      }
      if (d.authorId !== alt.data.authorId) return no('not-author');
    }
  } else {
    if (d.side !== 'for') return no('bad-side');
    if (d.authorId !== proposal.data.authorId) return no('not-author');
  }
  const rules = await effectiveRules(view, poll.data.communityId, obj.timestamp);
  const max = (poll.data.ruleSnapshot?.argumentMaxChars as number | undefined)
    ?? rules.argumentMaxChars;
  if (typeof d.text !== 'string' || !d.text.trim() || d.text.length > max) {
    return no('too-long');
  }
  return ok;
};

/**
 * suggestion (5c/B): a member (not the author) proposes replacement
 * text while the proposal text can still change and before the stage
 * cutoff. Random id, immutable.
 */
const suggestion: V = async (obj, view) => {
  const d = obj.data;
  const clash = await immutableClash(view, 'suggestion', d.id, obj, 'conflicting-suggestion');
  if ('reason' in clash) return clash;
  const proposal = await view.head('proposal', d.proposalId);
  if (!proposal) return no('missing-proposal', true);
  const pd = proposal.data;
  if (pd.ruleChange || pd.linksChange || typeof pd.communityId !== 'string') return no('bad-proposal');
  const rules = await effectiveRules(view, pd.communityId, obj.timestamp);
  if (rules.decisionMethod === 'classic') return no('bad-stage');
  if (!(await isMember(view, pd.communityId, d.authorId))) return no('not-member', true);
  if (d.authorId === pd.authorId) return no('author-suggestion');
  if (!str(d.body, 1, 20000)) return no('bad-body');
  if (d.title !== undefined && !str(d.title, 1, 200)) return no('bad-title');
  if (d.note !== undefined && !str(d.note, 1, rules.argumentMaxChars)) return no('bad-note');
  const cutoff = await suggestionCutoffMs(view, d.proposalId, rules, obj.timestamp ?? 0);
  if (cutoff !== undefined && (obj.timestamp ?? 0) > cutoff) return no('past-cutoff', true);
  const open = await textChangeable(view, d.proposalId, obj.timestamp ?? 0, rules);
  if (open === 'unknown') return no('round-unresolved', true);
  if (!open) return no('frozen');
  return ok;
};

/**
 * suggestion-response (5c/B): `${suggestionId}|response` — the proposal
 * author accepts or declines, once.
 */
const suggestionResponse: V = async (obj, view) => {
  const d = obj.data;
  if (d.id !== `${d.suggestionId}|response`) return no('entry-id-mismatch');
  const clash = await immutableClash(view, 'suggestion-response', d.id, obj, 'conflicting-response');
  if ('reason' in clash) return clash;
  const sug = await view.head('suggestion', d.suggestionId);
  if (!sug) return no('missing-suggestion', true);
  const proposal = await view.head('proposal', sug.data.proposalId);
  if (!proposal) return no('missing-proposal', true);
  if (d.authorId !== proposal.data.authorId) return no('not-author');
  // An answer stamped after the 48 h implicit decline never counts —
  // otherwise its arrival order would decide alternatives' validity.
  if ((obj.timestamp ?? 0) > (sug.timestamp ?? 0) + SUGGESTION_DECLINE_MS) {
    return no('response-late');
  }
  if (typeof d.accepted !== 'boolean') return no('bad-accepted');
  if (d.reason !== undefined &&
      !str(d.reason, 1, (await effectiveRules(view, proposal.data.communityId, obj.timestamp)).argumentMaxChars)) {
    return no('bad-reason');
  }
  return ok;
};

/**
 * alternative (5c/C): `${suggestionId}|alternative` — a member (not the
 * author) puts a declined suggestion forward as a ranked option.
 */
const alternative: V = async (obj, view) => {
  const d = obj.data;
  if (d.id !== `${d.suggestionId}|alternative`) return no('entry-id-mismatch');
  const clash = await immutableClash(view, 'alternative', d.id, obj, 'conflicting-alternative');
  if ('reason' in clash) return clash;
  const sug = await view.head('suggestion', d.suggestionId);
  if (!sug) return no('missing-suggestion', true);
  if (d.proposalId !== sug.data.proposalId) return no('proposal-mismatch');
  const proposal = await view.head('proposal', d.proposalId);
  if (!proposal) return no('missing-proposal', true);
  const rules = await effectiveRules(view, proposal.data.communityId, obj.timestamp);
  if (!(await isMember(view, proposal.data.communityId, d.authorId))) return no('not-member', true);
  if (d.authorId === proposal.data.authorId) return no('author-alternative');
  const t = obj.timestamp ?? 0;
  // A response only counts when stamped inside the 48 h window — a
  // late accept is invalid and must not block an in-gap alternative.
  const res = await view.head('suggestion-response', `${d.suggestionId}|response`);
  const timely = res !== undefined &&
    (res.timestamp ?? 0) <= (sug.timestamp ?? 0) + SUGGESTION_DECLINE_MS;
  if (timely && res.data.accepted === true) return no('not-declined');
  if (!timely && t < (sug.timestamp ?? 0) + SUGGESTION_DECLINE_MS) {
    return no('awaiting-response', true); // the 48 h decline has not run out here
  }
  const cutoff = await suggestionCutoffMs(view, d.proposalId, rules, t);
  if (cutoff === undefined) return no('missing-cutoff', true);
  if (t > cutoff) return no('past-cutoff', true);
  return ok;
};

/**
 * challenge (5b/I): `${proposalId}|challenge` — within
 * challengeWindowDays of the outcome's close, on adopted or
 * not-adopted outcomes only, never after a confirmed one.
 */
const challenge: V = async (obj, view) => {
  const d = obj.data;
  if (d.id !== `${d.proposalId}|challenge`) return no('entry-id-mismatch');
  const clash = await immutableClash(view, 'challenge', d.id, obj, 'conflicting-challenge');
  if ('reason' in clash) return clash;
  const proposal = await view.head('proposal', d.proposalId);
  if (!proposal) return no('missing-proposal', true);
  if (!(await isMember(view, proposal.data.communityId, d.authorId))) return no('not-member', true);
  const outcome = await proposalOutcome(view, d.proposalId, obj.timestamp);
  if (!outcome) return no('missing-outcome', true);
  if (outcome.state === 'responding' || outcome.state === 'objection-vote' ||
      outcome.state === 'voting') {
    return no('not-decided', true); // this device may not hold the close yet
  }
  if (outcome.state === 'confirmed' || outcome.state === 'overturned' ||
      outcome.state === 'kept-after-review' || outcome.state === 'challenged') {
    return no('already-final');
  }
  const rules = await effectiveRules(view, proposal.data.communityId, obj.timestamp);
  const window = rules.challengeWindowDays * DAY;
  if (window <= 0) return no('challenge-off');
  if (!outcome.closedAt) return no('missing-close');
  if ((obj.timestamp ?? 0) > outcome.closedAt + window) return no('challenge-window-closed');
  if (typeof d.reason !== 'string' || !d.reason.trim() ||
      d.reason.length > rules.argumentMaxChars) return no('bad-reason');
  return ok;
};

/**
 * challenge-support (5b/I): `${challengeId}|${authorId}` — members add
 * their name until ceil(members x challengeSupporters/100) supporters;
 * 0 means the challenger alone suffices (no supports needed).
 */
const challengeSupport: V = async (obj, view) => {
  const d = obj.data;
  if (d.id !== `${d.challengeId}|${d.authorId}`) return no('entry-id-mismatch');
  const clash = await immutableClash(view, 'challenge-support', d.id, obj, 'conflicting-challenge-support');
  if ('reason' in clash) return clash;
  const ch = await view.head('challenge', d.challengeId);
  if (!ch) return no('missing-challenge', true);
  const proposal = await view.head('proposal', ch.data.proposalId);
  if (!proposal) return no('missing-proposal', true);
  const communityId = proposal.data.communityId;
  const rules = await effectiveRules(view, communityId, obj.timestamp);
  if (!(await isMember(view, communityId, d.authorId))) return no('not-member', true);
  const members = await membersOf(view, communityId, obj.timestamp);
  const need = Math.ceil(members.size * Math.max(0, rules.challengeSupporters) / 100);
  const supports = await view.heads('challenge-support', (x) => x.challengeId === d.challengeId);
  if (supports.length >= need) return no('support-complete');
  return ok;
};

/**
 * follow-through (5b/J): `${proposalId}|follow`, versioned — the
 * proposal author names the responsible member ('proposed'); only that
 * member may then update the status (accept → not-started → under-way
 * → done).
 */
const followThrough: V = async (obj, view) => {
  const d = obj.data;
  if (d.id !== `${d.proposalId}|follow`) return no('entry-id-mismatch');
  const proposal = await view.head('proposal', d.proposalId);
  if (!proposal) return no('missing-proposal', true);
  if (!['proposed', 'not-started', 'under-way', 'done'].includes(d.status)) {
    return no('bad-status');
  }
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as Verdict)) return prev as Verdict;
  if (prev === undefined) {
    if (d.authorId !== proposal.data.authorId) return no('not-author');
    if (d.status !== 'proposed') return no('bad-initial-status');
    if (typeof d.responsibleId !== 'string' ||
        !(await isMember(view, proposal.data.communityId, d.responsibleId))) {
      return no('bad-responsible');
    }
  } else {
    const p = (prev as SignedObject<D>).data;
    if (d.responsibleId !== p.responsibleId) return no('responsible-immutable');
    if (d.authorId !== p.responsibleId) return no('not-responsible');
  }
  return ok;
};

/**
 * poll-key (ADR 046) — the account's per-person poll public key plus the
 * wraps that carry its secret to the account's current devices. id
 * `poll-key|{accountId}`, one root per account (id-exists), versioned
 * for re-wrap only: pubKey is immutable across versions and must not be
 * registered by another account. Wraps are shape-checked — the secret
 * inside is opaque to the validator by design.
 */
const pollKey: V = async (obj, view) => {
  const d = obj.data;
  if (d.id !== `poll-key|${d.authorId}`) return no('not-self');
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as any)) return prev as Verdict;
  if (!isCanonicalPointHex(d.pubKey)) return no('bad-pubkey');
  try {
    secp256k1.ProjectivePoint.fromHex(d.pubKey).assertValidity();
  } catch {
    return no('bad-pubkey');
  }
  const pk = d.pubKey.toLowerCase();
  if (prev !== undefined && (prev as SignedObject<D>).data.pubKey?.toLowerCase() !== pk) {
    return no('poll-key-immutable');
  }
  const clash = (await view.heads('poll-key', (x) => typeof x?.pubKey === 'string' && x.pubKey.toLowerCase() === pk))
    .some((h) => h.data?.authorId !== d.authorId);
  if (clash) return no('poll-key-reused');
  if (!Array.isArray(d.wraps) || d.wraps.length < 1) return no('bad-wraps');
  for (const w of d.wraps) {
    if (w?.accountId !== d.authorId ||
        typeof w?.ephPub !== 'string' || !HEX.test(w.ephPub) ||
        typeof w?.wrapNonce !== 'string' || w.wrapNonce.length !== 48 || !HEX.test(w.wrapNonce) ||
        typeof w?.wrappedKey !== 'string' || !HEX.test(w.wrappedKey)) {
      return no('bad-wraps');
    }
  }
  return ok;
};

/**
 * gpoll-answer (ADR 046) — a built-in-poll answer, signed by a fresh
 * one-time ballotKey; immutable, skips account authorship, never merges.
 * A signed `data.seq` (1..GPOLL_CHANGE_MAX) orders and caps re-answers
 * without trusting any clock. Validation order: shape → catalogue →
 * choice → seq → ring shape → superseded → held ring keys → LSAG.
 * 'superseded' is terminal and runs before ringVerify so replays and
 * low-seq floods never cost a verification. Account removal is not
 * checked against ring members (disclosed in the spec).
 */
const gpollAnswer: V = async (obj, view) => {
  const shape = anonShape(obj);
  if (shape) return shape;
  const d = obj.data;
  if (d.id !== `gpoll-answer|${d.pollId}|${d.tag}|${d.ballotKey}`) return no('entry-id-mismatch');
  // ADR 077: results start again in 0.1.6 — earlier answers never count.
  if (isPreResetAnswer(obj)) return no('gpoll-reset');
  // Retired polls stay valid here: older versions still answer them.
  const poll = gpollInCatalogue(d.pollId);
  if (!poll) return no('unknown-poll');
  if (!validChoice(poll, d.choice)) return no('bad-choice');
  if (gpollAnswerSeq(d) === undefined) return no('bad-seq');
  if (!Array.isArray(d.ring) || d.ring.length < 2 || d.ring.length > GPOLL_RING_MAX ||
      !d.ring.every(isCanonicalPointHex)) {
    return no('bad-ring');
  }
  const sorted = [...(d.ring as string[])].sort();
  if ((d.ring as string[]).some((k: string, i: number) => k !== sorted[i]) ||
      new Set(d.ring).size !== d.ring.length) {
    return no('bad-ring');
  }
  // A held answer for the same (poll, tag) at this seq or newer already
  // won — this replay/older answer can never count, so refuse it before
  // spending a ring verify. Terminal: it is not retried and not parked.
  if (await gpollAnswerSuperseded(view, d, obj.cid)) return no('superseded');
  for (const key of d.ring as string[]) {
    const holders = await view.heads('poll-key', (x) => x?.pubKey === key);
    if (!holders.length) return no('missing-ring-key', true);
    // ADR 077: a ring after the restart must not include a removed
    // test account's key.
    if (holders.some((h) => REMOVED_ACCOUNTS.has(h.data?.authorId))) return no('removed-ring-key');
  }
  // Canonical tag up front (defense in depth — ringVerify enforces it too).
  if (!isCanonicalPointHex(d.tag)) return no('bad-ring-sig');
  if (!ringVerify({
    pollId: d.pollId, choice: d.choice, ring: d.ring,
    tag: d.tag, ballotKey: d.ballotKey, ringSig: d.ringSig,
  })) {
    return no('bad-ring-sig');
  }
  return ok;
};

/**
 * ADR 076 duty key: `duty-key|<deviceAddress>` binds a per-device duty
 * keypair to its device. Signed by the bound device itself — never by
 * another device of the account, and never by a duty key (duty-key is
 * not a DUTY_TYPE). Versioned: a newer version replaces the binding;
 * the engine keeps every bound duty address valid so records signed
 * before a rotation still authorize.
 */
const dutyKey: V = async (obj, view) => {
  const d = obj.data;
  if (typeof d.deviceAddress !== 'string' ||
      d.id !== `duty-key|${d.deviceAddress}`) return no('entry-id-mismatch');
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as any)) return prev as Verdict;
  if (obj.publicKey?.toLowerCase() !== d.deviceAddress.toLowerCase()) {
    return no('not-device');
  }
  if (typeof d.dutyAddress !== 'string' || !/^0x[0-9a-f]{40}$/.test(d.dutyAddress) ||
      typeof d.dutyPubKey !== 'string') {
    return no('bad-duty-key');
  }
  try {
    if (pubKeyToAddress(d.dutyPubKey) !== d.dutyAddress.toLowerCase()) {
      return no('bad-duty-key');
    }
  } catch {
    return no('bad-duty-key');
  }
  // A duty key must never be a device key of the same account — that
  // would be a device key wearing a narrower name, not a scoped duty key.
  try {
    const st = await view.sigchain(d.authorId);
    if (st?.devices?.[d.dutyAddress.toLowerCase()]) return no('duty-is-device');
  } catch { /* sigchain unavailable — authorship checks it again */ }
  return ok;
};

/** Record types a bound duty key may author (ADR 076). For 'poll' the
 *  record must be a deterministic governance stage poll — checked
 *  again inside the poll validator. */
export const DUTY_TYPES: ReadonlySet<string> = new Set([
  'panel-key', 'token-issue', 'tally-seal', 'tally-share',
  'decision-close', 'poll',
]);

/** Is `d` inside duty-key scope (a DUTY_TYPE; polls only stage polls)? */
export function dutyTypeAllowed(d: D): boolean {
  if (!DUTY_TYPES.has(d.type)) return false;
  if (d.type === 'poll') {
    if (d.stage === undefined || typeof d.proposalId !== 'string') return false;
    const info = stageOfPollId(d.proposalId, d.id);
    if (!info || info.stage !== d.stage) return false;
  }
  return true;
}

/** T-019: the sealed records that are protocol plumbing, i.e. what a
 *  duty-marked private-envelope may carry. Everything a bound duty key
 *  may author (DUTY_TYPES, stage polls only), plus the voter's own token
 *  request. Members refuse a duty-marked envelope holding anything else,
 *  so the marker cannot be used to dodge the user rate limit. */
export function isDutyPayload(d: D): boolean {
  if (!d || typeof d !== 'object') return false;
  return d.type === 'token-request' || dutyTypeAllowed(d);
}

/* ------------------------------------------------------------------ */
/* Governance 5d — roles records (governance.md 6.2). All derivations  */
/* come from governance/roles.ts so every device agrees.               */
/* ------------------------------------------------------------------ */

/** Load the roles module lazily — it sits above records in the import
 *  graph (it pulls views and voting), so a static import would cycle.
 *  `require` (not `import()`): the vendored copy runs under Metro/Jest,
 *  where dynamic import is unsupported — views.ts does the same for
 *  ../voting/anon. */
const rolesMod = () =>
  Promise.resolve(
    require('../governance/roles') as typeof import('../governance/roles'),
  );

/** A power granted to a role gates the matching action (5.8): only
 *  current holders may act. Nothing granted → behaves as today. */
async function powerGate(
  view: ReplicaView, communityId: string, authorId: string,
  power: 'admit' | 'profile' | 'documents' | 'submit' | 'pin' | 'open-selection',
  at?: number,
): Promise<Verdict | null> {
  const roles = await rolesMod();
  if (!(await roles.powerGranted(view, communityId, power, at))) return null;
  if (await roles.holdsPower(view, communityId, authorId, power, at)) return null;
  return no('power-not-held');
}

/** role-volunteer: `${roleId}|vol|${authorId}` — versioned; a member
 *  joins or leaves the volunteers pool for a lot/election draw. */
const roleVolunteer: V = async (obj, view) => {
  const d = obj.data;
  const roles = await rolesMod();
  const roleId = d.roleId;
  if (typeof roleId !== 'string' ||
      d.id !== `${roleId}|vol|${d.authorId}`) return no('entry-id-mismatch');
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as Verdict)) return prev as Verdict;
  const communityId = roleId.split('|')[0]
    ? (await view.head('proposal', roleId.split('|')[0]))?.data?.communityId
    : undefined;
  if (!communityId) return no('missing-proposal', true);
  const def = (await roles.rolesOf(view, communityId, obj.timestamp))
    .find((r) => r.roleId === roleId);
  if (!def) return no('missing-role', true);
  if (def.pool !== 'volunteers') return no('pool-is-all');
  if (!(await isMember(view, communityId, d.authorId))) return no('not-member', true);
  if (typeof d.volunteering !== 'boolean') return no('bad-volunteering');
  return ok;
};

/** draw-response: `${roleId}|t${term}|s${seat}|${authorId}` — the drawn
 *  member accepts or refuses one selection (seat 0 = scheduled, 1..n =
 *  vacancy fills in opening order). The member must be the current
 *  candidate in that selection; a response before their turn's records
 *  resolve stays retryable so arrival order never decides it. */
const drawResponse: V = async (obj, view) => {
  const d = obj.data;
  if (typeof d.roleId !== 'string' || !Number.isInteger(d.term) ||
      !Number.isInteger(d.seat) || (d.seat as number) < 0 ||
      d.id !== `${d.roleId}|t${d.term}|s${d.seat}|${d.authorId}`) {
    return no('entry-id-mismatch');
  }
  const clash = await immutableClash(view, 'draw-response', d.id, obj, 'conflicting-draw-response');
  if ('reason' in clash) return clash;
  if (typeof d.accepted !== 'boolean') return no('bad-accepted');
  const roles = await rolesMod();
  const terms = await roles.roleTerms(view, d.roleId, obj.timestamp);
  const term = terms.find((t) => t.term === d.term);
  if (!term) return no('missing-term', true);
  const sel = term.selections[d.seat as number];
  // The vacancy selection may not be visible to this replica yet.
  if (!sel) return no('missing-selection', true);
  const c = sel.candidates.find((x) => x.accountId === d.authorId);
  if (!c) return no('not-drawn');
  if (c.state === 'asked') return ok;
  if (c.state === 'waiting') return no('not-your-turn', true);
  return no('not-drawn');
};

/** resignation: `${roleId}|${term}|${authorId}` — a current holder
 *  steps down; the seat becomes vacant. */
const resignation: V = async (obj, view) => {
  const d = obj.data;
  if (typeof d.roleId !== 'string' || !Number.isInteger(d.term) ||
      d.id !== `${d.roleId}|${d.term}|${d.authorId}`) return no('entry-id-mismatch');
  const clash = await immutableClash(view, 'resignation', d.id, obj, 'conflicting-resignation');
  if ('reason' in clash) return clash;
  const roles = await rolesMod();
  const terms = await roles.roleTerms(view, d.roleId, obj.timestamp);
  const holder = terms.find((t) => t.term === d.term)
    ?.holders.some((h) => h.accountId === d.authorId);
  if (!holder) return no('not-holder', true);
  return ok;
};

/** role-report: `${roleId}|${authorId}` — versioned; a mandate role's
 *  current holder posts accountability reports (5.9). */
const roleReport: V = async (obj, view) => {
  const d = obj.data;
  if (typeof d.roleId !== 'string' ||
      d.id !== `${d.roleId}|${d.authorId}`) return no('entry-id-mismatch');
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as Verdict)) return prev as Verdict;
  const roles = await rolesMod();
  const terms = await roles.roleTerms(view, d.roleId, obj.timestamp);
  const current = terms[terms.length - 1];
  if (!current?.holders.some((h) => h.accountId === d.authorId)) return no('not-holder', true);
  const communityId = (await view.head('proposal', d.roleId.split('|')[0]))?.data?.communityId;
  if (!communityId) return no('missing-proposal', true);
  const rules = await effectiveRules(view, communityId, obj.timestamp);
  if (!str(d.text, 1, rules.argumentMaxChars)) return no('too-long');
  return ok;
};

/** Shared check: does this (roleId, term) sit inside a nominations
 *  window (first or reopened) at `at`? */
async function nominationsOpen(
  view: ReplicaView, roleId: string, term: number, at: number,
): Promise<'open' | 'before' | 'closed' | 'missing'> {
  const roles = await rolesMod();
  const terms = await roles.roleTerms(view, roleId, at);
  const t = terms.find((x) => x.term === term);
  if (!t) return 'missing';
  const sel = t.selections.find((s) => s.kind === 'scheduled');
  if (!sel) return 'missing';
  if (sel.phase === 'nominations' || sel.phase === 'nominations-reopen') return 'open';
  if ((sel.openAt ?? 0) > at) return 'before';
  return 'closed';
}

/** nomination: `${roleId}|t${term}|${nomineeId}` — a member nominates
 *  (self allowed) while nominations are open; nominee must be a member. */
const nomination: V = async (obj, view) => {
  const d = obj.data;
  if (typeof d.roleId !== 'string' || !Number.isInteger(d.term) ||
      typeof d.nomineeId !== 'string' ||
      d.id !== `${d.roleId}|t${d.term}|${d.nomineeId}`) return no('entry-id-mismatch');
  const clash = await immutableClash(view, 'nomination', d.id, obj, 'conflicting-nomination');
  if ('reason' in clash) return clash;
  const communityId = (await view.head('proposal', d.roleId.split('|')[0]))?.data?.communityId;
  if (!communityId) return no('missing-proposal', true);
  if (!(await isMember(view, communityId, d.authorId))) return no('not-member', true);
  if (!(await isMember(view, communityId, d.nomineeId))) return no('nominee-not-member', true);
  const window = await nominationsOpen(view, d.roleId, d.term, obj.timestamp ?? 0);
  if (window === 'missing') return no('missing-term', true);
  if (window === 'before') return no('nominations-closed', true);
  if (window === 'closed') return no('nominations-closed');
  return ok;
};

/** nomination-response: `${roleId}|t${term}|${nomineeId}|response` —
 *  the nominee accepts or declines, once. */
const nominationResponse: V = async (obj, view) => {
  const d = obj.data;
  if (typeof d.roleId !== 'string' || !Number.isInteger(d.term) ||
      typeof d.nomineeId !== 'string' ||
      d.id !== `${d.roleId}|t${d.term}|${d.nomineeId}|response`) return no('entry-id-mismatch');
  const clash = await immutableClash(view, 'nomination-response', d.id, obj, 'conflicting-response');
  if ('reason' in clash) return clash;
  const nom = await view.head('nomination', `${d.roleId}|t${d.term}|${d.nomineeId}`);
  if (!nom) return no('missing-nomination', true);
  if (d.authorId !== d.nomineeId) return no('not-nominee');
  if (typeof d.accepted !== 'boolean') return no('bad-accepted');
  return ok;
};

/** candidate-statement: `${roleId}|t${term}|${authorId}` — versioned;
 *  an accepted nominee's statement, <= argumentMaxChars (D10). */
const candidateStatement: V = async (obj, view) => {
  const d = obj.data;
  if (typeof d.roleId !== 'string' || !Number.isInteger(d.term) ||
      d.id !== `${d.roleId}|t${d.term}|${d.authorId}`) return no('entry-id-mismatch');
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as Verdict)) return prev as Verdict;
  const roles = await rolesMod();
  const nominees = await roles.acceptedNominees(view, d.roleId, d.term, obj.timestamp);
  if (!nominees.includes(d.authorId)) return no('not-candidate', true);
  const communityId = (await view.head('proposal', d.roleId.split('|')[0]))?.data?.communityId;
  if (!communityId) return no('missing-proposal', true);
  const rules = await effectiveRules(view, communityId, obj.timestamp);
  if (!str(d.text, 1, rules.argumentMaxChars)) return no('too-long');
  return ok;
};

/** candidate-question: `${roleId}|t${term}|q|${seq}|${authorId}` — any
 *  member asks during the election window; seq distinguishes asks. */
const candidateQuestion: V = async (obj, view) => {
  const d = obj.data;
  if (typeof d.roleId !== 'string' || !Number.isInteger(d.term) ||
      !Number.isInteger(d.seq) || d.seq < 0 ||
      d.id !== `${d.roleId}|t${d.term}|q|${d.seq}|${d.authorId}`) return no('entry-id-mismatch');
  const clash = await immutableClash(view, 'candidate-question', d.id, obj, 'conflicting-question');
  if ('reason' in clash) return clash;
  const communityId = (await view.head('proposal', d.roleId.split('|')[0]))?.data?.communityId;
  if (!communityId) return no('missing-proposal', true);
  if (!(await isMember(view, communityId, d.authorId))) return no('not-member', true);
  const rules = await effectiveRules(view, communityId, obj.timestamp);
  if (!str(d.text, 1, rules.argumentMaxChars)) return no('too-long');
  const poll = await view.head('poll', `${d.roleId}|t${d.term}|election`);
  if (!poll) return no('missing-election', true);
  if (poll.data.endDate && (obj.timestamp ?? 0) > Date.parse(poll.data.endDate)) {
    return no('election-closed');
  }
  return ok;
};

/** candidate-answer: `${questionId}|a|${nomineeId}` — each candidate
 *  may answer once (D10: every candidate can answer). */
const candidateAnswer: V = async (obj, view) => {
  const d = obj.data;
  if (typeof d.questionId !== 'string' ||
      d.id !== `${d.questionId}|a|${d.authorId}`) return no('entry-id-mismatch');
  const clash = await immutableClash(view, 'candidate-answer', d.id, obj, 'conflicting-answer');
  if ('reason' in clash) return clash;
  const q = await view.head('candidate-question', d.questionId);
  if (!q) return no('missing-question', true);
  const roles = await rolesMod();
  const nominees = await roles.acceptedNominees(view, q.data.roleId, q.data.term, obj.timestamp);
  if (!nominees.includes(d.authorId)) return no('not-candidate');
  const communityId = (await view.head('proposal', q.data.roleId.split('|')[0]))?.data?.communityId;
  if (!communityId) return no('missing-proposal', true);
  const rules = await effectiveRules(view, communityId, obj.timestamp);
  if (!str(d.text, 1, rules.argumentMaxChars)) return no('too-long');
  return ok;
};

/** pin: `${communityId}|pin|${targetCid}` — versioned; a holder of the
 *  'pin' power pins/unpins a feed item; at most 3 active (5.8). */
const pin: V = async (obj, view) => {
  const d = obj.data;
  if (typeof d.communityId !== 'string' || typeof d.targetCid !== 'string' ||
      d.id !== `${d.communityId}|pin|${d.targetCid}`) return no('entry-id-mismatch');
  const prev = await checkVersion(obj, view);
  if (prev && 'reason' in (prev as Verdict)) return prev as Verdict;
  if (typeof d.pinned !== 'boolean') return no('bad-pinned');
  // Powers 5 and 6 only exist when granted — an ungranted 'pin' is not
  // "as today", it simply does not exist. powerGate's null covers both
  // "not granted" and "granted and held", so check the grant first.
  const roles = await rolesMod();
  if (!(await roles.powerGranted(view, d.communityId, 'pin', obj.timestamp))) {
    return no('power-not-granted');
  }
  const gate = await powerGate(view, d.communityId, d.authorId, 'pin', obj.timestamp);
  if (gate) return gate;
  if (d.pinned === true) {
    const active = (await view.heads('pin', (x) =>
      x.communityId === d.communityId && x.pinned === true && x.id !== d.id))
      .filter((p) => (p.timestamp ?? 0) <= (obj.timestamp ?? 0));
    if (active.length >= 3) return no('pin-limit');
  }
  return ok;
};

/** selection-open: `${roleId}|so|${seq}|${authorId}` — a holder of the
 *  'open-selection' power opens a selection outside the schedule. */
const selectionOpen: V = async (obj, view) => {
  const d = obj.data;
  if (typeof d.roleId !== 'string' || !Number.isInteger(d.seq) || d.seq < 0 ||
      d.id !== `${d.roleId}|so|${d.seq}|${d.authorId}`) return no('entry-id-mismatch');
  const clash = await immutableClash(view, 'selection-open', d.id, obj, 'conflicting-selection-open');
  if ('reason' in clash) return clash;
  const communityId = (await view.head('proposal', d.roleId.split('|')[0]))?.data?.communityId;
  if (!communityId) return no('missing-proposal', true);
  const roles = await rolesMod();
  if (!(await roles.powerGranted(view, communityId, 'open-selection', obj.timestamp))) {
    return no('power-not-granted');
  }
  const gate = await powerGate(view, communityId, d.authorId, 'open-selection', obj.timestamp);
  if (gate) return gate;
  return ok;
};

export const validators: Record<string, V> = {
  profile,
  community,
  membership,
  invite,
  proposal,
  collaboration,
  second,
  proposalVersion,
  proposalSignature,
  'proposal-attachment': proposalAttachment,
  poll,
  ballot,
  election,
  candidacy,
  'candidacy-approval': candidacyApproval,
  'election-ballot': electionBallot,
  comment,
  like,
  share,
  report,
  'account-review': accountReview,
  'account-review-response': accountReviewEntry('response'),
  'account-review-ballot': accountReviewEntry('ballot'),
  'account-appeal': accountReviewEntry('appeal'),
  'account-removal': accountRemoval,
  document: communityDoc('document'),
  event: communityDoc('event'),
  institution,
  submission,
  'submission-vote': submissionEntry('vote'),
  'submission-second': submissionEntry('second'),
  tag,
  'node-note': nodeNote,
  'community-log-entry': communityLogEntry,
  'log-checkpoint': logCheckpoint,
  'community-key': communityKey,
  'private-envelope': privateEnvelope,
  'panel-key': panelKey,
  'token-request': tokenRequest,
  'token-issue': tokenIssue,
  'anon-ballot': anonBallot,
  'anon-reveal': anonReveal,
  'tally-share': tallyShare,
  'decision-close': decisionClose,
  'tally-seal': tallySeal,
  'duty-key': dutyKey,
  'real-name': realName,
  'argument': argument,
  'suggestion': suggestion,
  'suggestion-response': suggestionResponse,
  'alternative': alternative,
  'challenge': challenge,
  'challenge-support': challengeSupport,
  'follow-through': followThrough,
  'role-volunteer': roleVolunteer,
  'draw-response': drawResponse,
  'resignation': resignation,
  'role-report': roleReport,
  'nomination': nomination,
  'nomination-response': nominationResponse,
  'candidate-statement': candidateStatement,
  'candidate-question': candidateQuestion,
  'candidate-answer': candidateAnswer,
  'pin': pin,
  'selection-open': selectionOpen,
  'poll-key': pollKey,
  'gpoll-answer': gpollAnswer,
  'content-purge': contentPurge,
};

export { VERSIONED };
