/**
 * Community governance rules — the M2 parameter set (ADR 025a, G1
 * defaults), extended for the governance build (ADR 065-067): every key
 * of the table in docs/governance.md section 6.1 lives here once, in
 * RULE_SPECS, which the resolver, the guardrails and both apps' editors
 * all read.
 *
 * `secondsPercent` replaces the old `secondsRequired` override: the
 * effective count is always max(1, ceil(members × secondsPercent%)),
 * unless a legacy stored secondsRequired override is present.
 *
 * A stored rulebook with no `decisionMethod` resolves as 'classic': the
 * pre-0.1.6 flow (seconds, discussion, then a For/Against vote), with
 * every pre-existing key keeping its resolved value exactly (D13).
 */

export type DecisionMethod =
  | 'classic'
  | 'consent'
  | 'majority'
  | 'supermajority'
  | 'agreement-then-vote'
  | 'consensus-fallback';

export type AgendaBar = 'none' | 'one-second' | 'percent';
export type DecisionEffect = 'binding' | 'advisory';
export type ElectionCountingSingle = 'ranked' | 'approval' | 'plurality';
export type ElectionCountingMulti = 'stv' | 'approval';

export interface CommunityRulebook {
  secondsPercent?: number;
  /** legacy override — accepted for back-compat with stored rulebooks */
  secondsRequired?: number;
  secondsWindowDays?: number;
  discussionPeriodDays?: number;
  votingPeriodDays?: number;
  quorumPercent?: number;
  ruleChangeThresholdPercent?: number;
  votingCooldownDays?: number;
  referendumPercent?: number;
  referendumWindowDays?: number;
  votingDays?: number | null;

  decisionMethod?: DecisionMethod;
  agendaBar?: AgendaBar;
  responseWindowHours?: number;
  closeWhenAllResponded?: boolean;
  reminderHoursBefore?: number;
  objectionVoteHours?: number;
  objectionVoteThresholdPercent?: number;
  supermajorityPercent?: number;
  consensusRounds?: number;
  ruleChangeSeconds?: number;
  decisionEffect?: DecisionEffect;
  argumentMaxChars?: number;
  /** percent of members needed to challenge; 0 means a single member */
  challengeSupporters?: number;
  challengeWindowDays?: number;
  termDays?: number;
  selectionLeadDays?: number;
  drawRefusalHours?: number;
  electionCountingSingle?: ElectionCountingSingle;
  electionCountingMulti?: ElectionCountingMulti;
  nominationHours?: number;
  removalThresholdPercent?: number;
  removalTurnoutPercent?: number;
  powerGrantThresholdPercent?: number;
  reportReminderDays?: number;
  /** guardrail 5: naming votes. Only applies when every member consents. */
  attributedVotes?: boolean;
  /** Owner, 2026-12-21: an archived group is read-only. Adopting it needs
   *  at least two-thirds (ARCHIVE_THRESHOLD_PERCENT) whatever the group's
   *  own rule-change threshold. */
  archived?: boolean;

  /* 5d role payloads — not rulebook values; shape-checked by
   * checkRolePayload (guardrails.ts), never by RULE_SPECS. */
  roles?: {
    roleId: string; name: string; purpose: string; seats: number;
    termDays?: number; method: 'lot' | 'election' | 'rotation';
    pool?: 'all' | 'volunteers'; powers?: string[]; mandate?: string;
  }[];
  powerGrants?: { roleId: string; powers: string[] }[];
  roleRemovals?: { roleId: string }[];
}

export interface ResolvedCommunityRules {
  secondsPercent: number;
  secondsRequired: number;
  secondsWindowDays: number;
  discussionPeriodDays: number;
  votingPeriodDays: number;
  quorumPercent: number;
  ruleChangeThresholdPercent: number;
  votingCooldownDays: number;
  referendumPercent: number;
  referendumWindowDays: number;
  votingDays: number | null;

  decisionMethod: DecisionMethod;
  agendaBar: AgendaBar;
  responseWindowHours: number;
  closeWhenAllResponded: boolean;
  reminderHoursBefore: number;
  objectionVoteHours: number;
  objectionVoteThresholdPercent: number;
  supermajorityPercent: number;
  consensusRounds: number;
  ruleChangeSeconds: number;
  decisionEffect: DecisionEffect;
  argumentMaxChars: number;
  challengeSupporters: number;
  challengeWindowDays: number;
  termDays: number;
  selectionLeadDays: number;
  drawRefusalHours: number;
  electionCountingSingle: ElectionCountingSingle;
  electionCountingMulti: ElectionCountingMulti;
  nominationHours: number;
  removalThresholdPercent: number;
  removalTurnoutPercent: number;
  powerGrantThresholdPercent: number;
  reportReminderDays: number;
  attributedVotes: boolean;
  archived: boolean;
}

/** One row of the section 6.1 table, plus the keys that predate it. */
export interface RuleSpec {
  kind: 'int' | 'num' | 'enum' | 'bool';
  min?: number;
  max?: number;
  values?: readonly string[];
  /** resolved default for a community using a non-classic method */
  default: unknown;
  /** resolved default for a classic (pre-0.1.6) community */
  classicDefault: unknown;
  /** which guardrail watches this key, if the 6.1 table assigns one */
  guardrail?: 1 | 2 | 3 | 4 | 5;
  /** 'hours' | 'days' marks a window that closes a decision (guardrail 4) */
  unit?: 'hours' | 'days';
  /** stored value may be null */
  nullable?: boolean;
  label: string;
  help: string;
}

export const DECISION_METHODS: readonly DecisionMethod[] = [
  'classic', 'consent', 'majority', 'supermajority', 'agreement-then-vote', 'consensus-fallback',
];

const GUARDRAIL_NOTES: Record<number, string> = {
  1: 'Equal voice: every member can propose, respond, vote and stand. This cannot be voted away.',
  2: 'Open record: rules, decisions and results stay visible to members.',
  3: 'Rules stay changeable: this can never close the door on future rule changes.',
  4: 'Minimum notice: no decision can close in under 24 hours unless every member has responded.',
  5: 'Anonymity: named ballots take effect only if every member agrees.',
};

export const RULE_SPECS: Record<string, RuleSpec> = {
  secondsPercent: {
    kind: 'num', min: 1, max: 100, default: 2, classicDefault: 2,
    label: 'Seconds a proposal needs, as a percent of members',
    help: 'The effective count is one per fifty members (rounded up), at least one.',
  },
  secondsRequired: {
    kind: 'int', min: 1, default: 1, classicDefault: 1,
    label: 'Seconds a proposal needs, as a fixed count',
    help: 'Overrides the percent when set; a legacy stored value still applies.',
  },
  secondsWindowDays: {
    kind: 'int', min: 1, max: 365, default: 60, classicDefault: 60,
    label: 'How long gathered seconds stay valid, in days',
    help: 'Seconds older than this no longer count toward opening a vote.',
  },
  discussionPeriodDays: {
    kind: 'int', min: 0, max: 90, default: 7, classicDefault: 7,
    label: 'Discussion before a vote can open, in days',
    help: 'In the classic method a proposal must be discussed this long before any vote.',
  },
  votingPeriodDays: {
    kind: 'int', min: 1, max: 90, default: 7, classicDefault: 7, guardrail: 4, unit: 'days',
    label: 'How long a vote stays open, in days',
    help: 'At least 24 hours so every member gets a chance to take part.',
  },
  quorumPercent: {
    kind: 'int', min: 0, max: 100, default: 0, classicDefault: 0,
    label: 'Turnout quorum, percent of members',
    help: '0 means no quorum: any number of ballots decides.',
  },
  ruleChangeThresholdPercent: {
    kind: 'num', min: 51, max: 90, default: 67, classicDefault: 67, guardrail: 3,
    label: 'Share of valid ballots needed to change the rules',
    help: 'Two-thirds by default. It can never rise above 90%: rules stay changeable.',
  },
  votingCooldownDays: {
    kind: 'int', min: 0, max: 365, default: 0, classicDefault: 0,
    label: 'How long a new member waits before voting, in days',
    help: '0 means members can vote as soon as they join.',
  },
  referendumPercent: {
    kind: 'num', min: 1, max: 100, default: 1, classicDefault: 1,
    label: 'Share of members that can call a referendum',
    help: 'Percent of members whose support opens a community-wide check.',
  },
  referendumWindowDays: {
    kind: 'int', min: 1, max: 365, default: 30, classicDefault: 30,
    label: 'How long referendum support can be gathered, in days',
    help: 'The window in which the member share must be reached.',
  },
  votingDays: {
    kind: 'int', min: 1, max: 90, default: null, classicDefault: null, nullable: true,
    label: 'Fixed voting length in days, when set',
    help: 'Empty means the ordinary voting period applies.',
  },

  decisionMethod: {
    kind: 'enum', values: DECISION_METHODS, default: 'consent', classicDefault: 'classic', guardrail: 1,
    label: 'How ordinary proposals are decided',
    help: 'Consent: adopted unless someone objects. Majority or supermajority: a straight vote. Agreement-then-vote and consensus-fallback try agreement first.',
  },
  agendaBar: {
    kind: 'enum', values: ['none', 'one-second', 'percent'], default: 'none', classicDefault: 'percent', guardrail: 3,
    label: 'What a proposal needs before it can be decided',
    help: 'None: it reaches everyone at once. One second: one other member must support it. Percent: a share of members must second it.',
  },
  responseWindowHours: {
    kind: 'int', min: 24, max: 2160, default: 72, classicDefault: 168, guardrail: 4, unit: 'hours',
    label: 'How long members have to respond, in hours',
    help: 'At least 24 hours. Consent and rule-change votes stay open this long.',
  },
  closeWhenAllResponded: {
    kind: 'bool', default: true, classicDefault: false, guardrail: 4,
    label: 'Close early once every member has responded',
    help: 'A group that is all present can decide in minutes; absent members always get the full window otherwise.',
  },
  reminderHoursBefore: {
    kind: 'int', min: 0, max: 168, default: 24, classicDefault: 0,
    label: 'Reminder before the response window ends, in hours',
    help: 'Members who have not responded get a reminder this long before close. 0 switches reminders off.',
  },
  objectionVoteHours: {
    kind: 'int', min: 24, max: 720, default: 72, classicDefault: 168, guardrail: 4, unit: 'hours',
    label: 'How long the vote after an objection stays open, in hours',
    help: 'At least 24 hours.',
  },
  objectionVoteThresholdPercent: {
    kind: 'int', min: 50, max: 90, default: 50, classicDefault: 50, guardrail: 3,
    label: 'Share of valid ballots needed after an objection',
    help: '50 means more For than Against among those voting.',
  },
  supermajorityPercent: {
    kind: 'num', min: 51, max: 90, default: 67, classicDefault: 67, guardrail: 3,
    label: 'Share of valid ballots a supermajority decision needs',
    help: 'Used by the supermajority method and by the last round of consensus-fallback. It can never rise above 90%.',
  },
  consensusRounds: {
    kind: 'int', min: 1, max: 3, default: 2, classicDefault: 2,
    label: 'Consent rounds before consensus-fallback goes to a vote',
    help: 'How many revised texts get a consent round before the question falls back to a supermajority vote.',
  },
  ruleChangeSeconds: {
    kind: 'int', min: 0, max: 1, default: 1, classicDefault: 1, guardrail: 3,
    label: 'Seconds a rule change needs before its vote',
    help: '1 by default. It can never require more than one second.',
  },
  decisionEffect: {
    kind: 'enum', values: ['binding', 'advisory'], default: 'binding', classicDefault: 'binding',
    label: 'Whether decisions bind the community',
    help: 'Binding decisions take effect in the app; advisory results inform without binding.',
  },
  argumentMaxChars: {
    kind: 'int', min: 500, max: 5000, default: 1500, classicDefault: 1500, guardrail: 1,
    label: 'Maximum length of each side of an argument',
    help: 'The author and the objectors get the same space, so no side is advantaged.',
  },
  challengeSupporters: {
    kind: 'num', min: 0, max: 10, default: 0, classicDefault: 0, guardrail: 3,
    label: 'Members needed to challenge a decision, percent',
    help: '0 means a single member can challenge. At most 10% of members.',
  },
  challengeWindowDays: {
    kind: 'int', min: 0, max: 30, default: 7, classicDefault: 0,
    label: 'Days a decision can be challenged',
    help: '0 means no challenges. Pair with fast consent so someone who was away can still say wait.',
  },
  termDays: {
    kind: 'int', min: 30, max: 730, default: 182, classicDefault: 182,
    label: 'Length of a role term, in days',
    help: 'About 6 months by default: long enough to learn a role, short enough to spread roles around.',
  },
  selectionLeadDays: {
    kind: 'int', min: 0, max: 60, default: 14, classicDefault: 14,
    label: 'Days before a term ends that a new selection opens',
    help: 'Keeps roles filled without a gap.',
  },
  drawRefusalHours: {
    kind: 'int', min: 24, max: 336, default: 72, classicDefault: 72, guardrail: 4, unit: 'hours',
    label: 'Hours a drawn member has to answer, after which silence means no',
    help: 'At least 24 hours; the next member in the draw order is then asked.',
  },
  electionCountingSingle: {
    kind: 'enum', values: ['ranked', 'approval', 'plurality'], default: 'ranked', classicDefault: 'ranked',
    label: 'How a single seat is counted',
    help: 'Ranked choice by default: no spoilers, a majority winner.',
  },
  electionCountingMulti: {
    kind: 'enum', values: ['stv', 'approval'], default: 'stv', classicDefault: 'stv',
    label: 'How several seats are counted',
    help: 'Single transferable vote fills seats proportionally.',
  },
  nominationHours: {
    kind: 'int', min: 24, max: 720, default: 72, classicDefault: 72, guardrail: 4, unit: 'hours',
    label: 'How long nominations stay open, in hours',
    help: 'At least 24 hours.',
  },
  removalThresholdPercent: {
    kind: 'int', min: 51, max: 90, default: 67, classicDefault: 67,
    label: 'Share of valid ballots needed to remove a role holder',
    help: 'Two-thirds of those voting by default.',
  },
  removalTurnoutPercent: {
    kind: 'int', min: 0, max: 100, default: 50, classicDefault: 50,
    label: 'Share of all members that must vote in a removal',
    help: 'Half of all members must vote by default, so a small group cannot remove someone.',
  },
  powerGrantThresholdPercent: {
    kind: 'int', min: 51, max: 90, default: 67, classicDefault: 67,
    label: 'Share of valid ballots needed to grant a role a power',
    help: 'Two-thirds by default.',
  },
  reportReminderDays: {
    kind: 'int', min: 0, max: 365, default: 30, classicDefault: 30,
    label: 'Days between report reminders for role holders',
    help: 'Monthly by default; 0 switches the reminder off.',
  },
  attributedVotes: {
    kind: 'bool', default: false, classicDefault: false, guardrail: 5,
    label: 'Record votes under each member’s name',
    help: 'Ballots are anonymous by default. Switching to named ballots takes effect only if every member votes for it.',
  },
  archived: {
    kind: 'bool', default: false, classicDefault: false,
    label: 'Archive the group (read-only)',
    help: 'Nothing new can be added once it is archived; everything already there stays readable. Needs at least two-thirds of the votes.',
  },
};

/** Archiving a group needs at least this share of the votes (owner, 2026-12-21). */
export const ARCHIVE_THRESHOLD_PERCENT = 67;

/** The approval share a rule change needs: its group's rule-change
 *  threshold, and never less than two-thirds when it archives the group. */
export function ruleChangeThreshold(change: unknown, thresholdPercent: number): number {
  const archives = typeof change === 'object' && change !== null && (change as { archived?: unknown }).archived === true;
  return archives ? Math.max(thresholdPercent, ARCHIVE_THRESHOLD_PERCENT) : thresholdPercent;
}

export const GUARDRAIL_NOTE = GUARDRAIL_NOTES;

/** The 6.1 new-community defaults — written at community creation in 5b. */
export const NEW_COMMUNITY_RULES: CommunityRulebook = Object.fromEntries(
  Object.entries(RULE_SPECS).map(([key, spec]) => [key, spec.default]),
) as CommunityRulebook;

/**
 * Round three (ADR 079): the fixed rulebook of a place group, a group
 * that says it represents everyone in a place with its own government
 * (a city, county, state or province, country, tribal nation, or a
 * region such as the EU). Its decisions are advisory, and only the
 * settings in PLACE_ADJUSTABLE can be changed by the group (owner
 * decision 2026-12-17), so early members cannot shape the group against
 * newcomers. Majority vote after a short discussion, because consent with
 * silence-as-agreement does not scale to open membership (governance.md
 * 3.9); one second to reach the agenda; no quorum; anonymous ballots.
 */
export const PLACE_RULES: CommunityRulebook = {
  ...NEW_COMMUNITY_RULES,
  decisionMethod: 'majority',
  discussionPeriodDays: 3,
  votingPeriodDays: 7,
  agendaBar: 'one-second',
  quorumPercent: 0,
  votingCooldownDays: 0,
  challengeWindowDays: 7,
  decisionEffect: 'advisory',
  attributedVotes: false,
};

/** The only rulebook settings a place group may change by vote. */
export const PLACE_ADJUSTABLE: readonly (keyof CommunityRulebook)[] = [
  'archived', 'reminderHoursBefore', 'reportReminderDays',
];

/** The shape of a community record's place claim; null when absent or
 *  malformed. Set once at creation and immutable. */
export function placeClaim(data: Record<string, unknown> | null | undefined): { name: string } | null {
  const p = data?.place as { name?: unknown } | undefined;
  if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
  if (typeof p.name !== 'string') return null;
  const name = p.name.trim();
  if (name.length < 2 || name.length > 120 || name !== p.name) return null;
  if (Object.keys(p).some((k) => k !== 'name')) return null;
  return { name };
}

/** The sentence every result in a place group carries (ADR 079). */
export function placeAdvisoryNotice(placeName: string): string {
  return `Advisory: this shows the views of members who took part. It does not decide anything for ${placeName}.`;
}

export const DEFAULT_DISCUSSION_PERIOD_DAYS = 7;
export const DEFAULT_VOTING_PERIOD_DAYS = 7;
export const RULE_APPROVAL_THRESHOLD = 2 / 3;

const intIn = (v: unknown, min: number, max: number): number | null =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && max >= min && v <= max ? v : null;
const numIn = (v: unknown, min: number, max: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null;

function validBySpec(spec: RuleSpec, v: unknown): boolean {
  if (v === null) return spec.nullable === true;
  switch (spec.kind) {
    case 'bool': return typeof v === 'boolean';
    case 'enum': return typeof v === 'string' && (spec.values as readonly string[]).includes(v);
    case 'int': return intIn(v, spec.min ?? -Infinity, spec.max ?? Infinity) !== null;
    case 'num': return numIn(v, spec.min ?? -Infinity, spec.max ?? Infinity) !== null;
  }
}

export function resolveCommunityRules(memberCount: number, rules?: CommunityRulebook | null): ResolvedCommunityRules {
  const members = Number.isFinite(memberCount) && memberCount > 0 ? Math.floor(memberCount) : 0;
  const method: DecisionMethod =
    typeof rules?.decisionMethod === 'string' && DECISION_METHODS.includes(rules.decisionMethod)
      ? rules.decisionMethod
      : 'classic';
  const resolved = {} as Record<string, unknown>;
  for (const [key, spec] of Object.entries(RULE_SPECS)) {
    if (key === 'secondsRequired') continue; // derived below
    const stored = (rules as Record<string, unknown> | undefined)?.[key];
    resolved[key] = validBySpec(spec, stored)
      ? stored
      : (method === 'classic' ? spec.classicDefault : spec.default);
  }
  const secondsPercent = resolved.secondsPercent as number;
  resolved.secondsRequired =
    intIn(rules?.secondsRequired, 1, Number.MAX_SAFE_INTEGER) ??
    Math.max(1, Math.ceil((members * secondsPercent) / 100));
  return resolved as unknown as ResolvedCommunityRules;
}

/** Link changes are consent decisions unless the group has chosen another
 *  method: classic books never chose one, and a place group's is fixed. */
export function linksDecisionRules(rules: ResolvedCommunityRules, isPlace: boolean): ResolvedCommunityRules {
  return isPlace || rules.decisionMethod === 'classic' ? { ...rules, decisionMethod: 'consent' } : rules;
}

export function discussionEndsAt(createdAt: string | number | Date, days: number): Date {
  const start = new Date(createdAt);
  return new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
}

export function votingEndsAt(startAt: string | number | Date, days: number): Date {
  const start = new Date(startAt);
  return new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
}

/**
 * What a rule-change proposal needs before its vote can open: in a
 * non-classic community, `ruleChangeSeconds` active seconds and no
 * discussion period; a classic community keeps the ordinary seconds +
 * discussion gate. Shared so the engine and both apps agree.
 */
export function ruleChangeGate(rules: ResolvedCommunityRules): {
  secondsRequired: number;
  discussionDays: number;
} {
  if (rules.decisionMethod === 'classic') {
    return { secondsRequired: rules.secondsRequired, discussionDays: rules.discussionPeriodDays };
  }
  return { secondsRequired: rules.ruleChangeSeconds, discussionDays: 0 };
}

/** Length of a decision vote's open window in ms (non-classic rule
 * changes use `responseWindowHours`; everything else keeps
 * `votingPeriodDays`). */
export function voteWindowMs(rules: ResolvedCommunityRules, opts?: { ruleChange?: boolean }): number {
  if (opts?.ruleChange && rules.decisionMethod !== 'classic') {
    return rules.responseWindowHours * 3600_000;
  }
  return rules.votingPeriodDays * 86_400_000;
}

/** Binary For/Against decision. `approvalThreshold` is a fraction
 * (e.g. 2/3); `ruleChangeThresholdPercent` users pass
 * pct/100. Zero valid votes never passes; quorum is
 * ceil(eligible × quorumPercent%) of ballots cast. */
export function evaluateBinaryDecision(input: {
  forCount: number;
  againstCount: number;
  ballotsCast: number;
  eligibleCount: number;
  quorumPercent: number;
  approvalThreshold?: number;
}): {
  quorumRequired: number;
  quorumMet: boolean;
  approvalMet: boolean;
  passed: boolean;
  supportPercent: number;
} {
  const { forCount, againstCount, ballotsCast, eligibleCount, quorumPercent } = input;
  const threshold = input.approvalThreshold;
  const quorumRequired = Math.ceil((Math.max(0, eligibleCount) * Math.max(0, quorumPercent)) / 100);
  const quorumMet = ballotsCast >= quorumRequired;
  const valid = forCount + againstCount;
  const supportPercent = valid > 0 ? (forCount / valid) * 100 : 0;
  const approvalMet =
    valid > 0 &&
    (threshold !== undefined ? forCount / valid >= threshold : forCount > againstCount);
  return { quorumRequired, quorumMet, approvalMet, passed: quorumMet && approvalMet, supportPercent };
}
