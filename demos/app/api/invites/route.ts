import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { pendingJoins, redeemInviteLink, takeNewlyJoined } from '@/lib/network/invites';

export const dynamic = 'force-dynamic';

async function me() {
  const session = await getServerSession(authOptions);
  const id = session?.user?.id;
  return id ? { accountId: id, displayName: session?.user?.name ?? '' } : null;
}

// GET — this device's join requests (unanswered ones are re-sent; approved
// ones become memberships), and the groups joined since the last call.
export async function GET() {
  const who = await me();
  if (!who) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const joins = await pendingJoins(who);
  return NextResponse.json({ joins, joined: takeNewlyJoined() }, { headers: { 'Cache-Control': 'no-store' } });
}

// POST { link } — use an invite link: connect to the inviting device and,
// for a private group, send the join request.
export async function POST(req: Request) {
  const who = await me();
  if (!who) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const r = typeof body.link === 'string' ? await redeemInviteLink(body.link, who) : null;
  if (!r) return NextResponse.json({ error: 'That is not a demOS invite link.' }, { status: 400 });
  return NextResponse.json(r);
}
