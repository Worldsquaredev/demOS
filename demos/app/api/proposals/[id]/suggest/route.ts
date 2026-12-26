import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { proposalStorage } from '@/lib/hybrid-storage-proposal';
import { writeRecord, RecordRejected } from '@/lib/records/write';
import { serverView } from '@/lib/records/server-view';
import crypto from 'crypto';

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;

async function governed(proposal: any) {
  if (!proposal?.communityId || proposal.communityId === 'global') return false;
  if (proposal.ruleChange || proposal.linksChange) return false;
  const community = await serverView.head('community', proposal.communityId);
  const method = community?.data?.rules?.decisionMethod ?? 'classic';
  return method !== 'classic';
}

async function enrich(id: string, proposalId: string, communityId: string, now: number) {
  const flow = await import('../../../../../lib/core/governance/flow');
  const { effectiveRules } = await import('../../../../../lib/core/records/views');
  const rules = await effectiveRules(serverView, communityId, now);
  const suggestions = await serverView.heads('suggestion',
    (d: any) => d.proposalId === proposalId);
  const cutoff = await suggestionCutoffSafe(flow, proposalId, rules);
  const counted = cutoff !== undefined
    ? new Set((await flow.countedAlternatives(serverView, proposalId, cutoff)).map((a: any) => a.data.id))
    : new Set<string>();
  const alts = await serverView.heads('alternative', (d: any) => d.proposalId === proposalId);
  const out = [];
  for (const s of suggestions) {
    const resp = await serverView.head('suggestion-response', `${s.data.id}|response`);
    // Only a response stamped inside the 48 h window counts.
    const timely = resp &&
      (resp.timestamp ?? 0) <= (s.timestamp ?? 0) + flow.SUGGESTION_DECLINE_MS;
    const declined = timely
      ? !resp.data.accepted
      : now - (s.timestamp ?? 0) > flow.SUGGESTION_DECLINE_MS;
    const alt = alts.find((a: any) => a.data.suggestionId === s.data.id);
    out.push({
      id: s.data.id,
      title: s.data.title ?? null,
      body: s.data.body,
      note: s.data.note ?? null,
      authorId: s.data.authorId,
      createdAt: s.timestamp,
      response: timely ? { accepted: resp.data.accepted, reason: resp.data.reason ?? null, createdAt: resp.timestamp } : null,
      declined,
      alternative: alt ? { id: alt.data.id, counted: counted.has(alt.data.id) } : null,
    });
  }
  const polls = await flow.stagePolls(serverView, proposalId);
  const now2 = Date.now();
  const rounds = [];
  for (const p of polls) {
    const info = flow.stageOfPollId(proposalId, p.data.id);
    const sup = info?.stage === 'consent'
      ? (await flow.consentRounds(serverView, proposalId))
          .find((r: any) => r.poll.data.id === p.data.id)?.superseded === true
      : false;
    rounds.push({
      id: p.data.id, stage: info?.stage ?? 'vote', round: info?.round,
      superseded: sup,
      closed: p.data.endDate ? Date.parse(p.data.endDate) <= now2 : false,
      endDate: p.data.endDate ?? null,
    });
  }
  return {
    suggestions: out.sort((a, b) => b.createdAt - a.createdAt),
    cutoff: cutoff ?? null,
    textChangeable: await flow.textChangeable(serverView, proposalId, now, rules),
    supersededRounds: rounds.filter((r) => r.superseded).length,
    rounds,
  };
}

async function suggestionCutoffSafe(flow: any, proposalId: string, rules: any) {
  try {
    return await flow.suggestionCutoffMs(serverView, proposalId, rules);
  } catch {
    return undefined;
  }
}

// GET /api/proposals/[id]/suggest - suggestions + responses + cutoff
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    if (!userKey(session)) return new NextResponse('Unauthorized', { status: 401 });
    const { id } = await params;
    const stored = await proposalStorage.get(id);
    const pd = stored?.data ?? stored;
    if (!pd) return new NextResponse('Proposal not found', { status: 404 });
    if (!(await governed(pd))) return NextResponse.json({ suggestions: [], cutoff: null, textChangeable: false, supersededRounds: 0 });
    return NextResponse.json(await enrich(id, id, pd.communityId, Date.now()));
  } catch (error) {
    console.error('Error listing suggestions:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}

// POST /api/proposals/[id]/suggest - a member proposes replacement text
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return new NextResponse('Unauthorized', { status: 401 });
    const { id } = await params;
    const stored = await proposalStorage.get(id);
    const pd = stored?.data ?? stored;
    if (!pd) return new NextResponse('Proposal not found', { status: 404 });
    if (!(await governed(pd))) return NextResponse.json({ error: 'This proposal does not take suggestions' }, { status: 400 });
    const { title, body, note } = await request.json().catch(() => ({}));
    if (typeof body !== 'string' || !body.trim()) {
      return NextResponse.json({ error: 'Replacement text is required' }, { status: 400 });
    }
    try {
      await writeRecord({
        type: 'suggestion', id: crypto.randomUUID(), proposalId: id,
        ...(typeof title === 'string' && title.trim() ? { title: title.trim().slice(0, 200) } : {}),
        body: body.slice(0, 10_000),
        ...(typeof note === 'string' && note.trim() ? { note: note.trim().slice(0, 1000) } : {}),
      });
    } catch (e) {
      if (e instanceof RecordRejected) return NextResponse.json({ error: e.message }, { status: 400 });
      throw e;
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Error writing suggestion:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}
