import { NextResponse } from 'next/server';
import { requireUnlockedSession } from '../../device/_util';
import { gpollById } from '../../../../lib/core/gpolls';
import { gpollSigner } from '../../../lib/gpolls/duty';
import { gpollState, gpollPollView } from '../../../lib/gpolls/view';

// GET /api/global-polls/[id] — one built-in poll with the account's
// answered/myChoice/pending/ringSize, results once answered, and the
// overall custody `state`. Never the secret, tag, or outbox.
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const unauthorized = await requireUnlockedSession();
  if (unauthorized) return unauthorized;
  const { id } = await params;
  const poll = gpollById(id);
  if (!poll) return NextResponse.json({ error: 'unknown-poll' }, { status: 404 });
  const me = gpollSigner();
  const [state, view] = await Promise.all([gpollState(me), gpollPollView(poll, me)]);
  return NextResponse.json({ state, poll: view });
}
