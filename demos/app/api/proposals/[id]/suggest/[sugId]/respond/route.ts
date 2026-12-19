import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { proposalStorage } from '@/lib/hybrid-storage-proposal';
import { writeRecord, RecordRejected } from '@/lib/records/write';
import { serverView } from '@/lib/records/server-view';

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;

// POST /api/proposals/[id]/suggest/[sugId]/respond - the author's
// accept or decline. Accepting also writes the revision carrying the
// suggestion's text and fromSuggestionId (5c/B): the proposal version
// must exist first so the response validator can confirm the match.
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
    if (pd.authorId !== userId) {
      return NextResponse.json({ error: 'Only the proposal author answers suggestions' }, { status: 403 });
    }
    const suggestion = await serverView.head('suggestion', sugId);
    if (!suggestion || suggestion.data.proposalId !== id) {
      return new NextResponse('Suggestion not found', { status: 404 });
    }
    if (await serverView.head('suggestion-response', `${sugId}|response`)) {
      return NextResponse.json({ error: 'Already answered' }, { status: 409 });
    }
    const { accepted, reason } = await request.json().catch(() => ({}));
    if (typeof accepted !== 'boolean') {
      return NextResponse.json({ error: 'accepted (boolean) is required' }, { status: 400 });
    }

    if (accepted) {
      // The revision carries the suggestion's text verbatim — the
      // engine rejects a mismatch.
      try {
        await proposalStorage.update(id, {
          ...(suggestion.data.title ? { title: suggestion.data.title } : {}),
          description: suggestion.data.body,
          revision: (typeof pd.revision === 'number' ? pd.revision : 0) + 1,
          fromSuggestionId: sugId,
        });
      } catch (e) {
        if (e instanceof RecordRejected) return NextResponse.json({ error: e.message }, { status: 409 });
        throw e;
      }
    }
    try {
      await writeRecord({
        type: 'suggestion-response', id: `${sugId}|response`,
        suggestionId: sugId, accepted,
        ...(typeof reason === 'string' && reason.trim() ? { reason: reason.trim().slice(0, 1000) } : {}),
      });
    } catch (e) {
      if (e instanceof RecordRejected) return NextResponse.json({ error: e.message }, { status: 400 });
      throw e;
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Error answering suggestion:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}
