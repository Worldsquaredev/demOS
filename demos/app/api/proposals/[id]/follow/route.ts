import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { writeRecord, RecordRejected } from '@/lib/records/write';
import { serverView } from '@/lib/records/server-view';

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;
const fid = (id: string) => `${id}|follow`;
const STATUSES = ['proposed', 'not-started', 'under-way', 'done'];

// GET - the follow-through record for a proposal (5b/J).
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!userKey(session)) return new NextResponse('Unauthorized', { status: 401 });
  const { id } = await params;
  const ft = await serverView.head('follow-through', fid(id));
  return NextResponse.json({
    follow: ft
      ? { responsibleId: ft.data.responsibleId, status: ft.data.status }
      : null,
  });
}

// POST - the proposal author names the responsible member.
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    if (!userKey(session)) return new NextResponse('Unauthorized', { status: 401 });
    const { id } = await params;
    const { responsibleId } = await request.json().catch(() => ({}));
    if (typeof responsibleId !== 'string' || !responsibleId) {
      return new NextResponse('responsibleId is required', { status: 400 });
    }
    if (await serverView.head('follow-through', fid(id))) {
      return new NextResponse('Follow-through already exists', { status: 409 });
    }
    try {
      await writeRecord({
        type: 'follow-through', id: fid(id), proposalId: id,
        responsibleId, status: 'proposed',
      });
    } catch (e) {
      if (e instanceof RecordRejected) return NextResponse.json({ error: e.message }, { status: 400 });
      throw e;
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Error creating follow-through:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}

// PUT - the responsible member updates the status.
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    if (!userKey(session)) return new NextResponse('Unauthorized', { status: 401 });
    const { id } = await params;
    const { status } = await request.json().catch(() => ({}));
    if (!STATUSES.includes(status) || status === 'proposed') {
      return new NextResponse('Bad status', { status: 400 });
    }
    const prev = await serverView.head('follow-through', fid(id));
    if (!prev) return new NextResponse('Follow-through not found', { status: 404 });
    try {
      await writeRecord({
        type: 'follow-through', id: fid(id), proposalId: id,
        responsibleId: prev.data.responsibleId, status,
      }, { previousCid: prev.cid });
    } catch (e) {
      if (e instanceof RecordRejected) return NextResponse.json({ error: e.message }, { status: 400 });
      throw e;
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Error updating follow-through:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}
