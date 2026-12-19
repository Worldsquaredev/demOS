import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { serverView } from '@/lib/records/server-view';
import { writeRecord, RecordRejected } from '@/lib/records/write';

// GET /api/users/me/real-name — the member's real-name shares, one per
// private community. Only this device's user ever reads their own; the
// records themselves live sealed inside the communities.
export async function GET() {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const heads = await serverView.heads('real-name', (d: any) => d.authorId === userId)
    .catch(() => [] as any[]);
  return NextResponse.json({
    shares: heads.map((h: any) => ({
      communityId: h.data.communityId,
      name: h.data.name,
      withdrawn: h.data.withdrawn === true,
    })),
  });
}

// POST /api/users/me/real-name {communityId, name} — share a real name
// inside one private community. {communityId, withdrawn:true} withdraws
// it (a new version; the name stays in the record, the flag hides it).
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const communityId = body?.communityId;
  if (typeof communityId !== 'string' || !communityId) {
    return NextResponse.json({ error: 'communityId required' }, { status: 400 });
  }
  const id = `real-name|${communityId}|${userId}`;
  const existing = await serverView.head('real-name', id).catch(() => undefined);
  let name: string;
  let withdrawn = false;
  if (body?.withdrawn === true) {
    if (!existing) return NextResponse.json({ error: 'nothing-shared' }, { status: 400 });
    name = String(existing.data.name);
    withdrawn = true;
  } else {
    if (typeof body?.name !== 'string' || body.name.trim().length < 1 || body.name.trim().length > 80) {
      return NextResponse.json({ error: 'bad-name' }, { status: 400 });
    }
    name = body.name.trim();
  }
  try {
    const signed = await writeRecord({
      type: 'real-name', id, communityId, name,
      ...(withdrawn ? { withdrawn: true } : {}),
    } as any);
    return NextResponse.json({ cid: signed.cid }, { status: 201 });
  } catch (e) {
    if (e instanceof RecordRejected) {
      return NextResponse.json({ error: e.reason }, { status: 403 });
    }
    throw e;
  }
}
