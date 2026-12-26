/**
 * Governance 5b — the non-classic decision flow (governance.md 5.1-5.4,
 * 6.2). Pure derivation over a ReplicaView: which deciding poll a
 * proposal should have next, what each stage means, and how each stage
 * closed. Both apps' writers and the engine validators read this so no
 * device can disagree on the flow.
 *
 * Stage ids are deterministic (`${proposalId}|consent`,
 * `${proposalId}|objection`, `${proposalId}|vote`,
 * `${proposalId}|consent|${round}`, `${proposalId}|challenge-vote`):
 * whichever valid device writes the record first wins; a conflicting
 * same-id record is rejected as a version clash.
 *
 * Classic communities and ruleChange proposals keep the pre-5b shape
 * (one stageless For/Against decision poll).
 */
import type { SignedObject } from '../../hybrid/storage/types';
import type { ReplicaView } from '../records/types';
import type { ResolvedCommunityRules } from '../records/rules';
import { effectiveRules, proposalRules, membersOf, activeSeconds, firstPublishedAt, pollBallots, historicalView } from '../records/views';
import { resolveHead } from '../records/heads';
import { dropUnloggedRetractions } from '../records/logchain';
import { anonTally } from '../voting/anon';
import { MIN_NOTICE_MS } from '../records/guardrails';

export type DecisionStage = 'consent' | 'objection-vote' | 'vote' | 'challenge-vote' | 'choice'
  | 'election' | 'removal';

export const CONSENT_OPTIONS = ['Consent', 'Object'] as const;
export const AGREEMENT_OPTIONS = ['Consent', 'Agree with changes', 'Object'] as const;
export const VOTE_OPTIONS = ['For', 'Against'] as const;

export function stagePollId(
  proposalId: string, stage: DecisionStage, round?: number,
): string {
  // Every consent round counts (5c/A): `${proposalId}|consent|${n}`.
  if (stage === 'consent') return `${proposalId}|consent|${round ?? 1}`;
  // A rules-run election poll is `${roleId}|t${term}|election` — the
  // `proposalId` argument carries the roleId, the round is the term.
  if (stage === 'election') return `${proposalId}|t${round ?? 1}|election`;
  const suffix = stage === 'objection-vote' ? 'objection'
    : stage === 'challenge-vote' ? 'challenge-vote' : stage;
  return `${proposalId}|${suffix}`;
}

export function stageOfPollId(proposalId: string, pollId: string): { stage: DecisionStage; round?: number } | null {
  // Pre-5c records used a bare `|consent` id — round 1.
  if (pollId === `${proposalId}|consent`) return { stage: 'consent', round: 1 };
  const consentRound = pollId.match(new RegExp(`^${escapeRe(proposalId)}\\|consent\\|(\\d+)$`));
  if (consentRound) return { stage: 'consent', round: Number(consentRound[1]) };
  if (pollId === stagePollId(proposalId, 'objection-vote')) return { stage: 'objection-vote' };
  if (pollId === stagePollId(proposalId, 'vote')) return { stage: 'vote' };
  if (pollId === stagePollId(proposalId, 'challenge-vote')) return { stage: 'challenge-vote' };
  if (pollId === stagePollId(proposalId, 'choice')) return { stage: 'choice' };
  if (pollId === stagePollId(proposalId, 'removal')) return { stage: 'removal' };
  // Rules-run election poll: `${roleId}|t${term}|election` — the poll's
  // `proposalId` field carries the roleId (it is the thing decided).
  const el = pollId.match(new RegExp(`^${escapeRe(proposalId)}\\|t(\\d+)\\|election$`));
  if (el) return { stage: 'election', round: Number(el[1]) };
  return null;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Option labels a stage poll must carry, in order. */
export function stageOptions(
  method: ResolvedCommunityRules['decisionMethod'], stage: DecisionStage,
): readonly string[] {
  if (stage === 'consent') {
    return method === 'agreement-then-vote' ? AGREEMENT_OPTIONS : CONSENT_OPTIONS;
  }
  return VOTE_OPTIONS;
}

/** Poll option records for a stage poll. Ids are deterministic
 *  (`${pollId}|opt${i}`) so two devices racing the same stage write
 *  interchangeable versions — whichever root a node holds, ballots
 *  select the same ids and tally identically. */
export function stagePollOptions(
  pollId: string, options: readonly string[],
): { id: string; text: string }[] {
  return options.map((text, i) => ({ id: `${pollId}|opt${i}`, text }));
}

/** The deciding polls a proposal already has, oldest first. */
export async function stagePolls(
  view: ReplicaView, proposalId: string,
): Promise<SignedObject<any>[]> {
  const polls = await view.heads('poll', (d) => d.proposalId === proposalId);
  return polls
    .filter((p) => stageOfPollId(proposalId, p.data.id) !== null)
    .sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
}

/** All versions of a proposal, oldest first (stable by cid). */
export async function proposalVersions(
  view: ReplicaView, proposalId: string,
): Promise<SignedObject<any>[]> {
  const versions = await view.versions('proposal', proposalId);
  return versions.sort((a, b) =>
    (a.timestamp ?? 0) - (b.timestamp ?? 0) || (a.cid < b.cid ? -1 : 1));
}

/** The earliest proposal version whose revision is greater than `rev`
 *  — the version a superseded round was bumped by (5c/A). */
export function revisionBump(
  versions: SignedObject<any>[], rev: number,
): SignedObject<any> | undefined {
  return versions.find((v) => (v.data.revision ?? 0) > rev);
}

export interface ConsentRound {
  poll: SignedObject<any>;
  round: number;
  /** A later text revision landed while this round was still open —
   *  responses started again. Superseded rounds are ignored by the
   *  tally, the outcome, the register, reminders and the close/seal
   *  duties. */
  superseded: boolean;
}

/** The proposal's consent rounds, oldest first, each flagged whether
 *  a revision bump superseded it while open (5c/A). */
export async function consentRounds(
  view: ReplicaView, proposalId: string,
): Promise<ConsentRound[]> {
  const polls = (await stagePolls(view, proposalId))
    .filter((p) => stageOfPollId(proposalId, p.data.id)?.stage === 'consent')
    .sort((a, b) =>
      (stageOfPollId(proposalId, a.data.id)?.round ?? 1) -
      (stageOfPollId(proposalId, b.data.id)?.round ?? 1));
  const versions = await proposalVersions(view, proposalId);
  const out: ConsentRound[] = [];
  for (const p of polls) {
    const bump = revisionBump(versions, p.data.proposalRevision ?? 0);
    const end = await effectiveEnd(view, p);
    out.push({
      poll: p,
      round: stageOfPollId(proposalId, p.data.id)?.round ?? 1,
      superseded: bump !== undefined && (bump.timestamp ?? 0) < end,
    });
  }
  return out;
}

/** The cutoff bounding suggestions and alternatives (5c/B+C): the
 *  effective end of the latest consent round for consent-family
 *  methods, else the end of the discussion period for
 *  majority/supermajority. Undefined while the deciding window is not
 *  fixed yet (consent family before the first round). */
export async function suggestionCutoffMs(
  view: ReplicaView, proposalId: string, rules: ResolvedCommunityRules,
  asOf?: number,
): Promise<number | undefined> {
  const method = rules.decisionMethod;
  if (method === 'consent' || method === 'agreement-then-vote' ||
      method === 'consensus-fallback') {
    // The cutoff reads the round that was latest at `asOf` — a
    // superseded round never sets one: when no later round exists yet
    // there is no cutoff at all.
    const hv = asOf !== undefined ? historicalView(view, asOf) : view;
    const rounds = await consentRounds(hv, proposalId);
    const last = rounds[rounds.length - 1];
    return last && !last.superseded ? effectiveEnd(hv, last.poll) : undefined;
  }
  const publishedAt = await firstPublishedAt(view, proposalId);
  if (publishedAt === null) return undefined;
  return publishedAt + rules.discussionPeriodDays * 86_400_000;
}

/** Whether the proposal text can still change under the revision rules
 *  (5c/A) at `ts` — no deciding poll, a consent round open or
 *  superseded, or the consensus-fallback revise window. 'unknown' when
 *  the last round's tally is still resolving here (a later check may
 *  read it decided). */
export async function textChangeable(
  view: ReplicaView, proposalId: string, ts: number,
  rules: ResolvedCommunityRules,
): Promise<boolean | 'unknown'> {
  // Judge only the records that existed at ts — a stage poll written
  // later must not retroactively freeze an earlier record.
  const hv = historicalView(view, ts);
  const polls = await stagePolls(hv, proposalId);
  if (!polls.length) return true;
  if (polls.some((x) => {
    const s = stageOfPollId(proposalId, x.data.id)?.stage;
    return s === 'objection-vote' || s === 'vote' || s === 'choice' || s === 'challenge-vote';
  })) return false;
  const rounds = await consentRounds(hv, proposalId);
  const last = rounds[rounds.length - 1];
  if (!last) return true;
  if (last.superseded) return true;
  const end = await effectiveEnd(hv, last.poll);
  if (ts < end) return true;
  if (rules.decisionMethod === 'consensus-fallback') {
    const tally = await stageTally(hv, last.poll, ts);
    if (tally.pending) return 'unknown';
    return tally.objections.length > 0;
  }
  return false;
}

/** 5c/B: a suggestion counts as declined when its response says so, or
 *  when 48 h have passed with no response (derived, never stored). */
export const SUGGESTION_DECLINE_MS = 48 * 3600_000;

export async function suggestionDeclined(
  view: ReplicaView, suggestion: SignedObject<any>, at: number,
): Promise<boolean> {
  const res = await view.head('suggestion-response', `${suggestion.data.id}|response`);
  // Only a response stamped inside the 48 h window counts — a later
  // one is invalid ('response-late'), so silence rules.
  if (res && (res.timestamp ?? 0) <= (suggestion.timestamp ?? 0) + SUGGESTION_DECLINE_MS) {
    return res.data.accepted === false;
  }
  return at >= (suggestion.timestamp ?? 0) + SUGGESTION_DECLINE_MS;
}

/** The counted alternatives for a proposal (5c/C): at most 3 — the
 *  earliest alternative records (timestamp, cid) on suggestions that
 *  are declined by the cutoff and stamped no later than it. Extras are
 *  derived as "not on the ballot", never rejected. */
export async function countedAlternatives(
  view: ReplicaView, proposalId: string, cutoff: number,
): Promise<SignedObject<any>[]> {
  const alts = (await view.heads('alternative',
    (d) => d.proposalId === proposalId))
    .filter((a) => (a.timestamp ?? 0) <= cutoff)
    .sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0) || (a.cid < b.cid ? -1 : 1));
  const out: SignedObject<any>[] = [];
  for (const a of alts) {
    const sug = await view.head('suggestion', a.data.suggestionId);
    if (!sug || sug.data.proposalId !== proposalId) continue;
    if (!(await suggestionDeclined(view, sug, cutoff))) continue;
    out.push(a);
    if (out.length >= 3) break;
  }
  return out;
}

export interface ChoiceOption {
  id: string;
  label: string;
  kind: 'fixed' | 'alternative' | 'neither';
}

/** The full ranked ballot of the choice stage (5c/D): the poll's
 *  stored fixed options, the counted alternatives (option id = the
 *  alternative record's id, labelled "Alternative n" in count order)
 *  and Neither last. */
export async function choiceBallotOptions(
  view: ReplicaView, proposal: SignedObject<any>,
  poll: SignedObject<any>, cutoff: number,
): Promise<ChoiceOption[]> {
  const stored: any[] = poll.data.options ?? [];
  const neitherId = `${poll.data.id}|neither`;
  const fixed = stored.filter((o) => o?.id !== neitherId)
    .map((o) => ({ id: o.id as string, label: o.text as string, kind: 'fixed' as const }));
  const alts = await countedAlternatives(view, proposal.data.id, cutoff);
  const altOpts = alts.map((a, i) =>
    ({ id: a.data.id as string, label: `Alternative ${i + 1}`, kind: 'alternative' as const }));
  return [...fixed, ...altOpts, { id: neitherId, label: 'Neither', kind: 'neither' }];
}

/** The fixed option labels a choice poll record must carry (5c/D+E):
 *  Original for a single-text proposal or the proposal's own options,
 *  and Neither always. Alternatives are never stored — raced versions
 *  of the poll stay content-identical. */
export function choiceFixedLabels(pd: any): string[] {
  const own = Array.isArray(pd.options)
    ? pd.options.filter((o: any) => typeof o === 'string' && o.trim()) as string[]
    : [];
  return own.length ? [...own, 'Neither'] : ['Original', 'Neither'];
}

/** Option records for a choice poll: `${pollId}|opt${i}` for the fixed
 *  options and `${pollId}|neither` for Neither. */
export function choicePollOptions(
  pollId: string, fixedLabels: string[],
): { id: string; text: string }[] {
  return fixedLabels.map((text, i) => ({
    id: i === fixedLabels.length - 1 && text === 'Neither'
      ? `${pollId}|neither` : `${pollId}|opt${i}`,
    text,
  }));
}

export interface ChoiceTally {
  counted: number;
  unlocked: number;
  pending: boolean;
  options: ChoiceOption[];
  result: import('../decisions').TallyResult;
  winnerId: string | null;
  winnerLabel?: string;
  /** The pairwise share ranking the winner above Neither (0-1). */
  pairwiseVsNeither?: number;
  adopted: boolean;
  /** The ranked round the winner was decided in (1-based). */
  decidedRound?: number;
}

/** The choice stage tally (5c/D): rankedChoice over every option
 *  including Neither; Neither winning or no winner is not adopted; for
 *  supermajority/consensus-fallback the winner must also rank above
 *  Neither on ≥ supermajorityPercent of the ballots that rank either. */
export async function choiceTally(
  view: ReplicaView, poll: SignedObject<any>,
  rules: ResolvedCommunityRules, now: number,
): Promise<ChoiceTally> {
  // `require` lazily (cycle break; Metro cannot run `import()`).
  const { rankedChoice } =
    require('../decisions') as typeof import('../decisions');
  const effective = await effectiveEnd(view, poll);
  const tally = await anonTally(view, 'poll', poll.data.id, now);
  const pending = !pollClosed(poll, effective, now) ||
    tally.phase === 'sealing' || tally.locked > 0;
  const proposal = await view.head('proposal', poll.data.proposalId);
  const cutoff = proposal
    ? ((await suggestionCutoffMs(view, poll.data.proposalId, rules)) ?? effective)
    : effective;
  const options = proposal
    ? await choiceBallotOptions(view, proposal, poll, cutoff)
    : [];
  const ballots = tally.choices.map((c) => ({ ranked: c.ranking ?? c.selections ?? [] }));
  const result = rankedChoice(ballots, { candidateIds: options.map((o) => o.id) });
  const winnerId = result.results.find((r) => r.isWinner)?.candidateId ?? null;
  const winner = options.find((o) => o.id === winnerId);
  // Pairwise winner-vs-Neither: share of ballots that rank either and
  // put the winner first.
  const neitherId = `${poll.data.id}|neither`;
  let pairwise = 0, pairTotal = 0;
  for (const b of ballots) {
    const w = b.ranked.indexOf(winnerId ?? '');
    const n = b.ranked.indexOf(neitherId);
    if (w === -1 && n === -1) continue;
    pairTotal++;
    if (w !== -1 && (n === -1 || w < n)) pairwise++;
  }
  const pairwiseVsNeither = pairTotal > 0 ? pairwise / pairTotal : 0;
  const needsSuper = rules.decisionMethod === 'supermajority' ||
    rules.decisionMethod === 'consensus-fallback';
  const adopted = winnerId !== null && winnerId !== neitherId &&
    (!needsSuper || pairwiseVsNeither >= (rules.supermajorityPercent / 100));
  const decidedRound = winner ? result.rounds?.length : undefined;
  return {
    counted: tally.ballots, unlocked: tally.unlocked, pending,
    options, result, winnerId, winnerLabel: winner?.label,
    pairwiseVsNeither, adopted, decidedRound,
  };
}

/** Canonical decision-close for a poll: among every held valid close
 *  — per-writer ids `${pollId}|close|${authorId}` (5d) plus the legacy
 *  shared id `${pollId}|close` — the one with the lowest cid. Every
 *  replica holding the same valid closes picks the same record, so all
 *  readers (effectiveEnd, counted set, outcome, closedAt) converge even
 *  while several members legitimately wrote their own close. */
export async function canonicalClose(
  view: ReplicaView, pollId: string,
): Promise<SignedObject<any> | undefined> {
  const closes = await view.heads('decision-close', (d) => d.pollId === pollId);
  let best: SignedObject<any> | undefined;
  for (const c of closes) {
    const id = c.data?.id;
    if (id !== `${pollId}|close` && id !== `${pollId}|close|${c.data?.authorId}`) continue;
    if (!best || c.cid < best.cid) best = c;
  }
  return best;
}

/** A poll's effective close: the earlier of its endDate and the
 *  canonical decision-close record's timestamp (governance.md D). */
export async function effectiveEnd(
  view: ReplicaView, poll: SignedObject<any>,
): Promise<number> {
  const end = poll.data.endDate ? Date.parse(poll.data.endDate) : Infinity;
  const close = await canonicalClose(view, poll.data.id);
  if (!close) return end;
  return Math.min(end, close.timestamp ?? end);
}

/** Sorted cids of the poll's counted ballots on this device — the
 *  resolved non-withdrawn anon-ballot heads (or attributed ballot
 *  heads) exactly as the tally counts them. decision-close and
 *  tally-seal records both list this set. */
export async function countedBallotCids(
  view: ReplicaView, poll: SignedObject<any>, kind: 'poll' | 'election' = 'poll',
): Promise<string[]> {
  const pd = poll.data;
  if (pd.anonymous === true) {
    const heads = await view.heads('anon-ballot', (d) => d.voteKind === kind && d.voteId === pd.id);
    const seen = new Set<string>();
    const out: string[] = [];
    for (const h of heads) {
      if (seen.has(h.data.id)) continue;
      seen.add(h.data.id);
      const versions = await dropUnloggedRetractions(
        view, pd.communityId, await view.versions('anon-ballot', h.data.id));
      const head = resolveHead(versions).head;
      if (head && head.data.withdrawn !== true) out.push(head.cid);
    }
    return out.sort();
  }
  const ballots = await pollBallots(view, pd.id);
  return ballots.map((b) => b.cid).sort();
}

export function pollClosed(poll: SignedObject<any>, effectiveEndMs: number, now: number): boolean {
  const pd = poll.data;
  return pd.status === 'CLOSED' || pd.status === 'ARCHIVED' ||
    (Number.isFinite(effectiveEndMs) && now > effectiveEndMs);
}

/** What the revealed tally of a consent-stage poll says. Choices carry
 *  option ids — this maps them back to Consent / Object /
 *  Agree with changes, keeping each revealed note. */
export function consentReading(
  poll: SignedObject<any>,
  choices: { cid: string; selections?: string[]; ranking?: string[]; note?: string }[],
): { responded: number; objections: { cid: string; note?: string }[]; changes: { cid: string; note?: string }[] } {
  const byText = new Map((poll.data.options ?? []).map((o: any) => [o.id, o.text]));
  const objections: { cid: string; note?: string }[] = [];
  const changes: { cid: string; note?: string }[] = [];
  for (const c of choices) {
    const text = c.selections?.[0] !== undefined ? byText.get(c.selections[0]) : undefined;
    if (text === 'Object') objections.push({ cid: c.cid, note: c.note });
    else if (text === 'Agree with changes') changes.push({ cid: c.cid, note: c.note });
  }
  return { responded: choices.length, objections, changes };
}

/** Tally state of a closed stage poll: counts from the unlocked
 *  anonymous choices (or attributed ballots for legacy polls). */
export async function stageTally(
  view: ReplicaView, poll: SignedObject<any>, now: number,
): Promise<{
  counted: number; unlocked: number; pending: boolean;
  forCount: number; againstCount: number;
  objections: { cid: string; note?: string }[];
  changes: { cid: string; note?: string }[];
}> {
  const effective = await effectiveEnd(view, poll);
  if (poll.data.anonymous === true) {
    const tally = await anonTally(view, 'poll', poll.data.id, now);
    const byText = new Map((poll.data.options ?? []).map((o: any) => [o.id, o.text]));
    let forCount = 0, againstCount = 0;
    const reading = consentReading(poll, tally.choices);
    for (const c of tally.choices) {
      const text = c.selections?.[0] !== undefined ? byText.get(c.selections[0]) : undefined;
      if (text === 'For') forCount++;
      else if (text === 'Against') againstCount++;
    }
    return {
      counted: tally.ballots, unlocked: tally.unlocked,
      pending: !pollClosed(poll, effective, now) ||
        tally.phase === 'sealing' || tally.locked > 0,
      forCount, againstCount,
      objections: reading.objections, changes: reading.changes,
    };
  }
  const ballots = await pollBallots(view, poll.data.id);
  const byText = new Map((poll.data.options ?? []).map((o: any) => [o.id, o.text]));
  let forCount = 0, againstCount = 0;
  for (const b of ballots) {
    const text = b.data.selections?.[0] !== undefined ? byText.get(b.data.selections[0]) : undefined;
    if (text === 'For') forCount++;
    else if (text === 'Against') againstCount++;
  }
  const reading = consentReading(poll, ballots.map((b) => ({
    cid: b.cid, selections: b.data.selections, note: b.data.note,
  })));
  return {
    counted: ballots.length, unlocked: ballots.length,
    pending: !pollClosed(poll, effective, now),
    forCount, againstCount, objections: reading.objections, changes: reading.changes,
  };
}

/** The share-of-For threshold a stage uses, as a fraction. 'vote'
 *  reads the method (more-than-half for majority, supermajorityPercent
 *  for supermajority and the consensus-fallback last round). */
export function stageThreshold(
  rules: ResolvedCommunityRules, stage: DecisionStage,
): number {
  if (stage === 'objection-vote' || stage === 'challenge-vote') {
    return rules.objectionVoteThresholdPercent / 100;
  }
  if (rules.decisionMethod === 'supermajority' || rules.decisionMethod === 'consensus-fallback') {
    return rules.supermajorityPercent / 100;
  }
  return 0.5;
}

/** Window a stage poll stays open, in ms (never below MIN_NOTICE_MS —
 *  guardrail 4 clamps rule values, this is the belt). */
export function stageWindowMs(rules: ResolvedCommunityRules, stage: DecisionStage): number {
  // 5d: removal and rules-run elections run a fixed 3 days (5.7/5.9).
  if (stage === 'removal' || stage === 'election') return 72 * 3600_000;
  const ms = (stage === 'objection-vote' || stage === 'challenge-vote'
    ? rules.objectionVoteHours
    : stage === 'vote' && (rules.decisionMethod === 'consensus-fallback')
      ? rules.objectionVoteHours
      : rules.responseWindowHours) * 3600_000;
  return Math.max(ms, MIN_NOTICE_MS);
}

/** Seconds the agenda bar requires: none = 0, one-second = 1,
 *  percent = secondsRequired. */
export function agendaBarSeconds(rules: ResolvedCommunityRules): number {
  return rules.agendaBar === 'none' ? 0
    : rules.agendaBar === 'one-second' ? 1 : rules.secondsRequired;
}

export interface DuePoll {
  id: string;
  stage: DecisionStage;
  round?: number;
  pollType: 'CONSENT' | 'SINGLE_CHOICE' | 'RANKED_CHOICE';
  title: string;
  options: string[];
  /** 'author' = only the proposal author's device may write it;
   *  'member' = any member's device may. */
  writtenBy: 'author' | 'member';
  authorId: string;
  endMs: number;
  /** Rule fields the poll snapshot/validators need. */
  thresholdPercent: number;
  /** Consent rounds record the proposal revision they respond to (5c/A). */
  proposalRevision?: number;
  /** Choice polls snapshot the electorate at the cutoff, not at write
   *  time (5c/D). */
  eligibleAtMs?: number;
}

/**
 * The next deciding poll this proposal needs, or null when the flow is
 * waiting (discussion open, tally unresolved, outcome reached) or the
 * community is classic / the proposal is a ruleChange (stageless poll).
 */
export async function dueDecisionPoll(
  view: ReplicaView, proposalId: string, now: number,
): Promise<DuePoll | null> {
  const proposal = await view.head('proposal', proposalId);
  if (!proposal) return null;
  const pd = proposal.data;
  if (pd.status === 'archived' || pd.ruleChange) return null;
  const communityId = pd.communityId as string;
  const rules = await proposalRules(view, pd, now);
  const method = rules.decisionMethod;

  const polls = await stagePolls(view, proposalId);
  const members = await membersOf(view, communityId, now);

  const bar = agendaBarSeconds(rules);
  const barMet = async (): Promise<boolean> => {
    if (bar === 0) return true;
    const seconds = await activeSeconds(view, proposalId, now);
    const windowStart = now - rules.secondsWindowDays * 86_400_000;
    const counted = [...seconds.values()].filter((t) => t >= Math.max(0, windowStart)).length;
    return counted >= bar;
  };

  const publishedAt = await firstPublishedAt(view, proposalId);
  const publishMs = publishedAt ?? proposal.timestamp ?? now;

  const usesConsent = method === 'consent' || method === 'agreement-then-vote' || method === 'consensus-fallback';
  /* 5b/I: a challenge stands once its supporters reach
   *  ceil(members x challengeSupporters/100) — then any member's device
   *  opens the challenge vote. While a challenge is open nothing else
   *  is due. */
  const challenge = await view.head('challenge', `${proposalId}|challenge`);
  const challengeVote = polls.find((p) => stageOfPollId(proposalId, p.data.id)?.stage === 'challenge-vote');
  if (challenge) {
    if (challengeVote) return null;
    const need = Math.ceil(members.size * Math.max(0, rules.challengeSupporters) / 100);
    const supports = await view.heads('challenge-support',
      (x) => x.challengeId === challenge.data.id);
    if (supports.length >= need) {
      return {
        id: stagePollId(proposalId, 'challenge-vote'), stage: 'challenge-vote',
        pollType: 'SINGLE_CHOICE',
        title: `Vote: ${pd.title}`,
        options: [...VOTE_OPTIONS],
        writtenBy: 'member', authorId: '',
        endMs: now + stageWindowMs(rules, 'challenge-vote'),
        thresholdPercent: rules.objectionVoteThresholdPercent,
      };
    }
    return null;
  }

  if (method === 'classic') return null;

  const rounds = await consentRounds(view, proposalId);
  const headRev = (pd.revision as number | undefined) ?? 0;
  const objVote = polls.find((p) => stageOfPollId(proposalId, p.data.id)?.stage === 'objection-vote');
  const vote = polls.find((p) => stageOfPollId(proposalId, p.data.id)?.stage === 'vote');
  const choice = polls.find((p) => stageOfPollId(proposalId, p.data.id)?.stage === 'choice');

  const consentPlan = (round: number): DuePoll => ({
    id: stagePollId(proposalId, 'consent', round),
    stage: 'consent', round, pollType: 'CONSENT',
    title: `Respond: ${pd.title}`,
    options: [...stageOptions(method, 'consent')],
    writtenBy: 'author', authorId: pd.authorId,
    endMs: now + stageWindowMs(rules, 'consent'),
    thresholdPercent: 0,
    proposalRevision: headRev,
  });
  const objectionPlan = (): DuePoll => ({
    id: stagePollId(proposalId, 'objection-vote'), stage: 'objection-vote',
    pollType: 'SINGLE_CHOICE',
    title: `Vote: ${pd.title}`,
    options: [...VOTE_OPTIONS],
    writtenBy: 'member', authorId: '',
    endMs: now + stageWindowMs(rules, 'objection-vote'),
    thresholdPercent: rules.objectionVoteThresholdPercent,
  });
  const choicePlan = (cutoff: number): DuePoll => ({
    id: stagePollId(proposalId, 'choice'), stage: 'choice',
    pollType: 'RANKED_CHOICE',
    title: `Choose: ${pd.title}`,
    options: choiceFixedLabels(pd),
    writtenBy: 'member', authorId: '',
    endMs: now + stageWindowMs(rules, 'choice'),
    thresholdPercent: stageThreshold(rules, 'vote') * 100,
    eligibleAtMs: cutoff,
  });
  const votePlan = (stage: 'vote' | 'challenge-vote'): DuePoll => ({
    id: stagePollId(proposalId, stage), stage,
    pollType: 'SINGLE_CHOICE',
    title: `Vote: ${pd.title}`,
    options: [...VOTE_OPTIONS],
    writtenBy: 'member', authorId: '',
    endMs: now + stageWindowMs(rules, stage),
    thresholdPercent: stage === 'challenge-vote'
      ? rules.objectionVoteThresholdPercent
      : stageThreshold(rules, 'vote') * 100,
  });

  /* 5c/E: a proposal published with options skips consent and goes
   *  straight to the ranked choice poll (Neither always included). */
  if (Array.isArray(pd.options) && pd.options.length > 0) {
    if (choice || challengeVote) return null;
    if (!(await barMet())) return null;
    return choicePlan(publishMs);
  }

  if (usesConsent) {
    if (objVote || challengeVote || choice) return null; // flow already moved on / decided
    const last = rounds[rounds.length - 1];
    if (!last) {
      if (!(await barMet())) return null;
      return consentPlan(1);
    }
    if (last.superseded) {
      // 5c/A: the text changed while that round was open — responses
      // restart under the current head revision.
      if (!(await barMet())) return null;
      return consentPlan(last.round + 1);
    }
    const lastEnd = await effectiveEnd(view, last.poll);
    if (!pollClosed(last.poll, lastEnd, now)) return null; // window still open
    const tally = await stageTally(view, last.poll, now);
    if (tally.pending) return null; // responses still unlocking
    // 5c/C: counted alternatives replace the objection vote / vote
    // with a ranked choice, whatever the responses said.
    if ((await countedAlternatives(view, proposalId, lastEnd)).length > 0) {
      return choicePlan(lastEnd);
    }
    if (tally.objections.length === 0) {
      // Adopted by consent — unless consensus-fallback ran zero rounds,
      // no further poll is ever due.
      return null;
    }
    // At least one objection.
    if (method !== 'consensus-fallback') {
      return objectionPlan();
    }
    // consensus-fallback: a revised text starts the next consent round
    // (author only); after the last round, or when the author skips
    // revising, the question goes to a supermajority vote.
    if (vote) return null;
    const decidedRounds = rounds.filter((r) => !r.superseded).length;
    if (decidedRounds >= rules.consensusRounds) return votePlan('vote');
    // 5c/A: the next round is due only once the author has bumped the
    // revision — the updatedAt heuristic is gone.
    if (headRev > (last.poll.data.proposalRevision ?? 0) && (await barMet())) {
      return consentPlan(last.round + 1);
    }
    // The author's own device may skip revising and open the vote.
    return null;
  }

  // majority / supermajority: discussion, then one For/Against vote —
  // or the ranked choice when counted alternatives exist (5c/C).
  if (!vote && !choice && !challengeVote) {
    if (!(await barMet())) return null;
    const cutoff = publishMs + rules.discussionPeriodDays * 86_400_000;
    if (now < cutoff) return null;
    if ((await countedAlternatives(view, proposalId, cutoff)).length > 0) {
      return choicePlan(cutoff);
    }
    return votePlan('vote');
  }
  return null;
}

/** Eligible voters for a stage poll = the joined members at write time. */
export async function stageEligible(
  view: ReplicaView, communityId: string, now: number,
): Promise<string[]> {
  const members = await membersOf(view, communityId, now);
  return [...members.keys()].sort();
}
