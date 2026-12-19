/**
 * Governance 5d — roles (governance.md 3.6, 3.8, 5.6–5.9, 6.1–6.3).
 * Everything here is DERIVED, never stored: role definitions come from
 * adopted rule-change payloads (`roles` entries), holders from draw
 * responses, election results and rotations — every device computes the
 * same answer from the same records.
 *
 * Canonical role id: `${adoptingProposalId}|${entry.roleId}` where
 * entry.roleId is the slug inside the payload. Records always reference
 * the canonical id.
 */
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import type { SignedObject } from '../../hybrid/storage/types';
import type { ReplicaView } from '../records/types';
import type { ResolvedCommunityRules } from '../records/rules';
import {
  effectiveRules, membersOf, historicalView, decisionPoll, pollBallots,
} from '../records/views';
import { effectiveEnd } from './flow';
import { logEntries } from '../records/logchain';
import { resolveCommunityRules, evaluateBinaryDecision } from '../records/rules';
import { checkRulebook } from '../records/guardrails';
import { drawOrder } from '../voting/panel';
import { rankedChoice, stv, type Ballot, type TallyResult } from '../decisions';
import { stageOfPollId } from './flow';
import { anonTally, sealedCountedSet } from '../voting/anon';
import { displayNames } from '../identity/names';
import { elapsedSince } from '../time';

/* ------------------------------------------------------------------ */
/* Definitions                                                         */
/* ------------------------------------------------------------------ */

export type PowerId =
  | 'admit' | 'profile' | 'documents' | 'submit' | 'pin' | 'open-selection';

/** The six grantable powers (D12). Nothing else exists. */
export const POWER_IDS: readonly PowerId[] = [
  'admit', 'profile', 'documents', 'submit', 'pin', 'open-selection',
];

export type RoleMethod = 'lot' | 'election' | 'rotation';
export type RolePool = 'all' | 'volunteers';

export interface RoleDef {
  /** Canonical id `${adoptingProposalId}|${slug}`. */
  roleId: string;
  communityId: string;
  name: string;
  purpose: string;
  seats: number;
  termDays: number;
  method: RoleMethod;
  pool: RolePool;
  powers: PowerId[];
  mandate?: string;
  /** Poll close time of the adopting vote — term 1 starts here. */
  adoptedAt: number;
}

export interface PowerGrant { roleId: string; powers: PowerId[] }

/* ------------------------------------------------------------------ */
/* Adopted role definitions                                            */
/* ------------------------------------------------------------------ */

interface AdoptedChange {
  proposalId: string;
  at: number; // close time of the adopting decision poll
  change: Record<string, unknown>;
}

/**
 * The rule-change payloads that actually apply (same rule as
 * effectiveRuleOverrides: poll closed AND passed at its own threshold —
 * powerGrants need powerGrantThresholdPercent, the rest
 * ruleChangeThresholdPercent — AND guardrail-clean). Exposed here so
 * roles, powers and rules all derive from one adoption test.
 */
export async function adoptedRuleChanges(
  view: ReplicaView, communityId: string, at?: number,
): Promise<AdoptedChange[]> {
  if (communityId === 'global') return [];
  if (at !== undefined) view = historicalView(view, at);
  const members = await membersOf(view, communityId);
  const memberCount = Math.max(1, members.size);

  const proposals = await view.heads('proposal', (d) => d.communityId === communityId && d.ruleChange);
  const out: AdoptedChange[] = [];
  for (const p of proposals) {
    const poll = await decisionPoll(view, p.data.id);
    if (!poll) continue;
    const pd = poll.data;
    // decision-close moves the effective end earlier — same rule as
    // effectiveRuleOverrides so roles and applied rules never diverge.
    const effEnd = await effectiveEnd(view, poll);
    const closed =
      pd.status === 'CLOSED' || pd.status === 'ARCHIVED' ||
      effEnd <= (at ?? Date.now());
    if (!closed) continue;
    const optIds = new Map((pd.options ?? []).map((o: any) => [o.id, o.text]));
    let forCount = 0, againstCount = 0, ballotsCast = 0;
    if (pd.anonymous === true) {
      // Sealed-only adoption, identical to effectiveRuleOverrides: an
      // unsealed partial tally is arrival-order dependent and must
      // never change derived roles. Legacy polls without `finality`
      // keep the tally path (no seals can exist for them).
      if (pd.finality === 'sealed') {
        const sc = await sealedCountedSet(view, 'poll', pd.id, at ?? Date.now());
        if (!sc?.final) continue;
      }
      const tally = await anonTally(view, 'poll', pd.id, (pd.endDate ? Date.parse(pd.endDate) : 0) + 1);
      ballotsCast = tally.choices.length;
      for (const c of tally.choices) {
        const text = c.selections?.[0] !== undefined ? optIds.get(c.selections[0]) : undefined;
        if (text === 'For') forCount++;
        else if (text === 'Against') againstCount++;
      }
    } else {
      const ballots = await pollBallots(view, pd.id);
      ballotsCast = ballots.length;
      for (const b of ballots) {
        const text = b.data.selections?.[0] !== undefined ? optIds.get(b.data.selections[0]) : undefined;
        if (text === 'For') forCount++;
        else if (text === 'Against') againstCount++;
      }
    }
    const snap = pd.ruleSnapshot;
    const rules = resolveCommunityRules(memberCount, snap ?? undefined);
    const eligibleCount = pd.eligibleVoterIds?.length ?? memberCount;
    const change = p.data.ruleChange as Record<string, unknown>;
    // Role definitions pass at ruleChangeThresholdPercent; power grants
    // need powerGrantThresholdPercent (two-thirds default, 5.5/6.1).
    const needsPowerBar = Array.isArray(change.powerGrants) && change.powerGrants.length > 0;
    const threshold = needsPowerBar
      ? (snap?.powerGrantThresholdPercent ?? rules.powerGrantThresholdPercent)
      : (snap?.ruleChangeThresholdPercent ?? rules.ruleChangeThresholdPercent);
    const outcome = evaluateBinaryDecision({
      forCount, againstCount, ballotsCast, eligibleCount,
      quorumPercent: snap?.quorumPercent ?? rules.quorumPercent,
      approvalThreshold: threshold / 100,
    });
    if (!outcome.passed) continue;
    if (checkRulebook(change).length > 0) continue;
    out.push({ proposalId: p.data.id, at: Number.isFinite(effEnd) ? effEnd : (poll.timestamp ?? 0), change });
  }
  out.sort((a, b) => a.at - b.at);
  return out;
}

/** All defined roles for a community, in adoption order (later
 *  definitions of the same canonical id replace; roleRemovals drop). */
export async function rolesOf(
  view: ReplicaView, communityId: string, at?: number,
): Promise<RoleDef[]> {
  const rules = await effectiveRules(view, communityId, at);
  // Classic communities have no roles (5.6/D13).
  if (rules.decisionMethod === 'classic') return [];
  const adopted = await adoptedRuleChanges(view, communityId, at);
  const byId = new Map<string, RoleDef>();
  const removed = new Set<string>();
  for (const { proposalId, at: adoptedAt, change } of adopted) {
    for (const e of (change.roles as any[] | undefined) ?? []) {
      const id = canonicalRoleId(e.roleId, proposalId);
      byId.set(id, {
        roleId: id,
        communityId,
        name: e.name,
        purpose: e.purpose,
        seats: e.seats,
        termDays: e.termDays ?? rules.termDays,
        method: e.method,
        pool: e.pool ?? 'all',
        powers: [...(e.powers ?? [])],
        mandate: e.mandate,
        adoptedAt,
      });
      removed.delete(id);
    }
    for (const g of (change.powerGrants as any[] | undefined) ?? []) {
      const id = canonicalRoleId(g.roleId, proposalId);
      const role = byId.get(id);
      if (!role) continue;
      for (const p of g.powers as PowerId[]) if (!role.powers.includes(p)) role.powers.push(p);
    }
    for (const rm of (change.roleRemovals as any[] | undefined) ?? []) {
      const id = canonicalRoleId(rm.roleId, proposalId);
      byId.delete(id);
      removed.add(id);
    }
  }
  return [...byId.values()];
}

/** Payload roleIds can be written short (`facilitator` — namespaced by
 *  the adopting proposal) or already canonical (`prop|facilitator`). */
export function canonicalRoleId(roleId: string, proposalId: string): string {
  return roleId.includes('|') ? roleId : `${proposalId}|${roleId}`;
}

/* ------------------------------------------------------------------ */
/* Terms and selections                                                */
/* ------------------------------------------------------------------ */

export type SelectionPhase =
  | 'waiting-seed'     // open, draw computable after the 24h seed window
  | 'nominations'      // election method, nominations window running
  | 'nominations-reopen'
  | 'election-pending' // accepted nominees > seats, poll written or due
  | 'election-open'
  | 'asking'           // lot/rotation: candidates being asked in order
  | 'filled'
  | 'vacant';          // everyone refused / no candidates

export interface DrawCandidate {
  accountId: string;
  askedAt: number | null;   // null until the draw reached them
  state: 'waiting' | 'asked' | 'accepted' | 'refused' | 'expired';
}

export interface Selection {
  kind: 'scheduled' | 'vacancy';
  openAt: number;
  seedAt: number;            // openAt + 24h (or adoption for term 1)
  seed: string;
  pool: string[];            // draw order source, pre-penalty
  order: string[];           // drawOrder result (rotation: full order)
  candidates: DrawCandidate[];
  filled: string[];          // accountIds seated by this selection
  phase: SelectionPhase;
  /** Election-method bookkeeping. */
  acceptedNominees?: string[];
  electionPollId?: string;
}

export interface RoleTerm {
  roleId: string;
  term: number;
  start: number;
  end: number;
  holders: { accountId: string; seat: number; since: number }[];
  state: 'selecting' | 'filled' | 'vacant' | 'ended';
  selections: Selection[];
}

const DAY = 86_400_000;

function hashOf(cids: string[]): string {
  return bytesToHex(sha256(utf8ToBytes([...cids].sort().join(','))));
}

/** The seed for a term-1 selection: sha256 of the sorted counted
 *  ballot cids of the vote that adopted the role. */
async function termOneSeed(
  view: ReplicaView, def: RoleDef, adopted: AdoptedChange[],
): Promise<string> {
  const change = adopted.find((a) =>
    ((a.change.roles as any[] | undefined) ?? [])
      .some((e) => canonicalRoleId(e.roleId, a.proposalId) === def.roleId));
  if (!change) return hashOf([]);
  const poll = await decisionPoll(view, change.proposalId);
  if (!poll) return hashOf([]);
  if (poll.data.anonymous === true) {
    const tally = await anonTally(
      view, 'poll', poll.data.id, (poll.data.endDate ? Date.parse(poll.data.endDate) : 0) + 1);
    return hashOf(tally.choices.map((c) => c.cid));
  }
  const ballots = await pollBallots(view, poll.data.id);
  return hashOf(ballots.map((b) => b.cid));
}

/** Seed for a later selection: sha256 of sorted cids of community-log
 *  entries timestamped in the 24 h after the selection opened. */
async function windowSeed(
  view: ReplicaView, communityId: string, openAt: number,
): Promise<string> {
  const entries = await logEntries(view, communityId);
  const cids = entries
    .filter((e) => (e.timestamp ?? 0) >= openAt && (e.timestamp ?? 0) < openAt + DAY)
    .map((e) => e.cid);
  return hashOf(cids);
}

/** Members eligible for a draw at `at`: joined members, or volunteers
 *  (current accepted role-volunteer heads) when the pool says so. */
async function drawPool(
  view: ReplicaView, def: RoleDef, at: number,
): Promise<string[]> {
  const members = [...(await membersOf(view, def.communityId, at)).keys()].sort();
  if (def.pool !== 'volunteers') return members;
  const volunteers = (await view.heads('role-volunteer', (d) =>
    d.roleId === def.roleId && d.communityId === def.communityId))
    .filter((r) => (r.timestamp ?? 0) <= at && r.data.volunteering === true)
    .map((r) => r.data.authorId);
  const set = new Set(volunteers);
  return members.filter((m) => set.has(m));
}

/** Build the ask-order for a selection: drawOrder over the pool, with
 *  previous-term holders pushed to the end unless everyone else is
 *  already exhausted (governance 5.6 step 3). */
function askOrder(seed: string, pool: string[], prevHolders: string[]): string[] {
  const order = drawOrder(seed, pool);
  const prev = new Set(prevHolders);
  if (order.every((id) => prev.has(id))) return order;
  return [...order.filter((id) => !prev.has(id)), ...order.filter((id) => prev.has(id))];
}

/** Walk the draw: first unanswered candidate is 'asked' at `now` until
 *  the refusal window lapses; responses mark candidates. */
function walkDraw(
  order: string[], responses: Map<string, { accepted: boolean; at: number }>,
  drawAt: number, refusalMs: number, now: number, seatsWanted: number,
  rotationStart = 0,
): { candidates: DrawCandidate[]; filled: string[] } {
  const candidates: DrawCandidate[] = order.map((accountId) => ({
    accountId, askedAt: null, state: 'waiting',
  }));
  const filled: string[] = [];
  let askedAt = drawAt;
  let idx = rotationStart % Math.max(1, order.length);
  let walked = 0;
  while (filled.length < seatsWanted && walked < order.length) {
    const c = candidates[idx];
    const res = responses.get(c.accountId);
    if (res?.accepted === true) {
      c.askedAt = askedAt; c.state = 'accepted';
      filled.push(c.accountId);
      askedAt = res.at;
      idx = (idx + 1) % order.length; walked++;
      continue;
    }
    if (res?.accepted === false) {
      c.askedAt = askedAt; c.state = 'refused';
      askedAt = res.at;
      idx = (idx + 1) % order.length; walked++;
      continue;
    }
    // No response — still being asked, or already timed out.
    if (now >= askedAt + refusalMs) {
      c.askedAt = askedAt; c.state = 'expired';
      askedAt = askedAt + refusalMs;
      idx = (idx + 1) % order.length; walked++;
      continue;
    }
    c.askedAt = askedAt; c.state = 'asked';
    break;
  }
  return { candidates, filled };
}

/** Draw responses for one selection (seat-scoped: a response answers
 *  the selection `seat` — 0 for the scheduled selection, 1..n for
 *  vacancy fills in opening order — so an earlier draw's answers never
 *  re-fill a vacated seat). */
async function drawResponses(
  view: ReplicaView, roleId: string, term: number, seat: number, at: number,
): Promise<Map<string, { accepted: boolean; at: number }>> {
  const heads = await view.heads('draw-response', (d) =>
    d.roleId === roleId && d.term === term && d.seat === seat);
  const map = new Map<string, { accepted: boolean; at: number }>();
  for (const h of heads) {
    if ((h.timestamp ?? 0) > at) continue;
    map.set(h.data.authorId, { accepted: h.data.accepted === true, at: h.timestamp ?? 0 });
  }
  return map;
}

/** Vacancy events: resignation by a term holder, removal vote passed,
 *  or a holder leaving the community. */
async function vacancyEvents(
  view: ReplicaView, def: RoleDef, term: number,
  holders: { accountId: string; since: number }[], at: number,
): Promise<{ accountId: string; at: number }[]> {
  const out: { accountId: string; at: number }[] = [];
  for (const h of holders) {
    const res = await view.head('resignation', `${def.roleId}|${term}|${h.accountId}`);
    if (res && (res.timestamp ?? 0) <= at) out.push({ accountId: h.accountId, at: res.timestamp ?? 0 });
    const m = (await membersOf(view, def.communityId, at)).get(h.accountId);
    if (m === undefined) out.push({ accountId: h.accountId, at });
  }
  // Removal polls passed for a holder of this role+term.
  const removalPolls = await view.heads('poll', (d) =>
    stageOfPollId(d.proposalId, d.id)?.stage === 'removal');
  for (const p of removalPolls) {
    const proposal = await view.head('proposal', p.data.proposalId);
    const rem = proposal?.data?.removal;
    if (!rem || rem.roleId !== def.roleId) continue;
    if (!holders.some((h) => h.accountId === rem.holderId)) continue;
    if (await removalPassed(view, proposal!, def.communityId, at)) {
      const end = await effectiveEnd(view, p);
      out.push({ accountId: rem.holderId, at: Number.isFinite(end) ? end : (p.timestamp ?? 0) });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** A removal poll passes with >= removalThresholdPercent of valid
 *  votes AND turnout >= removalTurnoutPercent of members at open (D11). */
export async function removalPassed(
  view: ReplicaView, proposal: SignedObject<any>, communityId: string, at?: number,
): Promise<boolean> {
  const polls = (await view.heads('poll', (d) => d.proposalId === proposal.data.id))
    .filter((p) => stageOfPollId(proposal.data.id, p.data.id)?.stage === 'removal');
  if (!polls.length) return false;
  const poll = polls.sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0))[0];
  const pd = poll.data;
  const now = at ?? Date.now();
  const closed = pd.status === 'CLOSED' || pd.status === 'ARCHIVED' ||
    (await effectiveEnd(view, poll)) <= now;
  if (!closed) return false;
  const rules = await effectiveRules(view, communityId, poll.timestamp ?? 0);
  const tally = await anonTally(view, 'poll', pd.id, now);
  const optIds = new Map((pd.options ?? []).map((o: any) => [o.id, o.text]));
  let forCount = 0, againstCount = 0;
  for (const c of tally.choices) {
    const text = c.selections?.[0] !== undefined ? optIds.get(c.selections[0]) : undefined;
    if (text === 'For') forCount++;
    else if (text === 'Against') againstCount++;
  }
  const valid = forCount + againstCount;
  const membersAtOpen = (await membersOf(view, communityId, poll.timestamp ?? 0)).size;
  if (valid * 100 < (pd.eligibleVoterIds?.length ?? membersAtOpen) * rules.removalTurnoutPercent) {
    return false;
  }
  return forCount * 100 >= valid * rules.removalThresholdPercent && valid > 0;
}

/** Accepted nominees for a term's election (self-nominations accept
 *  immediately; others need the nominee's `nomination-response`). */
export async function acceptedNominees(
  view: ReplicaView, roleId: string, term: number, at: number,
): Promise<string[]> {
  const noms = (await view.heads('nomination', (d) => d.roleId === roleId && d.term === term))
    .filter((n) => (n.timestamp ?? 0) <= at)
    .sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
  const out: string[] = [];
  for (const n of noms) {
    const nomineeId = n.data.nomineeId as string;
    if (n.data.authorId === nomineeId) { out.push(nomineeId); continue; }
    const resp = await view.head('nomination-response',
      `${roleId}|t${term}|${nomineeId}|response`);
    if (resp && (resp.timestamp ?? 0) <= at && resp.data.accepted === true &&
        resp.data.authorId === nomineeId) out.push(nomineeId);
  }
  return [...new Set(out)].sort();
}

/** The single source of an election poll's outcome: the ranked tally
 *  over the poll's option ids — rankedChoice for 1 seat, STV for
 *  several (D9). The poll API's ranked result and the role's `filled`
 *  holders both derive from this, so a multi-seat election can never
 *  show a single-winner result beside two filled seats. */
export async function electionPollTally(
  view: ReplicaView, poll: SignedObject<any>, at?: number,
): Promise<TallyResult | null> {
  const pd = poll.data;
  const now = at ?? Date.now();
  const closed = pd.status === 'CLOSED' || pd.status === 'ARCHIVED' ||
    (await effectiveEnd(view, poll)) <= now;
  if (!closed) return null;
  const roleId = pd.proposalId as string;
  const communityId = pd.communityId as string;
  const def = typeof roleId === 'string' && typeof communityId === 'string'
    ? (await rolesOf(view, communityId)).find((r) => r.roleId === roleId)
    : undefined;
  const seats = def?.seats ?? 1;
  const tally = await anonTally(view, 'poll', pd.id, now);
  const optionIds = (pd.options ?? []).map((o: any) => o.id as string);
  const ballots: Ballot[] = tally.choices.map((c) => ({
    ranked: c.ranking ?? c.selections ?? [],
  }));
  return seats <= 1
    ? rankedChoice(ballots, { candidateIds: optionIds })
    : stv(ballots, { candidateIds: optionIds, seats, tieSeed: pd.id });
}

/** Election winners as account ids: electionPollTally decides which
 *  option ids won; each option's text carries the nominee's id. */
export async function electionResult(
  view: ReplicaView, def: RoleDef, term: number, seats: number, at?: number,
): Promise<{ winners: string[]; explanation: string } | null> {
  const pollId = `${def.roleId}|t${term}|election`;
  const poll = await view.head('poll', pollId);
  if (!poll) return null;
  const res = await electionPollTally(view, poll, at);
  if (!res) return null;
  const optIds = new Map(
    (poll.data.options ?? []).map((o: any) => [o.id, o.text as string]));
  return {
    winners: res.winners
      .map((id) => optIds.get(id))
      .filter((x): x is string => typeof x === 'string'),
    explanation: res.explanation,
  };
}

/**
 * All terms of a role with their holders — the heart of 5d. Term 1
 * starts at adoption; term n+1 at term n end. Each term's selections
 * (scheduled + one per vacancy) run the role's method.
 */
export async function roleTerms(
  view: ReplicaView, roleId: string, at?: number,
): Promise<RoleTerm[]> {
  const now = at ?? Date.now();
  const communityId = await findRoleCommunity(view, roleId);
  if (!communityId) return [];
  const roles = await rolesOf(view, communityId);
  const def = roles.find((r) => r.roleId === roleId);
  if (!def) return [];
  const rules = await effectiveRules(view, communityId, now);
  const adopted = await adoptedRuleChanges(view, communityId);
  const seed1 = await termOneSeed(view, def, adopted);

  const terms: RoleTerm[] = [];
  const rotationOrder = def.method === 'rotation'
    ? askOrder(seed1, await drawPool(view, def, def.adoptedAt), [])
    : [];

  for (let n = 1; ; n++) {
    const start = n === 1 ? def.adoptedAt : terms[n - 2].end;
    const end = start + def.termDays * DAY;
    if (start > now && n > 1) break; // only open terms and the selecting one
    const prevHolders = terms[n - 2]?.holders.map((h) => h.accountId) ?? [];

    const selections = await buildSelections(
      view, def, n, start, now, rules, seed1, rotationOrder, prevHolders);
    const holders: { accountId: string; seat: number; since: number }[] = [];
    for (const s of selections) for (const a of s.filled) {
      holders.push({ accountId: a, seat: holders.length, since: s.openAt });
    }
    // Drop vacated holders; vacancy selections (already in the list)
    // backfill them.
    const vacated = new Set((await vacancyEvents(view, def, n, holders, now))
      .map((v) => v.accountId));
    const liveHolders = holders.filter((h) => !vacated.has(h.accountId));
    const filled = liveHolders.length >= def.seats;
    const state: RoleTerm['state'] =
      end <= now ? 'ended'
        : filled ? 'filled'
        : selections.some((s) => s.phase !== 'filled' && s.phase !== 'vacant')
          ? 'selecting' : 'vacant';
    terms.push({ roleId, term: n, start, end, holders: liveHolders, state, selections });
    if (end > now) break; // current term is the last one worth listing
    if (n > 100) break;
  }
  return terms;
}

async function findRoleCommunity(view: ReplicaView, roleId: string): Promise<string | null> {
  const proposal = await view.head('proposal', roleId.split('|')[0]);
  return proposal?.data?.communityId ?? null;
}

/** Build a term's selections: the scheduled one plus one per vacancy. */
async function buildSelections(
  view: ReplicaView, def: RoleDef, term: number, termStart: number, now: number,
  rules: ResolvedCommunityRules, seed1: string, rotationOrder: string[],
  prevHolders: string[],
): Promise<Selection[]> {
  const selections: Selection[] = [];
  const refusalMs = rules.drawRefusalHours * 3600_000;
  const openAt = term === 1
    ? termStart
    : termStart - rules.selectionLeadDays * DAY; // opens before the term starts
  // For term 1 the seed is the adopting vote's ballots; later terms and
  // vacancies use the 24h community-log window after opening.
  const seedAt = term === 1 ? termStart : openAt + DAY;
  const seed = term === 1 ? seed1 : await windowSeed(view, def.communityId, openAt);
  const pool = await drawPool(view, def, openAt);
  const order = def.method === 'rotation'
    ? rotationOrder
    : askOrder(seed, pool, prevHolders);
  const responses = await drawResponses(view, def.roleId, term, 0, now);

  const sel: Selection = {
    kind: 'scheduled', openAt, seedAt, seed, pool, order,
    candidates: [], filled: [], phase: 'waiting-seed',
  };

  if (def.method === 'election') {
    const nomClose = openAt + rules.nominationHours * 3600_000;
    sel.acceptedNominees = await acceptedNominees(view, def.roleId, term, now);
    sel.electionPollId = `${def.roleId}|t${term}|election`;
    const result = await electionResult(view, def, term, def.seats, now);
    if (result) { sel.filled = result.winners; sel.phase = 'filled'; }
    else {
      const poll = await view.head('poll', sel.electionPollId);
      if (poll) sel.phase = 'election-open';
      else if (now < nomClose) sel.phase = 'nominations';
      else if (sel.acceptedNominees.length > def.seats) sel.phase = 'election-pending';
      else if (sel.acceptedNominees.length === def.seats) {
        sel.filled = [...sel.acceptedNominees]; sel.phase = 'filled';
      } else {
        // Fewer: nominations reopen once, then the rest goes by lot.
        const reopenClose = nomClose + rules.nominationHours * 3600_000;
        if (now < reopenClose) sel.phase = 'nominations-reopen';
        else {
          const drawAt = reopenClose + DAY; // seed window after the reopen
          // Accepted nominees already hold seats — they can never be
          // drawn for another seat in the same term.
          const seated = new Set(sel.acceptedNominees ?? []);
          const lotOrder = askOrder(
            await windowSeed(view, def.communityId, reopenClose),
            (await drawPool(view, def, reopenClose))
              .filter((a) => !seated.has(a)),
            prevHolders);
          const { candidates, filled } = walkDraw(
            lotOrder, responses, now < drawAt ? Infinity : drawAt, refusalMs, now,
            def.seats - (sel.acceptedNominees?.length ?? 0));
          sel.filled = [...(sel.acceptedNominees ?? []), ...filled];
          sel.candidates = candidates;
          sel.phase = now < drawAt ? 'waiting-seed'
            : filled.length >= def.seats - (sel.acceptedNominees?.length ?? 0)
              ? 'filled' : candidates.some((c) => c.state === 'asked') ? 'asking' : 'vacant';
          if (sel.filled.length >= def.seats) sel.phase = 'filled';
        }
      }
    }
    selections.push(sel);
  } else {
    // lot or rotation — same ask/refuse walk; rotation starts at the
    // term's offset in the shared term-1 order.
    const drawAt = term === 1 ? openAt : seedAt;
    const start = def.method === 'rotation' ? (term - 1) * def.seats : 0;
    const { candidates, filled } = walkDraw(
      order, responses, now < drawAt ? Infinity : drawAt, refusalMs, now,
      def.seats, start);
    sel.candidates = candidates;
    sel.filled = filled;
    sel.phase = now < drawAt ? 'waiting-seed'
      : filled.length >= def.seats ? 'filled'
      : candidates.some((c) => c.state === 'asked') ? 'asking' : 'vacant';
    selections.push(sel);
  }

  // Vacancies: one extra selection per vacated seat, opened at once.
  const holdersBefore = selections.flatMap((s) => s.filled)
    .map((accountId) => ({ accountId, since: openAt }));
  const vacancies = await vacancyEvents(view, def, term, holdersBefore, now);
  // Anyone still holding a seat this term is excluded from a vacancy
  // draw — a member must never hold two seats of one role at once.
  // (Vacated members stay in the pool but at the very end, after
  // previous-term holders: they may always refuse again, but silence
  // can't re-seat them behind anyone else's back.)
  const vacatedIds = new Set(vacancies.map((v) => v.accountId));
  const seated = new Set(
    holdersBefore.map((h) => h.accountId).filter((a) => !vacatedIds.has(a)));
  for (let vi = 0; vi < vacancies.length; vi++) {
    const v = vacancies[vi];
    const vOpen = v.at;
    const vSeedAt = vOpen + DAY;
    const vOrder = askOrder(
      await windowSeed(view, def.communityId, vOpen),
      (await drawPool(view, def, vOpen)).filter((a) => !seated.has(a)),
      [...prevHolders, ...vacatedIds]);
    const { candidates, filled } = walkDraw(
      vOrder, await drawResponses(view, def.roleId, term, vi + 1, now),
      now < vSeedAt ? Infinity : vSeedAt, refusalMs, now, 1);
    for (const a of filled) seated.add(a);
    selections.push({
      kind: 'vacancy', openAt: vOpen, seedAt: vSeedAt,
      seed: hashOf([]), pool: vOrder, order: vOrder, candidates,
      filled, phase: now < vSeedAt ? 'waiting-seed'
        : filled.length ? 'filled'
        : candidates.some((c) => c.state === 'asked') ? 'asking' : 'vacant',
    });
  }
  return selections;
}

/** Current holders across open terms: accountId → roleIds held. */
export async function currentHolders(
  view: ReplicaView, communityId: string, at?: number,
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  for (const role of await rolesOf(view, communityId, at)) {
    const terms = await roleTerms(view, role.roleId, at);
    const current = terms[terms.length - 1];
    for (const h of current?.holders ?? []) {
      out.set(h.accountId, [...(out.get(h.accountId) ?? []), role.roleId]);
    }
  }
  return out;
}

/** Does accountId currently hold `power` in this community? Enforcement
 *  rule (5.8): once a power is granted to a role, only that role's
 *  current holders may perform the action. */
export async function holdsPower(
  view: ReplicaView, communityId: string, accountId: string,
  power: PowerId, at?: number,
): Promise<boolean> {
  const roles = (await rolesOf(view, communityId, at)).filter((r) => r.powers.includes(power));
  for (const role of roles) {
    const terms = await roleTerms(view, role.roleId, at);
    const current = terms[terms.length - 1];
    if (current?.holders.some((h) => h.accountId === accountId)) return true;
  }
  return false;
}

/** Is `power` granted to any role in this community? (When nothing is
 *  granted, behaviour stays as today — anyone permitted may act.) */
export async function powerGranted(
  view: ReplicaView, communityId: string, power: PowerId, at?: number,
): Promise<boolean> {
  return (await rolesOf(view, communityId, at)).some((r) => r.powers.includes(power));
}

/* ------------------------------------------------------------------ */
/* Due polls the duty tick must write                                   */
/* ------------------------------------------------------------------ */

export interface DueRolePoll {
  kind: 'election' | 'removal';
  /** Poll id: `${roleId}|t${term}|election` or `${proposalId}|removal`. */
  id: string;
  stage: 'election' | 'removal';
  /** The poll record's proposalId field (the roleId for elections). */
  proposalId: string;
  roleId?: string;
  term?: number;
  title: string;
  pollType: 'SINGLE_CHOICE' | 'RANKED_CHOICE';
  options: { id: string; text: string }[];
  endMs: number;
}

/**
 * The role-flow polls due right now in one community:
 * - a removal proposal (payload `{removal:{roleId,holderId}}`) with no
 *   removal poll yet → the 72h anonymous For/Against removal vote;
 * - a rules-run election whose nominations closed with more accepted
 *   nominees than seats and no election poll yet → the ranked ballot.
 */
export async function dueRolePolls(
  view: ReplicaView, communityId: string, now = Date.now(),
): Promise<DueRolePoll[]> {
  const rules = await effectiveRules(view, communityId, now);
  if (rules.decisionMethod === 'classic') return [];
  const out: DueRolePoll[] = [];

  // Removal proposals → removal polls (any member's device writes it).
  const removalProposals = await view.heads('proposal', (d) =>
    d.communityId === communityId && d.removal &&
    typeof d.removal.roleId === 'string' && typeof d.removal.holderId === 'string');
  for (const p of removalProposals) {
    const pollId = `${p.data.id}|removal`;
    if (await view.head('poll', pollId)) continue;
    // Human title: the role's display name, never ids; the holder's name
    // is rendered at display time from their id (names change).
    const def = (await rolesOf(view, communityId, now))
      .find((r) => r.roleId === p.data.removal.roleId);
    out.push({
      kind: 'removal', id: pollId, stage: 'removal',
      proposalId: p.data.id,
      title: def ? `Remove a ${def.name}` : 'Remove a role holder',
      pollType: 'SINGLE_CHOICE',
      options: [
        { id: `${pollId}|opt0`, text: 'For' },
        { id: `${pollId}|opt1`, text: 'Against' },
      ],
      endMs: now + 72 * 3600_000,
    });
  }

  // Election method roles → the ranked vote after nominations close.
  for (const def of (await rolesOf(view, communityId, now)).filter((r) => r.method === 'election')) {
    const terms = await roleTerms(view, def.roleId, now);
    for (const t of terms) {
      if (t.end <= now) continue;
      const sel = t.selections.find((s) => s.kind === 'scheduled');
      if (!sel || sel.phase !== 'election-pending') continue;
      const pollId = `${def.roleId}|t${t.term}|election`;
      if (await view.head('poll', pollId)) continue;
      const nominees = (sel.acceptedNominees ?? []).slice().sort();
      out.push({
        kind: 'election', id: pollId, stage: 'election',
        proposalId: def.roleId, roleId: def.roleId, term: t.term,
        title: `Election: ${def.name}, term ${t.term}`,
        pollType: 'RANKED_CHOICE',
        options: nominees.map((n, i) => ({ id: `${pollId}|opt${i}`, text: n })),
        endMs: now + 72 * 3600_000,
      });
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Reports and representatives                                         */
/* ------------------------------------------------------------------ */

/** A mandate role owes reports; overdue after reportReminderDays (5.9). */
export async function needsReport(
  view: ReplicaView, communityId: string, at?: number,
): Promise<{ roleId: string; holderId: string; since: number }[]> {
  const now = at ?? Date.now();
  const rules = await effectiveRules(view, communityId, now);
  const out: { roleId: string; holderId: string; since: number }[] = [];
  for (const role of (await rolesOf(view, communityId, at)).filter((r) => r.mandate)) {
    const current = (await roleTerms(view, role.roleId, at)).pop();
    for (const h of current?.holders ?? []) {
      const head = await view.head('role-report', `${role.roleId}|${h.accountId}`);
      const last = head?.timestamp ?? h.since;
      if (elapsedSince(now, last) > rules.reportReminderDays * DAY) {
        out.push({ roleId: role.roleId, holderId: h.accountId, since: last });
      }
    }
  }
  return out;
}

/** The rotating chair of a body (seats > 1): holders in draw order,
 *  chair = order[term-1 mod seats] (5.9). */
export function chairOf(term: RoleTerm): string | null {
  if (term.holders.length <= 1) return term.holders[0]?.accountId ?? null;
  const order = drawOrder(`${term.roleId}|t${term.term}|chair`,
    term.holders.map((h) => h.accountId));
  return order[(term.term - 1) % order.length];
}

/* ------------------------------------------------------------------ */
/* Display names (ADR 078; 5h reuses this helper)                       */
/* ------------------------------------------------------------------ */

/** Profile display name; when `peers` hold the same name, append the
 *  account's ID tag so two "Alex" never look identical. Thin wrapper
 *  over the 5h `displayNames` resolver (ADR 078). */
export async function displayNameWithTag(
  view: ReplicaView, accountId: string, peers: string[],
): Promise<string> {
  return (await displayNames(view, [accountId, ...peers])).get(accountId)!;
}
