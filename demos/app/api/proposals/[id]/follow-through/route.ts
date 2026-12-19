import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { proposalStorage } from '@/lib/hybrid-storage-proposal';
import { writeRecord, RecordRejected } from '@/lib/records/write';
import { serverView } from '@/lib/records/server-view';

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;

// POST /api/proposals/[id]/follow-through - the author names the
// responsible member (status 'proposed'); PUT updates the status and
// may only come from the responsible member (5b/J).
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return new NextResponse('Unauthorized', { status: 401 });

    const { id } = await params;
    const proposal = await proposalStorage.get(id);
    if (!proposal) return new NextResponse('Proposal not found', { status: 404 });
    const { responsibleId } = await request.json().catch(() => ({}));
    if (typeof responsibleId !== 'string' || !responsibleId) {
      return new NextResponse('responsibleId is required', { status: 400 });
    }
    if (await serverView.head('follow-through', `${id}|follow`)) {
      return new NextResponse('A responsible member is already named', { status: 409 });
    }
    try {
      await writeRecord({
        type: 'follow-through', id: `${id}|follow`, proposalId: id,
        responsibleId, status: 'proposed',
      });
    } catch (e) {
      if (e instanceof RecordRejected) return NextResponse.json({ error: e.message }, { status: 400 });
      throw e;
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Error naming responsible member:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return new NextResponse('Unauthorized', { status: 401 });

    const { id } = await params;
    const head = await serverView.head('follow-through', `${id}|follow`);
    if (!head) return new NextResponse('No follow-through named yet', { status: 404 });
    const { status } = await request.json().catch(() => ({}));
    if (!['not-started', 'under-way', 'done', 'proposed'].includes(status)) {
      return new NextResponse('Bad status', { status: 400 });
    }
    try {
      await writeRecord(
        {
          type: 'follow-through', id: `${id}|follow`, proposalId: id,
          responsibleId: head.data.responsibleId, status,
        },
        { previousCid: head.cid },
      );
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
