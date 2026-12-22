/**
 * Your history on the phone (owner, 2026-12-21; rules in
 * vendor/core/history/history.ts): private, worked out on this phone from
 * the records it holds and its own vote secrets. Never sent anywhere.
 */
import { myHistory, historyCounts, type HistoryCategory, type HistoryItem } from '../../vendor/core/history/history';
import { getVoteSecrets } from '../secrets';
import { listCommunities } from './communities';
import { listGlobalPolls } from './gpolls';
import { me, view } from './common';

export async function getHistory(): Promise<{ items: HistoryItem[]; counts: Record<HistoryCategory, number> }> {
  const my = me();
  if (!my) return { items: [], counts: historyCounts([]) };
  const groups = (await listCommunities()).filter((c) => !c.virtual && (c.myRole === 'member' || c.myRole === 'owner')).map((c) => c.id);
  const items = await myHistory(view(), my, {
    communityIds: groups,
    votedAnon: async (kind, id) => ((await getVoteSecrets(kind, id))?.voter?.ballotCids?.length ?? 0) > 0,
  });
  const g = await listGlobalPolls().catch(() => ({ polls: [] as { id: string; question: string; answered: boolean }[] }));
  for (const p of g.polls) {
    if (p.answered) items.push({ key: `gpoll:${p.id}`, category: 'polls', id: p.id, kind: 'gpoll', title: p.question, communityId: 'global', actions: ['answered'], lastAt: 0, open: true });
  }
  return { items, counts: historyCounts(items) };
}
