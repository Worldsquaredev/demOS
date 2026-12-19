import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { proposalStorage } from '@/lib/hybrid-storage-proposal';
import { writeRecord, RecordRejected } from '@/lib/records/write';
import { serverView } from '@/lib/records/server-view';

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;

// POST /api/proposals/[id]/suggest/[sugId]/alternative - put a
// declined suggestion forward as a ballot alternative (5c/C). The
// engine enforces declined-only, not-the-author, one-per-suggestion
// and the cutoff; the 3-counted cap is derived at tally, not here.
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; sugId: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return new NextResponse('Unauthorized', { status: 401 });
    const { id, sugId } = await params;

    const stored = await proposalStorage.get(id);
    const pd = stored?.data ?? stored;
    if (!pd) return new NextResponse('Proposal not found', { status: 404 });
    const suggestion = await serverView.head('suggestion', sugId);
    if (!suggestion || suggestion.data.proposalId !== id) {
      return new NextResponse('Suggestion not found', { status: 404 });
    }
    try {
      await writeRecord({
        type: 'alternative', id: `${sugId}|alternative`,
        proposalId: id, suggestionId: sugId,
      });
    } catch (e) {
      if (e instanceof RecordRejected) return NextResponse.json({ error: e.message }, { status: 400 });
      throw e;
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Error writing alternative:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}
