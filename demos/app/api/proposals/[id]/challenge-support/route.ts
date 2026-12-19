import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { writeRecord, RecordRejected } from '@/lib/records/write';
import { serverView } from '@/lib/records/server-view';

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;

// POST /api/proposals/[id]/challenge-support - back the standing challenge (5b/I)
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return new NextResponse('Unauthorized', { status: 401 });

    const { id } = await params;
    const challengeId = `${id}|challenge`;
    if (!(await serverView.head('challenge', challengeId))) {
      return new NextResponse('No challenge stands on this outcome', { status: 404 });
    }
    try {
      await writeRecord({
        type: 'challenge-support', id: `${challengeId}|${userId}`,
        challengeId, proposalId: id,
      });
    } catch (e) {
      if (e instanceof RecordRejected) return NextResponse.json({ error: e.message }, { status: 400 });
      throw e;
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Error supporting challenge:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}
