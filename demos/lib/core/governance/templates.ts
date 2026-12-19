/**
 * Structure templates (governance.md section 3.11): a set of roles and
 * rules that becomes one proposal. Every field is editable before it
 * is proposed; all templates keep the guardrails. Roles are
 * descriptive data for now - role mechanics are part 5d.
 */
import type { CommunityRulebook } from '../records/rules';
import type { BuildPart, EvidenceGrade } from './catalogue';
import { adoptable, type CatalogueEntry } from './catalogue';

export interface StructureTemplate {
  id: string;
  name: string;
  summary: string;
  forWhom: string;
  evidenceGrade: EvidenceGrade;
  evidence: string;
  /** Descriptive role list for display. */
  roles: string[];
  /** 5d: templates whose roles map cleanly carry them as real role
   *  payloads inside ruleChange.roles; the rest stay descriptive. */
  ruleChange: CommunityRulebook | null;
  requires: BuildPart;
}

export const TEMPLATES: StructureTemplate[] = [
  {
    id: 'citizens-panel',
    name: "Citizens' panel (Athens)",
    summary:
      'All decisions by the whole group by consent; a facilitator and a note-keeper by lot for 6 months; a review panel by lot for weighty decisions.',
    forWhom: 'Any group',
    evidenceGrade: 'mixed',
    evidence: 'See the evidence under "Choosing people" for selection by lot.',
    roles: ['Facilitator (by lot, 6 months)', 'Note-keeper (by lot, 6 months)', 'Review panel (by lot, as needed)'],
    ruleChange: { decisionMethod: 'consent', termDays: 182, roles: [
      { roleId: 'facilitator', name: 'Facilitator', purpose: 'Keeps meetings moving and the process fair', seats: 1, termDays: 182, method: 'lot' },
      { roleId: 'note-keeper', name: 'Note-keeper', purpose: 'Keeps the shared record of what the group decided', seats: 1, termDays: 182, method: 'lot' },
      { roleId: 'review-panel', name: 'Review panel', purpose: 'Drawn by lot to look again at weighty decisions', seats: 3, termDays: 182, method: 'lot' },
    ] },
    requires: '5d',
  },
  {
    id: 'small-team',
    name: 'Small team',
    summary: 'No roles; consent; a review date on every decision.',
    forWhom: 'Up to about 8 people',
    evidenceGrade: 'C',
    evidence: 'Practitioner reports only.',
    roles: [],
    ruleChange: { decisionMethod: 'consent' },
    requires: '5b',
  },
  {
    id: 'association',
    name: 'Association',
    summary:
      'Chair, secretary and treasurer elected by ranked choice for 1 year; the general meeting decides by majority.',
    forWhom: 'Clubs, charities',
    evidenceGrade: 'B',
    evidence: 'Standard association practice, in long use.',
    roles: ['Chair (elected, 1 year)', 'Secretary (elected, 1 year)', 'Treasurer (elected, 1 year)'],
    ruleChange: { decisionMethod: 'majority', electionCountingSingle: 'ranked', termDays: 365, roles: [
      { roleId: 'chair', name: 'Chair', purpose: 'Leads meetings and speaks for the association', seats: 1, termDays: 365, method: 'election' },
      { roleId: 'secretary', name: 'Secretary', purpose: 'Keeps minutes, rolls and correspondence', seats: 1, termDays: 365, method: 'election' },
      { roleId: 'treasurer', name: 'Treasurer', purpose: 'Looks after the books and reports on money', seats: 1, termDays: 365, method: 'election' },
    ] },
    requires: '5d',
  },
  {
    id: 'co-operative',
    name: 'Co-operative',
    summary:
      'Board elected by single transferable vote; one member one vote; annual meeting; member proposals.',
    forWhom: 'Co-ops, credit unions',
    evidenceGrade: 'B',
    evidence: 'Survey turnout ranges from 8% (consumer) to over 80% (housing, worker).',
    roles: ['Board (elected by single transferable vote, 1 year)'],
    ruleChange: { electionCountingMulti: 'stv', termDays: 365, roles: [
      { roleId: 'board', name: 'Board member', purpose: 'Elected oversight of the co-operative between member meetings', seats: 5, termDays: 365, method: 'election' },
    ] },
    requires: '5d',
  },
  {
    id: 'sociocratic-circles',
    name: 'Sociocratic circles',
    summary: 'Circles by area, each with a lead and a delegate; consent; sociocratic elections.',
    forWhom: 'Organisations, schools',
    evidenceGrade: 'C',
    evidence: 'Sociocracy studies report better inclusion and satisfaction.',
    roles: ['Circle lead (consent election)', 'Delegate to the wider circle (consent election)'],
    ruleChange: { decisionMethod: 'consent' },
    requires: '5d',
  },
  {
    id: 'swiss-council',
    name: 'Swiss collegial council',
    summary:
      'Council of 5 or 7 elected by single transferable vote; rotating yearly chair; challenge by 1%; initiative by 2%.',
    forWhom: 'Larger communities',
    evidenceGrade: 'B',
    evidence: 'The Swiss Federal Council model, in use since 1848.',
    roles: ['Councillor (5 or 7 seats, elected)', 'Chair (rotates yearly among councillors)'],
    ruleChange: {
      electionCountingMulti: 'stv',
      agendaBar: 'percent',
      secondsPercent: 2,
      challengeSupporters: 1,
      termDays: 365,
      roles: [
        { roleId: 'councillor', name: 'Councillor', purpose: 'Shares the running of the community; the chair rotates among councillors each term', seats: 7, termDays: 365, method: 'election' },
      ],
    },
    requires: '5d',
  },
  {
    id: 'town-meeting',
    name: 'Town meeting',
    summary: 'All members decide in set sessions; a moderator by lot; a select board elected.',
    forWhom: 'Neighbourhoods, villages',
    evidenceGrade: 'B',
    evidence:
      "Bryan's study of Vermont town meetings: attendance falls with size; speech by women near equal to men.",
    roles: ['Moderator (by lot)', 'Select board (elected)'],
    ruleChange: { decisionMethod: 'majority', roles: [
      { roleId: 'moderator', name: 'Moderator', purpose: 'Keeps order in meeting sessions', seats: 1, method: 'lot' },
      { roleId: 'select-board', name: 'Select board member', purpose: 'Handles the community business between meetings', seats: 3, method: 'election' },
    ] },
    requires: '5d',
  },
  {
    id: 'participatory-budgeting',
    name: 'Participatory budgeting',
    summary:
      'Idea collection, delegates by lot develop proposals, everyone votes with approval voting, follow-through tracking.',
    forWhom: 'Communities with shared funds',
    evidenceGrade: 'A',
    evidence: 'Participatory budgeting increased later voting by 8.4 points in New York City (matched study).',
    roles: ['Proposal delegates (by lot)'],
    ruleChange: { electionCountingSingle: 'approval' },
    requires: '5d',
  },
  {
    id: 'union-local',
    name: 'Union local',
    summary: 'Officers elected for 2 years; stewards per area; reports at each meeting.',
    forWhom: 'Workplaces',
    evidenceGrade: 'B',
    evidence: 'Standard union local practice, in long use.',
    roles: ['Officers (elected, 2 years)', 'Stewards per area'],
    ruleChange: { termDays: 730, reportReminderDays: 30 },
    requires: '5d',
  },
  {
    id: 'tenants-association',
    name: "Tenants' association",
    summary: 'Coordinator and secretary by lot; building representatives; majority vote.',
    forWhom: 'Housing',
    evidenceGrade: 'C',
    evidence: 'Practitioner reports only.',
    roles: ['Coordinator (by lot)', 'Secretary (by lot)', 'Building representatives'],
    ruleChange: { decisionMethod: 'majority', roles: [
      { roleId: 'coordinator', name: 'Coordinator', purpose: 'Keeps the association organised between meetings', seats: 1, method: 'lot' },
      { roleId: 'secretary', name: 'Secretary', purpose: 'Keeps minutes and member lists', seats: 1, method: 'lot' },
      { roleId: 'building-representative', name: 'Building representative', purpose: 'Speaks for one building or block in the association', seats: 3, method: 'lot' },
    ] },
    requires: '5d',
  },
  {
    id: 'open-source-project',
    name: 'Open-source project',
    summary: 'Maintainers; lazy consensus; votes only for releases and new maintainers.',
    forWhom: 'Software projects',
    evidenceGrade: 'C',
    evidence: 'Apache has run on lazy consensus for decades.',
    roles: ['Maintainers'],
    ruleChange: { decisionMethod: 'consent', agendaBar: 'none' },
    requires: '5d',
  },
  {
    id: 'mutual-aid-network',
    name: 'Mutual aid network',
    summary: 'Rotating coordinators; no fixed roles; consent.',
    forWhom: 'Volunteer networks',
    evidenceGrade: 'C',
    evidence: 'Practitioner reports only.',
    roles: ['Coordinators (rotating)'],
    ruleChange: { decisionMethod: 'consent' },
    requires: '5d',
  },
  {
    id: 'student-council',
    name: 'Student council',
    summary: 'Representatives per class by ranked choice; consent in council.',
    forWhom: 'Schools',
    evidenceGrade: 'C',
    evidence: 'Sociocratic student council study (Ithaca, NY).',
    roles: ['Class representatives (ranked choice)'],
    ruleChange: { decisionMethod: 'consent', electionCountingSingle: 'ranked' },
    requires: '5d',
  },
  {
    id: 'faith-council',
    name: 'Faith or community council',
    summary: 'Council elected for 3 years; a nominating group drawn by lot; consent.',
    forWhom: 'Congregations',
    evidenceGrade: 'C',
    evidence: 'Quaker nominating practice.',
    roles: ['Council members (elected, 3 years)', 'Nominating group (by lot)'],
    ruleChange: { decisionMethod: 'consent' },
    requires: '5d',
  },
];

/** Templates adoptable in this build (see `adoptable` in catalogue.ts). */
export const adoptableTemplate = (t: StructureTemplate): boolean =>
  adoptable(t as unknown as CatalogueEntry);

/**
 * Round three (ADR 079), group creation: templates that can describe a
 * group speaking for everyone in a place with its own government as well
 * as a group of members. For these, and for "Something else", the create
 * flow asks "Who does this group aim to represent?". Every other template
 * fits members only and skips that question. Student councils and faith
 * councils are member groups under the owner's line (governments only).
 */
export const PLACE_CAPABLE_TEMPLATES: ReadonlySet<string> = new Set([
  'citizens-panel', 'town-meeting', 'swiss-council', 'participatory-budgeting',
]);

/** Does the create flow ask whom the group represents? */
export const asksWhoItRepresents = (templateId: string | null): boolean =>
  templateId === null || PLACE_CAPABLE_TEMPLATES.has(templateId);
