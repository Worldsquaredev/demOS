/**
 * 5d roles facade — reads the vendored derivations (roles, terms, draw
 * state), writes the selection records through writeRecord so the same
 * engine checks apply as on desktop.
 */
import { writeRecord, RecordRejected } from '../write';
import { ApiError, me, view } from './common';
import {
  rolesOf, roleTerms, needsReport, chairOf, holdsPower,
} from '../../vendor/core/governance/roles';
import { displayNames } from '../../vendor/core/identity/names';
import { effectiveRules, membersOf } from '../../vendor/core/records/views';

export interface MobileRoleTerm {
  term: number; start: number; end: number; state: string;
  holders: string[]; chair: string | null; needsReport: string[];
  selections: {
    kind: string; openAt: number; phase: string; filled: string[];
    electionPollId?: string; nominationsCloseAt?: number;
    candidates: { accountId: string; state: string; askedAt: number | null; refuseBy?: number }[];
    acceptedNominees: string[];
  }[];
}
export interface MobileRole {
  roleId: string; name: string; purpose: string; seats: number; termDays: number;
  method: 'lot' | 'election' | 'rotation'; pool: 'all' | 'volunteers';
  powers: string[]; mandate?: string;
  terms: MobileRoleTerm[];
  viewerIsHolder: boolean;
}
export interface RolesView {
  roles: MobileRole[];
  pins: { cid: string; by: string; at: number }[];
  mandateProposals: { id: string; title: string; status?: string; mandateRoleId: string }[];
  reports: { roleId: string; term: number; by: string; text: string; at: number }[];
  names: Record<string, string>;
  nominationsForViewer: { roleId: string; term: number }[];
  statements: Record<string, { text: string; at: number }>;
  questions: { id: string; roleId: string; term: number; by: string; text: string; at: number; answers: { by: string; text: string }[] }[];
  canOpenSelection: string[];
  members: string[];
  asked: { roleId: string; term: number; seat: number }[];
  canVolunteerFor: string[];
}

export async function getRoles(communityId: string): Promise<RolesView> {
  const my = me();
  const v = view();
  const defs = await rolesOf(v as any, communityId);
  const rules = await effectiveRules(v as any, communityId);
  const reportDue = new Set(
    (await needsReport(v as any, communityId)).map((n) => `${n.roleId}|${n.holderId}`));
  const roles: MobileRole[] = [];
  for (const r of defs) {
    const terms = (await roleTerms(v as any, r.roleId))
      .filter((t) => Date.now() < t.end && t.state !== 'ended');
    roles.push({
      roleId: r.roleId, name: r.name, purpose: r.purpose, seats: r.seats,
      termDays: r.termDays, method: r.method, pool: r.pool,
      powers: [...r.powers], mandate: r.mandate,
      terms: terms.map((t) => ({
        term: t.term, start: t.start, end: t.end, state: t.state,
        holders: t.holders.map((h) => h.accountId),
        chair: r.seats > 1 ? chairOf(t) : null,
        needsReport: t.holders.map((h) => h.accountId)
          .filter((a) => reportDue.has(`${r.roleId}|${a}`)),
        selections: t.selections.map((s) => ({
          kind: s.kind, openAt: s.openAt, phase: s.phase, filled: s.filled,
          electionPollId: s.electionPollId,
          nominationsCloseAt: s.phase === 'nominations' ? s.openAt + rules.nominationHours * 3600_000
            : s.phase === 'nominations-reopen' ? s.openAt + 2 * rules.nominationHours * 3600_000
            : undefined,
          candidates: s.candidates.map((c) => ({
            accountId: c.accountId, state: c.state, askedAt: c.askedAt,
            refuseBy: c.state === 'asked' && c.askedAt
              ? c.askedAt + rules.drawRefusalHours * 3600_000 : undefined,
          })),
          acceptedNominees: s.acceptedNominees ?? [],
        })),
      })),
      viewerIsHolder: !!my && terms.some((t) => t.holders.some((h) => h.accountId === my)),
    });
  }
  const pins = (await v.heads('pin', (d: any) =>
    d.communityId === communityId && d.pinned === true))
    .map((h: any) => ({ cid: h.data.targetCid, by: h.data.authorId, at: h.timestamp }));
  const mandateProposals = (await v.heads('proposal',
    (d: any) => d.communityId === communityId && typeof d.mandateRoleId === 'string')
    .catch(() => [] as any[]))
    .filter((h: any) => defs.some((r) => r.roleId === h.data.mandateRoleId))
    .map((h: any) => ({
      id: h.data.id, title: h.data.title, status: h.data.status,
      mandateRoleId: h.data.mandateRoleId,
    }));
  const reports = (await v.heads('role-report' as any,
    (d: any) => d.communityId === communityId).catch(() => [] as any[]))
    .map((h: any) => ({
      roleId: h.data.roleId, term: h.data.term, by: h.data.authorId,
      text: h.data.text, at: h.timestamp,
    }));
  const idSet = new Set<string>();
  for (const rep of reports) idSet.add(rep.by);
  for (const r of roles) for (const t of r.terms) {
    for (const h of t.holders) idSet.add(h);
    if (t.chair) idSet.add(t.chair);
    for (const s of t.selections) {
      for (const c of s.candidates) idSet.add(c.accountId);
      for (const n of s.acceptedNominees) idSet.add(n);
    }
  }
  const statements: RolesView['statements'] = {};
  for (const h of await v.heads('candidate-statement' as any, (d: any) =>
    typeof d.roleId === 'string' && defs.some((r) => r.roleId === d.roleId))) {
    statements[`${(h as any).data.roleId}|${(h as any).data.term}|${(h as any).data.authorId}`] =
      { text: (h as any).data.text, at: (h as any).timestamp };
  }
  const questions: RolesView['questions'] = [];
  for (const q of await v.heads('candidate-question' as any, (d: any) =>
    typeof d.roleId === 'string' && defs.some((r) => r.roleId === d.roleId))) {
    const answers: { by: string; text: string }[] = [];
    for (const a of await v.heads('candidate-answer' as any,
      (d: any) => d.questionId === (q as any).data.id)) {
      answers.push({ by: (a as any).data.authorId, text: (a as any).data.text });
      idSet.add((a as any).data.authorId);
    }
    idSet.add((q as any).data.authorId);
    questions.push({
      id: (q as any).data.id, roleId: (q as any).data.roleId, term: (q as any).data.term,
      by: (q as any).data.authorId, text: (q as any).data.text,
      at: (q as any).timestamp, answers,
    });
  }
  const members = [...(await membersOf(v as any, communityId)).keys()];
  for (const m of members) idSet.add(m);
  const names = Object.fromEntries(
    await displayNames(v as any, [...idSet], { alwaysTag: true, communityId }));
  const nominationsForViewer: { roleId: string; term: number }[] = [];
  if (my) {
    for (const r of roles) for (const t of r.terms) {
      for (const sel of t.selections) {
        if (!sel.phase.startsWith('nominations')) continue;
        const nom = await v.head('nomination', `${r.roleId}|t${t.term}|${my}`);
        if (nom && (nom as any).data.authorId !== my) {
          const resp = await v.head('nomination-response',
            `${r.roleId}|t${t.term}|${my}|response`);
          if (!resp) nominationsForViewer.push({ roleId: r.roleId, term: t.term });
        }
      }
    }
  }
  const canOpenSelection: string[] = [];
  if (my) {
    for (const r of defs) {
      if (r.powers.includes('open-selection') &&
          await holdsPower(v as any, communityId, my, 'open-selection')) {
        canOpenSelection.push(r.roleId);
      }
    }
  }
  const asked = my ? roles.flatMap((r) =>
    r.terms.flatMap((t) =>
      t.selections.flatMap((s, seat) =>
        s.candidates
          .filter((c) => c.accountId === my && c.state === 'asked')
          .map(() => ({ roleId: r.roleId, term: t.term, seat }))))) : [];
  return {
    roles, pins, asked, names, nominationsForViewer, statements, questions,
    mandateProposals, reports,
    canOpenSelection, members,
    canVolunteerFor: defs.filter((r) => r.pool === 'volunteers').map((r) => r.roleId),
  };
}

export type RoleAction =
  | { action: 'accept-draw' | 'refuse-draw'; roleId: string; term: number; seat?: number; reason?: string }
  | { action: 'volunteer' | 'unvolunteer'; roleId: string }
  | { action: 'resign'; roleId: string; reason?: string }
  | { action: 'nominate'; roleId: string; term: number; nomineeId: string }
  | { action: 'accept-nomination' | 'decline-nomination' | 'refuse-nomination'; roleId: string; term: number; reason?: string }
  | { action: 'statement'; roleId: string; term: number; text: string }
  | { action: 'ask'; roleId: string; term: number; text: string }
  | { action: 'answer'; roleId: string; term: number; questionId: string; text: string }
  | { action: 'open-selection'; roleId: string }
  | { action: 'report'; roleId: string; term: number; text: string }
  | { action: 'pin' | 'unpin'; communityId: string; targetCid: string };

export async function postRoleAction(input: RoleAction): Promise<void> {
  const my = me();
  if (!my) throw new ApiError('device-locked');
  const v = view();
  const write = async (data: Record<string, unknown>) => {
    try {
      await writeRecord(data as any);
    } catch (e) {
      if (e instanceof RecordRejected) {
        throw new ApiError(e.reason === 'device-locked' ? 'device-locked' : 'rejected', e.reason);
      }
      throw e;
    }
  };
  switch (input.action) {
    case 'accept-draw':
    case 'refuse-draw':
      const seat = Number.isInteger(input.seat) && (input.seat as number) >= 0 ? input.seat! : 0;
      return write({
        type: 'draw-response',
        id: `${input.roleId}|t${input.term}|s${seat}|${my}`,
        roleId: input.roleId, term: input.term, seat,
        accepted: input.action === 'accept-draw',
        ...(input.reason ? { reason: input.reason } : {}),
      });
    case 'volunteer':
    case 'unvolunteer':
      return write({
        type: 'role-volunteer', id: `${input.roleId}|vol|${my}`,
        roleId: input.roleId, volunteering: input.action === 'volunteer',
      });
    case 'resign': {
      const terms = await roleTerms(v as any, input.roleId);
      const t = terms.find((x) => x.holders.some((h) => h.accountId === my) && x.state === 'filled')?.term;
      if (t === undefined) throw new ApiError('rejected', 'not-holder');
      return write({
        type: 'resignation', id: `${input.roleId}|${t}|${my}`,
        roleId: input.roleId, term: t,
        ...(input.reason ? { reason: input.reason } : {}),
      });
    }
    case 'nominate':
      return write({
        type: 'nomination',
        id: `${input.roleId}|t${input.term}|${input.nomineeId}`,
        roleId: input.roleId, term: input.term, nomineeId: input.nomineeId,
      });
    case 'statement':
      return write({
        type: 'candidate-statement',
        id: `${input.roleId}|t${input.term}|${my}`,
        roleId: input.roleId, term: input.term, text: input.text,
      });
    case 'ask': {
      const seq = (await v.heads('candidate-question' as any, (d: any) =>
        d.roleId === input.roleId && d.term === input.term)).length;
      return write({
        type: 'candidate-question',
        id: `${input.roleId}|t${input.term}|q|${seq}|${my}`,
        roleId: input.roleId, term: input.term, seq, text: input.text,
      });
    }
    case 'answer':
      return write({
        type: 'candidate-answer',
        id: `${input.questionId}|a|${my}`,
        questionId: input.questionId, text: input.text,
      });
    case 'open-selection': {
      const seq = (await v.heads('selection-open' as any,
        (d: any) => d.roleId === input.roleId)).length;
      return write({
        type: 'selection-open', id: `${input.roleId}|so|${seq}|${my}`,
        roleId: input.roleId, seq,
      });
    }
    case 'accept-nomination':
    case 'decline-nomination':
    case 'refuse-nomination':
      return write({
        type: 'nomination-response',
        id: `${input.roleId}|t${input.term}|${my}|response`,
        roleId: input.roleId, term: input.term, nomineeId: my,
        accepted: input.action === 'accept-nomination',
        ...(input.reason ? { reason: input.reason } : {}),
      });
    case 'report':
      return write({
        type: 'role-report', id: `${input.roleId}|${my}`,
        roleId: input.roleId, term: input.term, text: input.text,
      });
    case 'pin':
    case 'unpin':
      return write({
        type: 'pin', id: `${input.communityId}|pin|${input.targetCid}`,
        communityId: input.communityId, targetCid: input.targetCid,
        pinned: input.action === 'pin',
      });
  }
}
