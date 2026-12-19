import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { serverView } from '@/lib/records/server-view';
import { writeRecord, RecordRejected } from '@/lib/records/write';
import {
  rolesOf, roleTerms, needsReport, chairOf, type RoleDef,
} from '../../../../../lib/core/governance/roles';
import { displayNames } from '../../../../../lib/core/identity/names';
import { effectiveRules } from '../../../../../lib/core/records/views';

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;

async function roleSummary(r: RoleDef, userId: string, reportDue: Set<string>, nominationHours: number, drawRefusalHours: number) {
  const terms = await roleTerms(serverView as any, r.roleId);
  const live = terms.filter((t) => Date.now() < t.end && t.state !== 'ended');
  return {
    roleId: r.roleId,
    name: r.name,
    purpose: r.purpose,
    seats: r.seats,
    termDays: r.termDays,
    method: r.method,
    pool: r.pool,
    powers: [...r.powers],
    mandate: r.mandate,
    terms: live.map((t) => ({
      term: t.term,
      start: t.start,
      end: t.end,
      state: t.state,
      holders: t.holders.map((h) => h.accountId),
      chair: r.seats > 1 ? chairOf(t) : null,
      needsReport: t.holders.map((h) => h.accountId).filter((a) => reportDue.has(`${r.roleId}|${a}`)),
      selections: t.selections.map((s) => ({
        kind: s.kind, openAt: s.openAt, phase: s.phase, filled: s.filled,
        electionPollId: s.electionPollId,
        nominationsCloseAt: s.phase === 'nominations' ? s.openAt + nominationHours * 3600_000
          : s.phase === 'nominations-reopen' ? s.openAt + 2 * nominationHours * 3600_000
          : undefined,
        candidates: s.candidates.map((c) => ({
          accountId: c.accountId, state: c.state, askedAt: c.askedAt,
          // Silence past the draw-refusal window counts as a refusal —
          // the ask shows its deadline so a drawn member knows.
          refuseBy: c.state === 'asked' && c.askedAt
            ? c.askedAt + drawRefusalHours * 3600_000
            : undefined,
        })),
        acceptedNominees: s.acceptedNominees ?? [],
      })),
    })),
    viewerIsHolder: live.some((t) => t.holders.some((h) => h.accountId === userId)),
    viewerAskedToServe: live.flatMap((t) =>
      t.selections.flatMap((s, seat) =>
        s.candidates
          .filter((c) => c.accountId === userId && c.state === 'asked')
          .map(() => ({ roleId: r.roleId, term: t.term, seat })))),
  };
}

// GET /api/communities/[id]/roles — the roles this community adopted,
// their current terms, holders and any ask waiting on the viewer.
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const { id } = await params;
    if (!(await communityStorage.get(id))) {
      return NextResponse.json({ error: 'Community not found' }, { status: 404 });
    }
    if (!(await communityStorage.isMember(id, userId))) {
      return NextResponse.json({ error: 'Members only' }, { status: 403 });
    }
    const defs = await rolesOf(serverView as any, id);
    const rules = await effectiveRules(serverView as any, id);
    const reportDue = new Set(
      (await needsReport(serverView as any, id)).map((n) => `${n.roleId}|${n.holderId}`));
    const roles = await Promise.all(
      defs.map((r) => roleSummary(
        r, userId, reportDue, rules.nominationHours, rules.drawRefusalHours)));
    // Elections: statements and Q&A per role term, for the role page.
    const statements: Record<string, { text: string; at: number }> = {};
    for (const h of await serverView.heads('candidate-statement' as any, (d: any) =>
      typeof d.roleId === 'string' && defs.some((r) => r.roleId === d.roleId))) {
      statements[`${(h as any).data.roleId}|${(h as any).data.term}|${(h as any).data.authorId}`] =
        { text: (h as any).data.text, at: (h as any).timestamp };
    }
    const questions: { id: string; roleId: string; term: number; by: string; text: string; at: number; answers: { by: string; text: string }[] }[] = [];
    for (const q of await serverView.heads('candidate-question' as any, (d: any) =>
      typeof d.roleId === 'string' && defs.some((r) => r.roleId === d.roleId))) {
      const answers: { by: string; text: string }[] = [];
      for (const a of await serverView.heads('candidate-answer' as any,
        (d: any) => d.questionId === (q as any).data.id)) {
        answers.push({ by: (a as any).data.authorId, text: (a as any).data.text });
      }
      questions.push({
        id: (q as any).data.id, roleId: (q as any).data.roleId, term: (q as any).data.term,
        by: (q as any).data.authorId, text: (q as any).data.text,
        at: (q as any).timestamp, answers,
      });
    }
    // Display names (5h): every account id shown on the role page —
    // holders, candidates, nominees, askers — resolves at display time.
    // Role holders and candidate lists are always-tag contexts.
    const idSet = new Set<string>();
    for (const r of roles) for (const t of r.terms) {
      for (const h of t.holders) idSet.add(h);
      for (const s of t.selections) {
        for (const c of s.candidates) idSet.add(c.accountId);
        for (const n of s.acceptedNominees) idSet.add(n);
      }
    }
    for (const q of questions) { idSet.add(q.by); for (const a of q.answers) idSet.add(a.by); }
    const pins0 = await serverView.heads('pin', (d: any) =>
      d.communityId === id && d.pinned === true);
    for (const p of pins0) idSet.add((p as any).data.authorId);
    for (const m of (await communityStorage.membersOf(id).catch(() => new Map<string, number>())).keys()) idSet.add(m);
    const nameMap = await displayNames(serverView as any, [...idSet], { alwaysTag: true, communityId: id })
      .catch(() => new Map<string, string>());
    // Nominations waiting on the viewer's own answer.
    const nominationsForViewer: { roleId: string; term: number }[] = [];
    for (const r of roles) for (const t of r.terms) {
      for (const sel of t.selections) {
        if (!sel.phase.startsWith('nominations')) continue;
        const nom = await serverView.head('nomination',
          `${r.roleId}|t${t.term}|${userId}`).catch(() => undefined);
        if (nom && (nom as any).data.authorId !== userId) {
          const resp = await serverView.head('nomination-response',
            `${r.roleId}|t${t.term}|${userId}|response`).catch(() => undefined);
          if (!resp) nominationsForViewer.push({ roleId: r.roleId, term: t.term });
        }
      }
    }
    // Active pins (5.8): current heads only; latest write wins a head.
    const pins = pins0
      .map((h: any) => ({ cid: h.data.targetCid, by: h.data.authorId, at: h.timestamp }));
    // Representatives (5.7): proposals tagged to a mandate role and the
    // holders' reports, listed on the role page.
    const mandateProposals = (await serverView.heads('proposal',
      (d: any) => d.communityId === id && typeof d.mandateRoleId === 'string')
      .catch(() => [] as any[]))
      .filter((h: any) => roles.some((r) => r.roleId === h.data.mandateRoleId))
      .map((h: any) => ({
        id: h.data.id, title: h.data.title, status: h.data.status,
        mandateRoleId: h.data.mandateRoleId,
      }));
    const reports = (await serverView.heads('role-report',
      (d: any) => d.communityId === id).catch(() => [] as any[]))
      .map((h: any) => ({
        roleId: h.data.roleId, term: h.data.term, by: h.data.authorId,
        text: h.data.text, at: h.timestamp,
      }));
    return NextResponse.json({
      roles,
      pins,
      mandateProposals,
      reports,
      statements,
      questions,
      names: Object.fromEntries(nameMap),
      nominationsForViewer,
      canOpenSelection: await (async () => {
        const { holdsPower } = await import('../../../../../lib/core/governance/roles');
        const out: string[] = [];
        for (const r of defs) {
          if (r.powers.includes('open-selection') &&
              await holdsPower(serverView as any, id, userId, 'open-selection')) out.push(r.roleId);
        }
        return out;
      })(),
      viewerId: userId,
      asked: roles.flatMap((r) => r.viewerAskedToServe),
      canVolunteerFor: defs.filter((r) => r.pool === 'volunteers').map((r) => r.roleId),
    });
  } catch (error) {
    console.error('Error reading roles:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

const str = (v: unknown, max: number) => typeof v === 'string' && v.length > 0 && v.length <= max;

// POST /api/communities/[id]/roles — the records a member writes in the
// selection flows: {action, roleId, term?, ...}. Everything goes through
// the engine: a forged or mistimed record is refused, never bent.
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const { id } = await params;
    if (!(await communityStorage.isMember(id, userId))) {
      return NextResponse.json({ error: 'Members only' }, { status: 403 });
    }
    const body = await request.json();
    const action = body?.action;
    const roleId = body?.roleId;
    const pinOnly = action === 'pin' || action === 'unpin';
    if (!pinOnly && !str(roleId, 200)) {
      return NextResponse.json({ error: 'roleId required' }, { status: 400 });
    }
    const def = (await rolesOf(serverView as any, id)).find((r) => r.roleId === roleId);
    const term = Number.isInteger(body?.term) ? body.term : undefined;

    const write = async (data: Record<string, unknown>) => {
      try {
        const signed = await writeRecord(data as any);
        return NextResponse.json({ cid: signed.cid }, { status: 201 });
      } catch (e) {
        if (e instanceof RecordRejected) {
          return NextResponse.json({ error: e.reason }, { status: 403 });
        }
        throw e;
      }
    };

    switch (action) {
      case 'accept-draw':
      case 'refuse-draw': {
        if (term === undefined) return NextResponse.json({ error: 'term required' }, { status: 400 });
        const seat = Number.isInteger(body?.seat) && body.seat >= 0 ? body.seat : 0;
        return write({
          type: 'draw-response',
          id: `${roleId}|t${term}|s${seat}|${userId}`,
          communityId: id, roleId, term, seat,
          accepted: action === 'accept-draw',
          ...(str(body?.reason, 1000) ? { reason: body.reason } : {}),
        });
      }
      case 'volunteer':
      case 'unvolunteer': {
        if (def?.pool !== 'volunteers') {
          return NextResponse.json({ error: 'This role does not take volunteers' }, { status: 400 });
        }
        return write({
          type: 'role-volunteer',
          id: `${roleId}|vol|${userId}`,
          communityId: id, roleId,
          volunteering: action === 'volunteer',
        });
      }
      case 'resign': {
        const terms = await roleTerms(serverView as any, roleId);
        const t = terms.find((x) => x.holders.some((h) => h.accountId === userId) && x.state === 'filled')?.term;
        if (t === undefined) return NextResponse.json({ error: 'You do not hold this role' }, { status: 400 });
        return write({
          type: 'resignation',
          id: `${roleId}|${t}|${userId}`,
          communityId: id, roleId, term: t,
          ...(str(body?.reason, 1000) ? { reason: body.reason } : {}),
        });
      }
      case 'nominate': {
        if (term === undefined) return NextResponse.json({ error: 'term required' }, { status: 400 });
        if (!str(body?.nomineeId, 200)) {
          return NextResponse.json({ error: 'nomineeId required' }, { status: 400 });
        }
        return write({
          type: 'nomination',
          id: `${roleId}|t${term}|${body.nomineeId}`,
          communityId: id, roleId, term,
          nomineeId: body.nomineeId,
        });
      }
      case 'accept-nomination':
      case 'decline-nomination':
      case 'refuse-nomination': {
        if (term === undefined) return NextResponse.json({ error: 'term required' }, { status: 400 });
        return write({
          type: 'nomination-response',
          id: `${roleId}|t${term}|${userId}|response`,
          communityId: id, roleId, term, nomineeId: userId,
          accepted: action === 'accept-nomination',
          ...(str(body?.reason, 1000) ? { reason: body.reason } : {}),
        });
      }
      case 'report': {
        if (term === undefined) return NextResponse.json({ error: 'term required' }, { status: 400 });
        if (!str(body?.text, 10000)) {
          return NextResponse.json({ error: 'report text required' }, { status: 400 });
        }
        return write({
          type: 'role-report',
          id: `role-report|${roleId}|${userId}`,
          communityId: id, roleId, term, text: body.text,
        });
      }
      case 'statement': {
        if (term === undefined) return NextResponse.json({ error: 'term required' }, { status: 400 });
        if (!str(body?.text, 10000)) {
          return NextResponse.json({ error: 'statement text required' }, { status: 400 });
        }
        return write({
          type: 'candidate-statement',
          id: `${roleId}|t${term}|${userId}`,
          communityId: id, roleId, term, text: body.text,
        });
      }
      case 'ask': {
        if (term === undefined) return NextResponse.json({ error: 'term required' }, { status: 400 });
        if (!str(body?.text, 10000)) {
          return NextResponse.json({ error: 'question text required' }, { status: 400 });
        }
        const seq = (await serverView.heads('candidate-question' as any, (d: any) =>
          d.roleId === roleId && d.term === term)).length;
        return write({
          type: 'candidate-question',
          id: `${roleId}|t${term}|q|${seq}|${userId}`,
          communityId: id, roleId, term, seq, text: body.text,
        });
      }
      case 'answer': {
        if (!str(body?.questionId, 300)) {
          return NextResponse.json({ error: 'questionId required' }, { status: 400 });
        }
        if (!str(body?.text, 10000)) {
          return NextResponse.json({ error: 'answer text required' }, { status: 400 });
        }
        return write({
          type: 'candidate-answer',
          id: `${body.questionId}|a|${userId}`,
          communityId: id, questionId: body.questionId, text: body.text,
        });
      }
      case 'open-selection': {
        const seq = (await serverView.heads('selection-open' as any, (d: any) =>
          d.roleId === roleId)).length;
        return write({
          type: 'selection-open',
          id: `${roleId}|so|${seq}|${userId}`,
          communityId: id, roleId, seq,
        });
      }
      case 'pin':
      case 'unpin': {
        if (!str(body?.targetCid, 200)) {
          return NextResponse.json({ error: 'targetCid required' }, { status: 400 });
        }
        return write({
          type: 'pin',
          id: `${id}|pin|${body.targetCid}`,
          communityId: id, targetCid: body.targetCid,
          pinned: action === 'pin',
        });
      }
      default:
        return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
    }
  } catch (error) {
    console.error('Error writing role record:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
