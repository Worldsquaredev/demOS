/**
 * The "Ways to decide" catalogue (governance.md sections 3.1-3.8 and
 * 3.10). Every entry carries its evidence grade, who uses it, benefits
 * and drawbacks in the doc's own plain words; an entry is adoptable
 * only when its machinery has shipped (`BUILT_PARTS`) and its rule
 * payload passes the guardrails.
 */
import type { CommunityRulebook } from '../records/rules';
import { checkRulebook } from '../records/guardrails';

export type EvidenceGrade = 'A' | 'B' | 'C' | 'mixed';
export type BuildPart = '5a' | '5b' | '5c' | '5d';

export interface CatalogueEntry {
  id: string;
  group: string;
  name: string;
  summary: string;
  whoUses: string;
  evidenceGrade: EvidenceGrade;
  evidence: string;
  benefits: string[];
  drawbacks: string[];
  ruleChange: CommunityRulebook | null;
  requires: BuildPart;
}

/** Parts of the governance build that have shipped in this version. */
export const BUILT_PARTS = new Set<BuildPart>(['5a', '5b']);

export function adoptable(entry: CatalogueEntry): boolean {
  return (
    BUILT_PARTS.has(entry.requires) &&
    (entry.ruleChange === null || checkRulebook(entry.ruleChange).length === 0)
  );
}

export const CATALOGUE_GROUPS: { id: string; title: string }[] = [
  { id: 'agenda', title: 'Getting onto the agenda' },
  { id: 'deciding', title: 'Deciding' },
  { id: 'speed', title: 'Speed' },
  { id: 'amending', title: 'Changing a proposal' },
  { id: 'deliberation', title: 'Deliberation' },
  { id: 'choosing-people', title: 'Choosing people' },
  { id: 'after-a-decision', title: 'After a decision' },
  { id: 'accountability', title: 'Accountability of role holders' },
];

export const CATALOGUE: CatalogueEntry[] = [
  // 3.1 Getting onto the agenda
  {
    id: 'no-bar',
    group: 'agenda',
    name: 'No bar',
    summary: 'A proposal reaches everyone at once.',
    whoUses: 'Sociocracy circles, Apache projects, most small teams',
    evidenceGrade: 'C',
    evidence: 'Apache has run on "lazy consensus" for decades.',
    benefits: ['Fast', 'No gatekeeping'],
    drawbacks: ['In a large group, members drown in proposals'],
    ruleChange: null,
    requires: '5b',
  },
  {
    id: 'one-second',
    group: 'agenda',
    name: 'One second',
    summary: 'One other member must support a proposal before it can be decided.',
    whoUses: "Robert's Rules, most boards and associations",
    evidenceGrade: 'B',
    evidence: 'The standard in parliamentary procedure for over a century.',
    benefits: ['Filters proposals nobody else wants'],
    drawbacks: ['One friend is always enough'],
    ruleChange: { agendaBar: 'one-second', secondsRequired: 1 },
    requires: '5a',
  },
  {
    id: 'seconds-share',
    group: 'agenda',
    name: 'Seconds as a share of members',
    summary: 'A set share of members must support a proposal before it can be decided.',
    whoUses: "LiquidFeedback, Decidim, citizens' initiatives",
    evidenceGrade: 'B',
    evidence: 'Swiss initiatives and referendums, decades of use.',
    benefits: ['Scales with the group'],
    drawbacks: ['Can become a barrier for minorities'],
    ruleChange: { agendaBar: 'percent', secondsPercent: 2 },
    requires: '5a',
  },
  {
    id: 'supporters-window',
    group: 'agenda',
    name: 'Supporters within a window',
    summary: 'The needed support must be reached within a time, or the proposal lapses.',
    whoUses: 'Swiss initiatives (100,000 in 18 months), Decidim',
    evidenceGrade: 'B',
    evidence: 'Swiss initiatives and referendums, decades of use.',
    benefits: ['Stops stale proposals hanging around'],
    drawbacks: ['Unpopular but important issues can lapse'],
    ruleChange: { secondsWindowDays: 30 },
    requires: '5a',
  },

  // 3.2 Deciding
  {
    id: 'consent-then-vote',
    group: 'deciding',
    name: 'Consent, objection goes to a vote',
    summary: 'A proposal passes unless someone objects; an objection sends it to a vote.',
    whoUses: 'Sociocracy, Apache lazy consensus, N Street Cohousing',
    evidenceGrade: 'C',
    evidence:
      'Sociocracy studies report better inclusion and satisfaction (nonprofit and school studies, 2023); N Street has used consent with a fallback for about 25 years.',
    benefits: ['Fast for routine matters', 'Nobody can block forever'],
    drawbacks: ['Silence counts as agreement', 'People who fear seeming difficult may stay quiet'],
    ruleChange: { decisionMethod: 'consent' },
    requires: '5b',
  },
  {
    id: 'majority-vote',
    group: 'deciding',
    name: 'Majority vote',
    summary: 'More For than Against among those voting decides.',
    whoUses: 'Most organisations',
    evidenceGrade: 'B',
    evidence: 'The standard way groups vote, in long use everywhere.',
    benefits: ['Familiar', 'Explicit count'],
    drawbacks: ['Winners and losers even in small groups'],
    ruleChange: { decisionMethod: 'majority' },
    requires: '5b',
  },
  {
    id: 'supermajority',
    group: 'deciding',
    name: 'Supermajority',
    summary: 'A set share above half, such as two-thirds or three-quarters, must agree.',
    whoUses: 'Constitutions, bylaws, co-op rule changes',
    evidenceGrade: 'B',
    evidence: 'The standard for constitutional change, in long use.',
    benefits: ['Protects against narrow majorities'],
    drawbacks: ['A minority can block change'],
    ruleChange: { decisionMethod: 'supermajority', objectionVoteThresholdPercent: 67 },
    requires: '5b',
  },
  {
    id: 'agreement-then-vote',
    group: 'deciding',
    name: 'Agreement, then vote',
    summary: 'Members agree, agree with changes, or object; a vote runs only if objections remain.',
    whoUses: 'Loomio groups, many co-ops',
    evidenceGrade: 'C',
    evidence: 'Widely used in Loomio groups and co-operatives.',
    benefits: ['Proposals improve first'],
    drawbacks: ['Slowest', 'Relies on good-faith revision'],
    ruleChange: { decisionMethod: 'agreement-then-vote' },
    requires: '5b',
  },
  {
    id: 'consensus-fallback',
    group: 'deciding',
    name: 'Consensus with a fallback',
    summary:
      'Discuss until agreement; a block must be explained and the blockers help write a new proposal; after set meetings a supermajority decides.',
    whoUses: 'N Street Cohousing ("N Street method"), Quaker-influenced groups',
    evidenceGrade: 'C',
    evidence:
      'Long-running practice; cohousing studies describe pure blocking as harmful and the fallback as the fix.',
    benefits: ['Deep agreement', 'Strong buy-in'],
    drawbacks: ['Time-consuming', 'Needs commitment'],
    ruleChange: { decisionMethod: 'consensus-fallback' },
    requires: '5b',
  },
  {
    id: 'advisory-poll',
    group: 'deciding',
    name: 'Advisory poll',
    summary: 'Results inform, and bind nothing.',
    whoUses: 'Global community in demOS, consultations',
    evidenceGrade: 'B',
    evidence: 'OECD reports wide use of consultative processes.',
    benefits: ['Low stakes', 'Easy to try'],
    drawbacks: ['Can be ignored'],
    ruleChange: { decisionEffect: 'advisory' },
    requires: '5a',
  },

  // 3.3 Speed
  {
    id: 'all-responded-else-3-days',
    group: 'speed',
    name: 'All responded, else 3 days',
    summary: 'The window closes when everyone has responded, or after 3 days; a reminder the day before.',
    whoUses: 'Apache projects',
    evidenceGrade: 'C',
    evidence:
      "Apache's 72 hours; vendor data shows turnout peaks at the invitation and the final-day reminder.",
    benefits: ['A present group decides in minutes', 'Absent members get time'],
    drawbacks: ['Discussion ends the moment the last response arrives'],
    ruleChange: { responseWindowHours: 72, closeWhenAllResponded: true, reminderHoursBefore: 24 },
    requires: '5b',
  },
  {
    id: 'seven-days',
    group: 'speed',
    name: '7 days',
    summary: 'Votes stay open for 7 days.',
    whoUses: 'Common in associations',
    evidenceGrade: 'B',
    evidence: 'The common voting length in associations.',
    benefits: ['Catches weekly checkers'],
    drawbacks: ['Slow for routine matters'],
    ruleChange: { votingPeriodDays: 7 },
    requires: '5a',
  },
  {
    id: 'fourteen-days',
    group: 'speed',
    name: '14 days',
    summary: '7 days of discussion, then a vote open for 7 days.',
    whoUses: 'demOS today',
    evidenceGrade: 'B',
    evidence: 'In long use for weighty matters and large groups.',
    benefits: ['Suits weighty matters and large groups'],
    drawbacks: ['Too slow for small groups'],
    ruleChange: { discussionPeriodDays: 7, votingPeriodDays: 7 },
    requires: '5a',
  },
  {
    id: 'fixed-voting-days',
    group: 'speed',
    name: 'Fixed voting days',
    summary: 'Votes open on set days, so decisions bundle together.',
    whoUses: 'Swiss federal votes on set Sundays',
    evidenceGrade: 'B',
    evidence: 'Swiss federal votes run on set Sundays.',
    benefits: ['Predictable', 'Bundles decisions'],
    drawbacks: ['Waits for the next date'],
    ruleChange: null,
    requires: '5b',
  },

  // 3.4 Changing a proposal
  {
    id: 'author-edits-alternatives',
    group: 'amending',
    name: 'Author edits, members suggest, alternatives',
    summary:
      'The author edits; members suggest; a declined suggestion can become an alternative, and the group chooses between original, alternative and neither.',
    whoUses: 'Decidim amendments, Swiss counter-proposals',
    evidenceGrade: 'B',
    evidence: 'Decidim amendments; Swiss direct counter-proposals with a tie-break question.',
    benefits: ["Nobody's text is rewritten against their will", "The group's preference still wins"],
    drawbacks: ['Ballots get longer'],
    ruleChange: null,
    requires: '5c',
  },
  {
    id: 'amendment-votes-first',
    group: 'amending',
    name: 'Amendment votes first',
    summary: 'Each amendment is voted before the main motion.',
    whoUses: "Robert's Rules",
    evidenceGrade: 'B',
    evidence: "Robert's Rules of Order, in use for over a century.",
    benefits: ['Precise'],
    drawbacks: ['Procedural', 'Slow online'],
    ruleChange: null,
    requires: '5c',
  },
  {
    id: 'collaborative-drafting',
    group: 'amending',
    name: 'Collaborative drafting',
    summary: 'Co-authors edit together before publishing.',
    whoUses: 'Small drafting groups',
    evidenceGrade: 'C',
    evidence: 'Practitioner reports only.',
    benefits: ['Better first drafts'],
    drawbacks: ['Needs active co-authors'],
    ruleChange: null,
    requires: '5c',
  },

  // 3.5 Deliberation
  {
    id: 'equal-length-arguments',
    group: 'deliberation',
    name: 'Equal-length arguments',
    summary: "The author's case and objectors' reasons, at the same maximum length.",
    whoUses: 'Oregon Citizens\u2019 Initiative Review',
    evidenceGrade: 'A',
    evidence:
      "Oregon Citizens' Initiative Review statements go to every voter; Deliberative Polls show knowledge gains averaging 14.6 points across 27 polls (Luskin, Sood, Fishkin).",
    benefits: ['Both sides are heard equally'],
    drawbacks: ['Writing takes effort'],
    ruleChange: { argumentMaxChars: 1500 },
    requires: '5b',
  },
  {
    id: 'citizens-panel-review',
    group: 'deliberation',
    name: "Citizens' panel review",
    summary:
      'A small group drawn by lot studies a proposal and writes key findings and the best reasons for and against.',
    whoUses: 'Oregon CIR, Lisbon citizens\u2019 assembly',
    evidenceGrade: 'A',
    evidence:
      'Oregon CIR; the Lisbon assembly natural experiment found gains in knowledge, external efficacy and trust.',
    benefits: ['Considered information people trust'],
    drawbacks: ["Needs volunteers' time", 'Only worth it for weighty decisions'],
    ruleChange: null,
    requires: '5b',
  },
  {
    id: 'discussion-period',
    group: 'deliberation',
    name: 'Discussion period before deciding',
    summary: 'A set time to discuss before responses open.',
    whoUses: 'Boards, associations, demOS classic communities',
    evidenceGrade: 'B',
    evidence: 'Standard practice in associations and parliaments.',
    benefits: ['More time to think'],
    drawbacks: ['Slower'],
    ruleChange: { discussionPeriodDays: 7 },
    requires: '5a',
  },
  {
    id: 'clarifying-round',
    group: 'deliberation',
    name: 'Clarifying round',
    summary: 'Questions to the author before reactions.',
    whoUses: 'Sociocracy rounds',
    evidenceGrade: 'C',
    evidence: 'Sociocracy rounds, practitioner reports.',
    benefits: ['Misunderstandings surface early'],
    drawbacks: ['Extra step'],
    ruleChange: null,
    requires: '5b',
  },

  // 3.6 Choosing people
  {
    id: 'lot-all-members',
    group: 'choosing-people',
    name: 'Lot from all members, refusal allowed',
    summary: 'A verifiable draw among all members; a drawn member can say no.',
    whoUses: "Athens, citizens' assemblies, juries",
    evidenceGrade: 'mixed',
    evidence:
      'In favour: participants\u2019 trust and efficacy rise (Lisbon natural experiment); a 15-country survey finds support among people who feel left out of politics. Against: a 6,000-person experiment in Spain and Switzerland found people judged sortition less fair than self-selection, especially decision winners.',
    benefits: ['Spreads roles', 'Resists cliques', 'Ordinary members serve'],
    drawbacks: [
      'Some members trust chosen-by-lot less',
      'Unwilling people can be drawn (refusal handles it)',
    ],
    ruleChange: null,
    requires: '5d',
  },
  {
    id: 'lot-volunteers',
    group: 'choosing-people',
    name: 'Lot from volunteers',
    summary: 'Members opt in per role; the draw runs among them.',
    whoUses: "Many citizens' assemblies (stratified), some co-ops",
    evidenceGrade: 'B',
    evidence: "Long use in citizens' assemblies and co-ops.",
    benefits: ['Only willing people serve'],
    drawbacks: ['Volunteers are a self-selected group'],
    ruleChange: null,
    requires: '5d',
  },
  {
    id: 'ranked-choice-election',
    group: 'choosing-people',
    name: 'Rules-run election, ranked choice',
    summary: 'Nominations on set dates, everyone who accepts is on the ballot, ranked ballot.',
    whoUses: 'Portland, NYC, Alaska, Ireland (presidency)',
    evidenceGrade: 'B',
    evidence:
      '91% of Portland voters understood their ballot (2024); 96% in NYC (2021); one study found 16% felt confused in Santa Fe.',
    benefits: ['No spoilers', 'Majority winner'],
    drawbacks: ['More complex than one mark'],
    ruleChange: { electionCountingSingle: 'ranked' },
    requires: '5d',
  },
  {
    id: 'stv',
    group: 'choosing-people',
    name: 'Single transferable vote',
    summary: 'A ranked ballot fills several seats proportionally.',
    whoUses: 'Ireland, Malta, Scottish councils',
    evidenceGrade: 'B',
    evidence: 'Irish voters twice refused to replace it (1959, 61% in 1968).',
    benefits: ['Minorities win seats in proportion'],
    drawbacks: ['Counting is harder to explain'],
    ruleChange: { electionCountingMulti: 'stv' },
    requires: '5d',
  },
  {
    id: 'approval-voting',
    group: 'choosing-people',
    name: 'Approval voting',
    summary: 'Mark every candidate you accept.',
    whoUses: 'Fargo, St. Louis',
    evidenceGrade: 'B',
    evidence: '71% of Fargo voters found it easy; 62% liked it.',
    benefits: ['Simple', 'Broad-support winners'],
    drawbacks: ['Less expressive than ranking'],
    ruleChange: { electionCountingSingle: 'approval' },
    requires: '5d',
  },
  {
    id: 'rotation',
    group: 'choosing-people',
    name: 'Rotation',
    summary: 'A role passes around members in a set order.',
    whoUses: 'Mutual aid groups, Swiss Federal Council presidency',
    evidenceGrade: 'B',
    evidence: 'The Swiss presidency has rotated yearly since 1848.',
    benefits: ['Everyone takes a turn'],
    drawbacks: ['Ignores willingness and skill'],
    ruleChange: null,
    requires: '5d',
  },
  {
    id: 'consent-to-nominee',
    group: 'choosing-people',
    name: 'Consent to a nominee',
    summary: 'Members name who fits and why, then consent to one person.',
    whoUses: 'Sociocracy',
    evidenceGrade: 'C',
    evidence: 'Sociocratic elections, practitioner reports.',
    benefits: ['Reasons are heard'],
    drawbacks: ['Names are public, not anonymous'],
    ruleChange: null,
    requires: '5d',
  },

  // 3.7 After a decision
  {
    id: 'recorded-outcome',
    group: 'after-a-decision',
    name: 'Recorded outcome and register',
    summary: 'Every decision is recorded and kept in a register the group can read.',
    whoUses: 'Every formal body, Loomio outcomes',
    evidenceGrade: 'B',
    evidence: 'Minutes in every formal body; Loomio outcomes.',
    benefits: ['Group memory'],
    drawbacks: ['Failed proposals are listed too'],
    ruleChange: null,
    requires: '5b',
  },
  {
    id: 'challenge-window',
    group: 'after-a-decision',
    name: 'Challenge window',
    summary: 'A decision can be challenged for a set time before it is final.',
    whoUses: 'Swiss optional referendum (50,000 signatures in 100 days)',
    evidenceGrade: 'B',
    evidence: 'Swiss optional referendum: 50,000 signatures in 100 days.',
    benefits: ['Makes fast consent safe'],
    drawbacks: ['Decisions are not final until the window ends'],
    ruleChange: { challengeWindowDays: 7 },
    requires: '5b',
  },
  {
    id: 'follow-through',
    group: 'after-a-decision',
    name: 'Follow-through with a responsible person',
    summary: 'A named person reports on carrying out the decision.',
    whoUses: 'Decidim accountability module, participatory budgeting monitoring',
    evidenceGrade: 'B',
    evidence: 'Decidim accountability module; participatory budgeting monitoring.',
    benefits: ['Decisions do not evaporate'],
    drawbacks: ['One more thing to update'],
    ruleChange: null,
    requires: '5b',
  },
  {
    id: 'review-date',
    group: 'after-a-decision',
    name: 'Review date',
    summary: 'A decision comes back for review on a set date.',
    whoUses: 'Sociocracy "good enough for now"',
    evidenceGrade: 'C',
    evidence: 'Sociocracy "good enough for now" practice.',
    benefits: ['Lower stakes', 'Rules do not outlive their use'],
    drawbacks: ['More items return to the feed'],
    ruleChange: null,
    requires: '5b',
  },

  // 3.8 Accountability of role holders
  {
    id: 'removal-vote',
    group: 'accountability',
    name: 'Removal by anonymous vote',
    summary: 'Two-thirds of those voting can remove a role holder, and half of members must vote.',
    whoUses: "Robert's Rules (two-thirds of votes cast)",
    evidenceGrade: 'B',
    evidence: "Robert's Rules uses two-thirds of votes cast.",
    benefits: ['High bar', 'Reachable'],
    drawbacks: ['A determined minority can force a vote'],
    ruleChange: { removalThresholdPercent: 67, removalTurnoutPercent: 50 },
    requires: '5d',
  },
  {
    id: 'reports-from-representatives',
    group: 'accountability',
    name: 'Reports from representatives',
    summary: 'Role holders report regularly on what was done in their name.',
    whoUses: 'Union stewards, council reports',
    evidenceGrade: 'B',
    evidence: 'Union stewards and council reports, in long use.',
    benefits: ['Members know what was done in their name'],
    drawbacks: ['Effort for the holder'],
    ruleChange: { reportReminderDays: 30 },
    requires: '5d',
  },
  {
    id: 'term-limits',
    group: 'accountability',
    name: 'Term limits',
    summary: 'A role holder serves a set term, then the role is filled again.',
    whoUses: 'Widely used',
    evidenceGrade: 'B',
    evidence: 'In wide use across organisations.',
    benefits: ['Spreads power'],
    drawbacks: ['Loses experience'],
    ruleChange: { termDays: 365 },
    requires: '5d',
  },
];

/** Section 3.10: practices deliberately left out, shown so a group can
 * see they were weighed and rejected rather than missed. */
export const LEFT_OUT: { name: string; reason: string }[] = [
  {
    name: 'Vote delegation / liquid democracy',
    reason: 'Owner decision: never. Also incompatible with anonymous ballots.',
  },
  {
    name: 'Weighted or stake-based voting',
    reason: 'Breaks guardrail 1 (equal voice, counts once).',
  },
  {
    name: 'Quadratic voting',
    reason: 'Lets members buy extra weight on issues; breaks guardrail 1.',
  },
  {
    name: 'Holacracy',
    reason:
      'A fixed constitution adopted from above; weak and mixed evidence; conflicts with guardrail 3 in practice.',
  },
  {
    name: 'Consensus with unanimity and no fallback',
    reason:
      'Cohousing studies and practitioners report frustration, falling attendance and low morale when any one person can block forever; the fallback version is in the catalogue instead.',
  },
];
