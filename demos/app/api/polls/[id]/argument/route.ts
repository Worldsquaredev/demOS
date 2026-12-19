import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { pollStorage } from '@/lib/hybrid-storage-poll-vote';
import { writeRecord, RecordRejected } from '@/lib/records/write';
import { serverView } from '@/lib/records/server-view';

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;

// POST /api/polls/[id]/argument - the proposal author's "for" argument
// on a deciding poll (5b/H). One deterministic record; the engine
// refuses 'against' until removal replies land (5d).
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return new NextResponse('Unauthorized', { status: 401 });

    const { id } = await params;
    const poll = await pollStorage.get(id) ?? await serverView.head('poll', id);
    if (!poll) return new NextResponse('Poll not found', { status: 404 });
    const { text, side } = await request.json().catch(() => ({}));
    if (typeof text !== 'string' || !text.trim()) {
      return new NextResponse('Text is required', { status: 400 });
    }
    // 5c/F: on a choice poll each option's proposer argues keyed by the
    // option id (engine enforces ownership). Everywhere else the only
    // side is 'for'.
    const argSide = typeof side === 'string' && side ? side : 'for';
    const argId = `${id}|${argSide}`;
    if (await serverView.head('argument', argId)) {
      return new NextResponse('An argument is already published', { status: 409 });
    }
    try {
      await writeRecord({
        type: 'argument', id: argId, pollId: id, side: argSide,
        text: text.trim(),
      });
    } catch (e) {
      if (e instanceof RecordRejected) return NextResponse.json({ error: e.message }, { status: 400 });
      throw e;
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Error publishing argument:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}
