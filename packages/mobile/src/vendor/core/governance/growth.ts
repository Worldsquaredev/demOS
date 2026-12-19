/**
 * Governance 5a (ADR 066): growth suggestions — fixed rules that surface
 * in the Activity feed as a community's joined membership crosses the
 * section 3.9 thresholds and stays there 14 days. The response-rate
 * triggers in that table are part 5b and are not here.
 *
 * A suggestion disappears once its payload is already in effect, and
 * once one member proposes it (`fromSuggestion: <id>`) every other
 * member sees that proposal instead — the chance to second it.
 */
import type { CommunityRulebook } from '../records/rules';
import type { ReplicaView } from '../records/types';
import { decisionPoll, effectiveRules, membersOf, placeOf } from '../records/views';
import { checkRulebook } from '../records/guardrails';
import { effectiveEnd, stageTally } from './flow';

export const GROWTH_HOLD_MS = 14 * 24 * 3600 * 1000;

export interface GrowthSuggestion {
  /** Stable id — carried as `fromSuggestion` on the proposal it creates. */
  id: string;
  /** Joined-member count that arms the trigger. */
  level: number;
  /** Feed tile title. */
  title: string;
  /** What the proposal would change, in plain words. */
  summary: string;
  /** Why demOS suggests it at this size (section 3.9). */
  reason: string;
  ruleChange: CommunityRulebook;
  /** Id of the proposal that already carries this suggestion, when one
   *  exists — the feed links to it ("Second this") instead of offering
   *  a fresh copy. */
  takenBy?: string;
}

interface GrowthTrigger {
  level: number;
  title: string;
  summary: string;
  reason: string;
  ruleChange: CommunityRulebook;
}

/** The membership triggers of section 3.9. Levels fire once each —
 *  taking a suggestion up writes `fromSuggestion` on the proposal, so
 *  the trigger never offers a second copy. */
export const GROWTH_TRIGGERS: readonly GrowthTrigger[] = [
  {
    level: 10,
    title: 'Lighten the agenda bar',
    summary: 'One second to get onto the agenda; response window 7 days',
    reason: 'Silence as agreement weakens as a group grows: silence from disengaged members is apathy, not consent.',
    ruleChange: { agendaBar: 'one-second', secondsRequired: 1, responseWindowHours: 168 },
  },
  {
    level: 25,
    title: 'Switch to majority decisions',
    summary: 'Majority vote after a 3-day discussion, instead of consent',
    reason: 'Consent with silence-as-yes does not scale.',
    ruleChange: { decisionMethod: 'majority', discussionPeriodDays: 3 },
  },
  {
    level: 50,
    title: 'Share the agenda and challenge bars',
    summary: 'Seconds as 2 percent of members; challenge by 1 percent of members',
    reason: 'Swiss-style values. The elected or drawn council with a rotating chair arrives with roles.',
    ruleChange: { agendaBar: 'percent', secondsPercent: 2, challengeSupporters: 1 },
  },
  {
    level: 150,
    title: 'Count council seats proportionally',
    summary: 'Single transferable vote when several seats are filled at once',
    reason: 'Large groups benefit from a small deliberating body; citizens’ panel review of rule changes arrives with a later part.',
    ruleChange: { electionCountingMulti: 'stv' },
  },
  {
    level: 500,
    title: 'Fix the voting length',
    summary: 'A fixed voting length in days, so decisions close on known dates',
    reason: 'Fixed dates make decisions predictable, as Swiss federal votes on set Sundays do. A participatory budgeting template arrives with a later part.',
    ruleChange: { votingDays: 7 },
  },
];

/** A level that was taken up once and died: the proposal was archived,
 *  or its decision poll closed without the payload taking effect (this
 *  point is only reached when the payload is not already the effective
 *  rulebook — an adopted change hides the suggestion earlier). */
async function suggestionDead(
  view: ReplicaView, proposal: { data: any }, now: number,
): Promise<boolean> {
  if (proposal.data.status === 'archived') return true;
  const poll = await decisionPoll(view, String(proposal.data.id ?? proposal.data.proposalId));
  if (!poll) return false;
  const pd = poll.data;
  return pd.status === 'CLOSED' || pd.status === 'ARCHIVED' ||
    (pd.endDate !== undefined && Date.parse(pd.endDate) <= now);
}

/** 5b/K (section 3.9): response-rate triggers. Three closed consent
 *  polls in a row where under half of the electorate responded →
 *  suggest a week-long window or majority decisions. Three consent
 *  rounds in a row that produced objections → suggest
 *  agreement-then-vote. Each fires once per community through the same
 *  `fromSuggestion` / dead-proposal mechanics as the size triggers. */
const RATE_TRIGGERS: readonly (GrowthTrigger & { rateId: string })[] = [
  {
    rateId: 'growth-response-window', level: 0,
    title: 'Give members longer to respond',
    summary: 'Response window of 7 days instead of the current length',
    reason: 'Three decisions in a row closed with under half the members responding. A longer window is the gentler fix.',
    ruleChange: { responseWindowHours: 168 },
  },
  {
    rateId: 'growth-response-method', level: 0,
    title: 'Switch to majority decisions',
    summary: 'Majority vote after a discussion period, instead of consent',
    reason: 'Three decisions in a row closed with under half the members responding. Consent needs most members to answer; a majority vote does not.',
    ruleChange: { decisionMethod: 'majority' },
  },
  {
    rateId: 'growth-objection-turn', level: 0,
    title: 'Try agreement with changes',
    summary: 'Members can agree conditionally instead of only consenting or objecting',
    reason: 'Three decisions in a row met objections. Agreement with changes gives objecting members a middle option.',
    ruleChange: { decisionMethod: 'agreement-then-vote' },
  },
];

export async function growthSuggestions(
  view: ReplicaView, communityId: string, now: number,
): Promise<GrowthSuggestion[]> {
  if (communityId === 'global') return [];
  // Round three: a place group's rulebook is fixed, so rule-change
  // suggestions could never be adopted there.
  if (await placeOf(view, communityId, now)) return [];
  const [membersNow, membersThen] = await Promise.all([
    membersOf(view, communityId, now),
    membersOf(view, communityId, now - GROWTH_HOLD_MS),
  ]);
  const resolved = await effectiveRules(view, communityId).catch(() => null) as
    Record<string, unknown> | null;
  const proposals = await view.heads('proposal', (d: any) => d.communityId === communityId);
  const out: GrowthSuggestion[] = [];
  for (const t of GROWTH_TRIGGERS) {
    if (membersNow.size < t.level || membersThen.size < t.level) continue;
    if (checkRulebook(t.ruleChange).length) continue;
    // Hidden once its whole payload is already the effective rulebook.
    if (resolved && Object.entries(t.ruleChange)
      .every(([k, v]) => resolved[k] === v)) continue;
    const id = `growth-${t.level}`;
    const taken = proposals.find((p) => p.data.fromSuggestion === id);
    // Levels fire once: a dead proposal retires the level entirely —
    // no fresh copy, and no "Second this" on a dead proposal.
    if (taken && (await suggestionDead(view, taken, now))) continue;
    out.push({
      id, level: t.level, title: t.title, summary: t.summary,
      reason: t.reason, ruleChange: t.ruleChange,
      ...(taken ? { takenBy: String(taken.data.id ?? taken.data.proposalId) } : {}),
    });
  }

  // Response-rate triggers (5b/K): closed consent polls newest first.
  const consentPolls = (await view.heads('poll',
    (d: any) => d.communityId === communityId && d.stage === 'consent' && d.pollType === 'CONSENT'));
  const closedConsent: { poll: typeof consentPolls[number]; end: number }[] = [];
  for (const p of consentPolls) {
    const end = await effectiveEnd(view, p).catch(() => Infinity);
    if (Number.isFinite(end) && end <= now) closedConsent.push({ poll: p, end });
  }
  closedConsent.sort((a, b) => b.end - a.end);
  if (closedConsent.length >= 3) {
    const tallies: ({ eligible: number; counted: number; objections: number } | null)[] = [];
    for (const { poll } of closedConsent) {
      const eligible = Array.isArray(poll.data.eligibleVoterIds) ? poll.data.eligibleVoterIds.length : 0;
      const tally = await stageTally(view, poll, now).catch(() => null);
      tallies.push(tally && !tally.pending
        ? { eligible, counted: tally.counted, objections: tally.objections.length }
        : null);
    }
    let lowStreak = 0;
    let objectionStreak = 0;
    for (const t of tallies) {
      if (!t || !(t.eligible > 0 && t.counted * 2 < t.eligible)) break;
      lowStreak++;
    }
    for (const t of tallies) {
      if (!t || t.objections === 0) break;
      objectionStreak++;
    }
    const armed = new Set<string>();
    if (lowStreak >= 3) { armed.add('growth-response-window'); armed.add('growth-response-method'); }
    if (objectionStreak >= 3) armed.add('growth-objection-turn');
    for (const t of RATE_TRIGGERS) {
      if (!armed.has(t.rateId)) continue;
      if (checkRulebook(t.ruleChange).length) continue;
      if (resolved && Object.entries(t.ruleChange)
        .every(([k, v]) => resolved[k] === v)) continue;
      const taken = proposals.find((p) => p.data.fromSuggestion === t.rateId);
      if (taken && (await suggestionDead(view, taken, now))) continue;
      out.push({
        id: t.rateId, level: t.level, title: t.title, summary: t.summary,
        reason: t.reason, ruleChange: t.ruleChange,
        ...(taken ? { takenBy: String(taken.data.id ?? taken.data.proposalId) } : {}),
      });
    }
  }
  return out;
}
