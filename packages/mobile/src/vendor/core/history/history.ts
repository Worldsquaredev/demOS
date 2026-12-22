/**
 * Your history (owner, 2026-12-21): what this account took part in, by
 * category, for its own reference only. Computed on the device from
 * records it already holds; never published, never sent anywhere.
 *
 *   proposals  — you wrote, seconded, commented on, or voted on it
 *   polls      — you created, answered or commented on it
 *   elections  — you created it, voted, or stood as a candidate
 *   moderation — you reported something or voted in a moderation review
 *
 * Each item counts once however many of these you did. Anonymous ballots
 * leave no trace of their voter in shared records, so the apps pass
 * `votedAnon`, which reads this device's own vote secrets.
 * No platform APIs: the phone uses a vendored copy.
 */
import type { ReplicaView } from '../records/types';

export type HistoryCategory = 'proposals' | 'polls' | 'elections' | 'moderation';
export type HistoryAction =
  'wrote' | 'seconded' | 'commented' | 'voted' | 'created' | 'answered' | 'candidate' | 'reported' | 'reviewed';

export interface HistoryItem {
  key: string;
  category: HistoryCategory;
  /** The record to open: a proposal, poll or election id; for a report, the reported record. */
  id: string;
  /** 'poll' | 'election' | 'proposal' | 'gpoll' | the reported record's type. */
  kind: string;
  title: string;
  communityId: string | null;
  actions: HistoryAction[];
  /** Your latest action on it (ms). */
  lastAt: number;
  /** Still open, so something can still be done (a vote changed, a second added). */
  open: boolean;
}

export const HISTORY_CATEGORIES: HistoryCategory[] = ['proposals', 'polls', 'elections', 'moderation'];

const isModerationPoll = (d: { id?: string; proposalId?: string }) =>
  !!d && (String(d.id ?? '').startsWith('moderation|') || String(d.proposalId ?? '').startsWith('moderation:'));

function openNow(d: { status?: string; endDate?: string | null } | undefined, now: number): boolean {
  if (!d) return false;
  if (d.status && d.status !== 'PUBLISHED' && d.status !== 'ACTIVE' && d.status !== 'published') return false;
  const end = d.endDate ? Date.parse(d.endDate) : NaN;
  return !Number.isFinite(end) || end > now;
}

export async function myHistory(view: ReplicaView, me: string, opts: {
  votedAnon?: (kind: 'poll' | 'election', id: string) => Promise<boolean>;
  /** Groups to check for anonymous votes (where you are a member). */
  communityIds?: readonly string[];
  now?: number;
} = {}): Promise<HistoryItem[]> {
  const now = opts.now ?? Date.now();
  const items = new Map<string, HistoryItem>();
  const touch = (key: string, base: Omit<HistoryItem, 'actions' | 'lastAt' | 'key'>, action: HistoryAction, at: number | undefined) => {
    const cur = items.get(key) ?? { key, ...base, actions: [], lastAt: 0 };
    if (!cur.actions.includes(action)) cur.actions.push(action);
    cur.lastAt = Math.max(cur.lastAt, at ?? 0);
    items.set(key, cur);
  };
  const proposalBase = async (id: string) => {
    const p = await view.head('proposal', id);
    return p ? { category: 'proposals' as const, id, kind: 'proposal', title: String(p.data.title ?? 'A proposal'), communityId: p.data.communityId ?? null, open: !['archived'].includes(p.data.status) } : null;
  };
  const pollPlace = async (pollId: string) => {
    const poll = await view.head('poll', pollId);
    if (!poll) return null;
    const d = poll.data;
    if (isModerationPoll(d)) {
      return { key: `moderation:${pollId}`, base: { category: 'moderation' as const, id: pollId, kind: 'poll', title: String(d.title ?? 'A moderation review'), communityId: d.communityId ?? null, open: openNow(d, now) }, action: 'reviewed' as const };
    }
    if (d.proposalId) {
      const b = await proposalBase(String(d.proposalId));
      return b ? { key: `proposal:${d.proposalId}`, base: { ...b, open: b.open || openNow(d, now) }, action: 'voted' as const } : null;
    }
    return { key: `poll:${pollId}`, base: { category: 'polls' as const, id: pollId, kind: 'poll', title: String(d.title ?? 'A poll'), communityId: d.communityId ?? null, open: openNow(d, now) }, action: 'answered' as const };
  };

  // Proposals you wrote and seconded.
  for (const p of await view.heads('proposal', (d) => d.ownerId === me)) {
    const b = await proposalBase(p.data.id);
    if (b) touch(`proposal:${p.data.id}`, b, 'wrote', p.timestamp);
  }
  for (const s of await view.heads('second', (d) => d.authorId === me)) {
    const b = await proposalBase(String(s.data.proposalId));
    if (b) touch(`proposal:${s.data.proposalId}`, b, 'seconded', s.timestamp);
  }
  // Polls and elections you created.
  for (const p of await view.heads('poll', (d) => (d.createdById ?? d.authorId) === me)) {
    if (p.data.proposalId || isModerationPoll(p.data)) continue;
    touch(`poll:${p.data.id}`, { category: 'polls', id: p.data.id, kind: 'poll', title: String(p.data.title ?? 'A poll'), communityId: p.data.communityId ?? null, open: openNow(p.data, now) }, 'created', p.timestamp);
  }
  const electionBase = async (id: string) => {
    const e = await view.head('election', id);
    return e ? { category: 'elections' as const, id, kind: 'election', title: String(e.data.title ?? 'An election'), communityId: e.data.communityId ?? null, open: openNow(e.data, now) } : null;
  };
  for (const e of await view.heads('election', (d) => d.authorId === me)) {
    const b = await electionBase(e.data.id);
    if (b) touch(`election:${e.data.id}`, b, 'created', e.timestamp);
  }
  for (const c of await view.heads('candidacy', (d) => d.authorId === me)) {
    const b = await electionBase(String(c.data.electionId));
    if (b) touch(`election:${c.data.electionId}`, b, 'candidate', c.timestamp);
  }
  // Named ballots.
  for (const b of await view.heads('ballot', (d) => d.authorId === me && d.withdrawn !== true)) {
    const place = await pollPlace(String(b.data.pollId));
    if (place) touch(place.key, place.base, place.action, b.timestamp);
  }
  for (const b of await view.heads('election-ballot', (d) => d.authorId === me && d.withdrawn !== true)) {
    const base = await electionBase(String(b.data.electionId));
    if (base) touch(`election:${b.data.electionId}`, base, 'voted', b.timestamp);
  }
  // Anonymous ballots: only this device knows they were yours.
  if (opts.votedAnon && opts.communityIds?.length) {
    const groups = new Set(opts.communityIds);
    for (const p of await view.heads('poll', (d) => groups.has(d.communityId))) {
      if (await opts.votedAnon('poll', p.data.id).catch(() => false)) {
        const place = await pollPlace(p.data.id);
        if (place) touch(place.key, place.base, place.action, p.timestamp);
      }
    }
    for (const e of await view.heads('election', (d) => groups.has(d.communityId))) {
      if (await opts.votedAnon('election', e.data.id).catch(() => false)) {
        const base = await electionBase(e.data.id);
        if (base) touch(`election:${e.data.id}`, base, 'voted', e.timestamp);
      }
    }
  }
  // Comments, by what they are on.
  for (const c of await view.heads('comment', (d) => d.authorId === me && d.deleted !== true)) {
    const type = String(c.data.targetType ?? '');
    const target = String(c.data.targetId ?? '');
    if (type === 'proposal') {
      const b = await proposalBase(target);
      if (b) touch(`proposal:${target}`, b, 'commented', c.timestamp);
    } else if (type === 'poll') {
      const place = await pollPlace(target);
      if (place) touch(place.key, place.base, 'commented', c.timestamp);
    } else if (type === 'election') {
      const b = await electionBase(target);
      if (b) touch(`election:${target}`, b, 'commented', c.timestamp);
    }
  }
  // Reports you made, and review ballots on accounts.
  for (const r of await view.heads('report', (d) => d.authorId === me)) {
    const type = String(r.data.targetType ?? 'record');
    const target = type === 'account' ? null : await view.head(type, String(r.data.targetId));
    const title = String(target?.data?.title ?? target?.data?.name ?? (type === 'account' ? 'An account' : type === 'comment' ? 'A comment' : 'Something'));
    touch(`report:${r.data.id}`, { category: 'moderation', id: String(r.data.targetId), kind: type, title: `Reported: ${title}`, communityId: target?.data?.communityId ?? null, open: false }, 'reported', r.timestamp);
  }
  for (const b of await view.heads('account-review-ballot', (d) => d.authorId === me)) {
    const reviewId = String(b.data.reviewId ?? b.data.id).split('|')[0];
    touch(`review:${reviewId}`, { category: 'moderation', id: reviewId, kind: 'account-review', title: 'An account review', communityId: b.data.communityId ?? null, open: false }, 'reviewed', b.timestamp);
  }
  return [...items.values()].sort((a, b) => b.lastAt - a.lastAt);
}

/** How many items in each category. */
export function historyCounts(items: readonly HistoryItem[]): Record<HistoryCategory, number> {
  const out: Record<HistoryCategory, number> = { proposals: 0, polls: 0, elections: 0, moderation: 0 };
  for (const i of items) out[i.category]++;
  return out;
}

export type HistorySort = 'recent' | 'oldest' | 'title';
/** The History page's search: category, free text, open-only, and order. */
export function filterHistory(items: readonly HistoryItem[], q: {
  category?: HistoryCategory | 'all'; text?: string; openOnly?: boolean; action?: HistoryAction | 'all'; sort?: HistorySort;
}): HistoryItem[] {
  const text = (q.text ?? '').trim().toLocaleLowerCase();
  const out = items.filter((i) =>
    (!q.category || q.category === 'all' || i.category === q.category) &&
    (!text || i.title.toLocaleLowerCase().includes(text)) &&
    (!q.openOnly || i.open) &&
    (!q.action || q.action === 'all' || i.actions.includes(q.action)));
  const sort = q.sort ?? 'recent';
  return out.sort((a, b) => sort === 'title' ? a.title.localeCompare(b.title) : sort === 'oldest' ? a.lastAt - b.lastAt : b.lastAt - a.lastAt);
}

export const ACTION_LABEL: Record<HistoryAction, string> = {
  wrote: 'You wrote it', seconded: 'You seconded it', commented: 'You commented', voted: 'You voted',
  created: 'You created it', answered: 'You answered', candidate: 'You stood as a candidate',
  reported: 'You reported it', reviewed: 'You voted in the review',
};
export const CATEGORY_LABEL: Record<HistoryCategory, string> = {
  proposals: 'Proposals', polls: 'Polls', elections: 'Elections', moderation: 'Moderation',
};
