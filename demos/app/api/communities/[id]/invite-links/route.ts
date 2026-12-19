import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { createInviteLink, decideJoinRequest, joinRequests, InviteError } from '@/lib/network/invites';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

async function me() {
  const session = await getServerSession(authOptions);
  return session?.user?.id ?? null;
}

// GET — requests to join through this device's links for the group.
export async function GET(_req: Request, { params }: Ctx) {
  if (!(await me())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await params;
  return NextResponse.json({ requests: joinRequests(id) }, { headers: { 'Cache-Control': 'no-store' } });
}

// POST — a new invite link (single-use for a private group).
export async function POST(_req: Request, { params }: Ctx) {
  const userId = await me();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await params;
  try {
    return NextResponse.json(await createInviteLink(id, userId), { status: 201 });
  } catch (e) {
    if (e instanceof InviteError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}

// PATCH { token, approve } — a member approves (writes the invite) or declines.
export async function PATCH(req: Request, { params }: Ctx) {
  if (!(await me())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  if (typeof body.token !== 'string' || typeof body.approve !== 'boolean') {
    return NextResponse.json({ error: 'token and approve are required' }, { status: 400 });
  }
  const ok = await decideJoinRequest(id, body.token, body.approve);
  return NextResponse.json({ ok }, { status: ok ? 200 : 404 });
}
