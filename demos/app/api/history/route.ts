import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { serverView } from '@/lib/records/server-view';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { getVoteSecrets } from '@/lib/voting/secrets';
import { gpollSigner } from '../../lib/gpolls/duty';
import { gpollListView } from '../../lib/gpolls/view';
import { myHistory, historyCounts, type HistoryItem } from '../../../lib/core/history/history';

// GET /api/history — your own history (owner, 2026-12-21): what you took
// part in, by category, for your reference only. Computed on this device
// from records it holds and its own vote secrets; it is never published
// and only the signed-in account itself can read it.
export async function GET() {
  const session = await getServerSession(authOptions);
  const me = session?.user?.id;
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const mine = (await communityStorage.getAll()).filter((c) => c.id !== 'global' && c.memberIds.includes(me)).map((c) => c.id);
  const items: HistoryItem[] = await myHistory(serverView, me, {
    communityIds: mine,
    votedAnon: async (kind, id) => ((await getVoteSecrets(kind, id))?.voter?.ballotCids?.length ?? 0) > 0,
  });
  // Global's built-in polls you answered (this device's own record of them).
  const signer = gpollSigner();
  const g = signer ? await gpollListView(signer).catch(() => null) : null;
  for (const p of g?.polls ?? []) {
    if (!p.answered) continue;
    items.push({ key: `gpoll:${p.id}`, category: 'polls', id: p.id, kind: 'gpoll', title: p.question, communityId: 'global', actions: ['answered'], lastAt: 0, open: true });
  }
  return NextResponse.json({ items, counts: historyCounts(items) });
}
