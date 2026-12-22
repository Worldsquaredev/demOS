/** @jest-environment node */
import { resolveHead } from '../records/heads';
import type { ReplicaView } from '../records/types';
import { myHistory, historyCounts, filterHistory } from './history';

let n = 0;
const rec = (data: Record<string, unknown>, timestamp = 1000 + n) => ({ cid: `c${n++}`, timestamp, data } as any);
function view(records: any[]): ReplicaView {
  const versions = async (type: string, id: string) => records.filter((o) => o.data.type === type && o.data.id === id);
  const v: Partial<ReplicaView> = {
    versions,
    head: async (type: string, id: string) => resolveHead(await versions(type, id)).head,
    heads: async (type: string, filter?: (d: any) => boolean) => {
      const ids = new Set(records.filter((o) => o.data.type === type).map((o) => o.data.id));
      const out = [];
      for (const id of ids) { const h = resolveHead(await versions(type, id)).head; if (h && (!filter || filter(h.data))) out.push(h); }
      return out;
    },
  };
  return v as ReplicaView;
}

const ME = 'did:demos:me';
const future = new Date(Date.now() + 86400_000).toISOString();
const records = [
  rec({ type: 'proposal', id: 'p1', title: 'Mine', ownerId: ME, authorId: ME, communityId: 'c1', status: 'published' }),
  rec({ type: 'proposal', id: 'p2', title: 'Theirs', ownerId: 'x', authorId: 'x', communityId: 'c1', status: 'published' }),
  rec({ type: 'proposal', id: 'p3', title: 'Untouched', ownerId: 'x', authorId: 'x', communityId: 'c1' }),
  rec({ type: 'second', id: `p2|${ME}`, proposalId: 'p2', authorId: ME, active: true }),
  rec({ type: 'poll', id: 'decision', proposalId: 'p2', title: 'Respond: Theirs', communityId: 'c1', status: 'PUBLISHED', endDate: future }),
  rec({ type: 'ballot', id: `decision|${ME}`, pollId: 'decision', authorId: ME }),
  rec({ type: 'poll', id: 'q1', title: 'Picnic day?', communityId: 'c1', createdById: ME, authorId: ME, status: 'PUBLISHED', endDate: future }),
  rec({ type: 'poll', id: 'q2', title: 'Colour?', communityId: 'c1', createdById: 'x', authorId: 'x', status: 'PUBLISHED', endDate: future }),
  rec({ type: 'poll', id: 'moderation|r1', title: 'Remove this comment?', communityId: 'c1', status: 'PUBLISHED' }),
  rec({ type: 'ballot', id: `moderation|r1|${ME}`, pollId: 'moderation|r1', authorId: ME }),
  rec({ type: 'election', id: 'e1', title: 'Treasurer', communityId: 'c1', authorId: 'x' }),
  rec({ type: 'candidacy', id: `e1|${ME}`, electionId: 'e1', authorId: ME }),
  rec({ type: 'comment', id: 'k1', targetType: 'proposal', targetId: 'p3', authorId: ME }),
  rec({ type: 'report', id: 'r1', targetType: 'proposal', targetId: 'p2', authorId: ME, category: 'spam' }),
];

describe('your history (owner, 2026-12-21)', () => {
  it('counts each item once, in the right category', async () => {
    const items = await myHistory(view(records), ME, {
      votedAnon: async (kind, id) => kind === 'poll' && id === 'q2', communityIds: ['c1'],
    });
    expect(historyCounts(items)).toEqual({ proposals: 3, polls: 2, elections: 1, moderation: 2 });
    const p2 = items.find((i) => i.key === 'proposal:p2')!;
    expect(p2.actions.sort()).toEqual(['seconded', 'voted']);
    expect(items.find((i) => i.key === 'poll:q2')?.actions).toEqual(['answered']);
    expect(items.find((i) => i.key === 'election:e1')?.actions).toEqual(['candidate']);
    expect(items.some((i) => i.key === 'poll:decision')).toBe(false);
  });

  it('nothing for someone else, and anonymous votes only through this device', async () => {
    expect(await myHistory(view(records), 'did:demos:nobody')).toEqual([]);
    const withoutSecrets = await myHistory(view(records), ME);
    expect(withoutSecrets.some((i) => i.key === 'poll:q2')).toBe(false);
  });

  it('searches by category, text, open items and action, in any order', async () => {
    const items = await myHistory(view(records), ME);
    expect(filterHistory(items, { category: 'polls' }).map((i) => i.key)).toEqual(['poll:q1']);
    expect(filterHistory(items, { text: 'treas' }).map((i) => i.key)).toEqual(['election:e1']);
    expect(filterHistory(items, { action: 'wrote' }).map((i) => i.key)).toEqual(['proposal:p1']);
    expect(filterHistory(items, { sort: 'title' })[0].title.localeCompare(filterHistory(items, { sort: 'title' })[1].title)).toBeLessThanOrEqual(0);
    expect(filterHistory(items, { openOnly: true }).every((i) => i.open)).toBe(true);
  });
});
