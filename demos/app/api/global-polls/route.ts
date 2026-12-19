import { NextResponse } from 'next/server';
import { requireUnlockedSession } from '../device/_util';
import { gpollSigner } from '../../lib/gpolls/duty';
import { gpollListView } from '../../lib/gpolls/view';

// GET /api/global-polls — ADR 046: the built-in catalogue in order, plus
// the local account's per-poll answered/myChoice/pending/ringSize and an
// overall custody `state`. Results only for polls already answered.
// Never returns the poll secret, the tag, or the outbox.
export async function GET() {
  const unauthorized = await requireUnlockedSession();
  if (unauthorized) return unauthorized;
  const me = gpollSigner();
  const view = await gpollListView(me);
  return NextResponse.json(view);
}
