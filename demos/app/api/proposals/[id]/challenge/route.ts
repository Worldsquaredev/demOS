import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { writeRecord, RecordRejected } from '@/lib/records/write';
import { serverView } from '@/lib/records/server-view';
import { proposalOutcome } from '../../../../../lib/core/governance/outcome';
import { effectiveRules, membersOf } from '@/lib/records/governance';

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;
const cid = (id: string) => `${id}|challenge`;

// GET - challenge state for a proposal (5b/I).
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!userKey(session)) return new NextResponse('Unauthorized', { status: 401 });
  const { id } = await params;
  const proposal = await serverView.head('proposal', id);
  if (!proposal) return new NextResponse('Proposal not found', { status: 404 });
  const ch = await serverView.head('challenge', cid(id));
  const supports = ch
    ? await serverView.heads('challenge-support', (x) => x.challengeId === ch.data.id)
    : [];
  const rules = await effectiveRules(serverView, proposal.data.communityId);
  const members = await membersOf(serverView, proposal.data.communityId, Date.now());
  const needed = Math.ceil(members.size * Math.max(0, rules.challengeSupporters) / 100);
  const outcome = await proposalOutcome(serverView, id, Date.now());
  return NextResponse.json({
    challenge: ch ? { id: ch.data.id, reason: ch.data.reason, authorId: ch.data.authorId, createdAt: ch.data.createdAt } : null,
    supportCount: supports.length + (ch ? 1 : 0),
    supportedBy: [ch?.data.authorId, ...supports.map((s) => s.data.authorId)].filter(Boolean),
    needed,
    met: ch ? supports.length + 1 >= Math.max(1, needed) : false,
    outcomeState: outcome?.state ?? null,
    windowDays: rules.challengeWindowDays,
    closedAt: outcome?.closedAt ?? null,
  });
}

// POST - a member challenges the outcome within the window.
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return new NextResponse('Unauthorized', { status: 401 });
    const { id } = await params;
    const { reason } = await request.json().catch(() => ({}));
    if (typeof reason !== 'string' || !reason.trim()) {
      return new NextResponse('A reason is required', { status: 400 });
    }
    if (await serverView.head('challenge', cid(id))) {
      return new NextResponse('This outcome is already challenged', { status: 409 });
    }
    try {
      await writeRecord({ type: 'challenge', id: cid(id), proposalId: id, reason: reason.trim() });
    } catch (e) {
      if (e instanceof RecordRejected) return NextResponse.json({ error: e.message }, { status: 400 });
      throw e;
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Error posting challenge:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}
