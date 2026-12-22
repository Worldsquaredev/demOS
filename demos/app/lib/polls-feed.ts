/**
 * Home-feed rule (ADR 046 merge): a poll stays in the feed until it is
 * answered or dismissed. Since 2026-12-21 (owner) the Home "Activity" list
 * also carries meetings and updates, in the order both apps share
 * (lib/core/feed/rank.ts): meetings happening now, then deadlines by time
 * left, then news newest first; your groups before Global and other public
 * content. Pure so the rule is testable outside the dashboard component.
 */
import { rankFeed, toMs, type Rankable } from '../../lib/core/feed/rank';

export interface FeedMeeting { id: string; title: string; communityId: string; start: string; end?: string | null; link?: string; createdById?: string }
/** `mine`: about something this account created or took part in (it goes to "My stuff"). */
export interface FeedUpdate { key: string; message: string; href: string; communityId?: string | null; at?: string | null; mine?: boolean }
export interface FeedCommunityPoll {
  id: string;
  title: string;
  communityId?: string | null;
  answered?: boolean;
  /** 5b/F reminder inputs: poll end and the rulebook's reminder hours. */
  endDate?: string | null;
  reminderHoursBefore?: number;
  /** Who created the poll (owner, 2026-12-21: yours go to "My stuff"). */
  createdById?: string;
}

export interface FeedCataloguePoll {
  id: string;
  question: string;
  answered: boolean;
}

export interface FeedSuggestion {
  /** `growth-<level>` — carried as `fromSuggestion` on the proposal. */
  id: string;
  communityId: string;
  title: string;
  summary: string;
  reason: string;
  ruleChange: Record<string, unknown>;
  /** Proposal id when a member already took the suggestion up. */
  takenBy?: string;
}

export interface FeedReview {
  proposalId: string;
  communityId: string;
  title: string;
  reviewAt: string;
}

export interface PollFeedItem {
  /** Dismissal key — the poll identity `kind:id`, or `growth:<cid>:<id>`
   *  for a growth suggestion. */
  key: string;
  /** What the row is: a poll (expands to its ballot) or a link row. */
  kind?: 'poll' | 'gpoll' | 'suggestion' | 'review' | 'meeting' | 'update';
  /** Meetings: start and end; polls: when voting closes. */
  startsAt?: string;
  endsAt?: string | null;
  /** Updates: when it happened. */
  at?: string | null;
  /** Created by this account or taken part in directly: shown under "My stuff"
   *  on Home, never also under Activity (owner, 2026-12-21). */
  mine?: boolean;
  id: string;
  title: string;
  href: string;
  communityId: string;
  /** Set on growth-suggestion rows (ADR 066): the tile expands to the
   *  suggestion text and a Propose/Second action instead of a ballot. */
  suggestion?: FeedSuggestion;
  /** 5b/F: inside the reminder window and unanswered — the tile carries
   *  "Respond by <time>". */
  respondBy?: string;
}

export function pollsFeedItems(opts: {
  communityPolls: FeedCommunityPoll[];
  cataloguePolls: FeedCataloguePoll[];
  dismissed: ReadonlySet<string>;
  muted?: ReadonlySet<string>;
  suggestions?: FeedSuggestion[];
  /** 5b/J: decisions whose review date has arrived, until a review
   *  proposal is published. */
  reviews?: FeedReview[];
  meetings?: FeedMeeting[];
  updates?: FeedUpdate[];
  /** Groups this account joined; Global and other public content rank after them. */
  affiliatedIds?: ReadonlySet<string>;
  /** This account: polls and meetings it created count as its own. */
  me?: string | null;
  cap: number;
  now?: number;
}): PollFeedItem[] {
  const { communityPolls, cataloguePolls, dismissed, muted, cap } = opts;
  const now = opts.now ?? Date.now();
  const items: PollFeedItem[] = [];
  for (const p of communityPolls) {
    if (!p.communityId || muted?.has(p.communityId) || dismissed.has(`poll:${p.id}`)) continue;
    const end = p.endDate ? Date.parse(p.endDate) : NaN;
    const created = !!opts.me && p.createdById === opts.me;
    // An answered poll stays, under "My stuff", until it closes; one with no
    // closing date leaves once answered (the ADR 046 rule).
    if (p.answered && !(Number.isFinite(end) && end > now)) continue;
    const mine = created || !!p.answered;
    const remindH = p.reminderHoursBefore ?? 0;
    const respondBy = remindH > 0 && Number.isFinite(end) &&
      now >= end - remindH * 3600_000 && now < end ? p.endDate! : undefined;
    items.push({
      key: `poll:${p.id}`, kind: 'poll', id: p.id, title: p.title,
      href: `/polls/${p.id}`, communityId: p.communityId, respondBy: p.answered ? undefined : respondBy, endsAt: p.endDate ?? null, mine,
    });
  }
  // Growth suggestions sit with the polls under the same skip rules.
  // One already taken up links to that proposal instead of the
  // governance page.
  for (const s of opts.suggestions ?? []) {
    const key = `growth:${s.communityId}:${s.id}`;
    if (muted?.has(s.communityId) || dismissed.has(key)) continue;
    items.push({
      key, kind: 'suggestion', id: s.id, title: s.title,
      href: s.takenBy ? `/proposals/${s.takenBy}` : `/communities/${s.communityId}/governance`,
      communityId: s.communityId, suggestion: s,
    });
  }
  for (const r of opts.reviews ?? []) {
    const key = `review:${r.communityId}:${r.proposalId}`;
    if (muted?.has(r.communityId) || dismissed.has(key)) continue;
    items.push({
      key, kind: 'review', id: r.proposalId, title: `Review: keep, change or end? ${r.title}`,
      href: `/proposals/new?communityId=${r.communityId}&reviewOf=${r.proposalId}`,
      communityId: r.communityId,
    });
  }
  // The catalogue polls belong to the global community — muting it
  // mutes them too, exactly like its regular polls.
  if (!muted?.has('global')) {
    for (const p of cataloguePolls) {
      if (p.answered || dismissed.has(`gpoll:${p.id}`)) continue;
      items.push({ key: `gpoll:${p.id}`, kind: 'gpoll', id: p.id, title: p.question, href: `/polls/${p.id}`, communityId: 'global' });
    }
  }
  for (const m of opts.meetings ?? []) {
    const key = `meeting:${m.id}`;
    if (muted?.has(m.communityId) || dismissed.has(key)) continue;
    items.push({ key, kind: 'meeting', id: m.id, title: m.title, href: m.link || `/communities/${m.communityId}?tab=meetings`,
      communityId: m.communityId, startsAt: m.start, endsAt: m.end ?? null, mine: !!opts.me && m.createdById === opts.me });
  }
  for (const u of opts.updates ?? []) {
    if ((u.communityId && muted?.has(u.communityId)) || dismissed.has(u.key)) continue;
    items.push({ key: u.key, kind: 'update', id: u.key, title: u.message, href: u.href, communityId: u.communityId ?? '', at: u.at ?? null, mine: !!u.mine });
  }
  const affiliated = (cid: string) => !!cid && cid !== 'global' && (!opts.affiliatedIds || opts.affiliatedIds.has(cid));
  const rankable = (i: PollFeedItem): Rankable => {
    const base = { key: i.key, affiliated: affiliated(i.communityId), at: toMs(i.at ?? null) };
    if (i.kind === 'meeting') return { ...base, meetingStart: toMs(i.startsAt), meetingEnd: toMs(i.endsAt) };
    if (i.kind === 'poll') return { ...base, deadline: toMs(i.endsAt ?? null) };
    if (i.kind === 'review') return { ...base, due: true };
    return base;
  };
  const seen = new Set<string>();
  return rankFeed(items.map((item) => ({ ...rankable(item), item })), now)
    .map((r) => r.item)
    .filter((i) => (seen.has(i.key) ? false : (seen.add(i.key), true)))
    .slice(0, cap);
}

export type PollsBrowseTab =
  'all' | 'active' | 'upcoming' | 'ended' | 'drafts' | 'participated' | 'created';

/**
 * The /polls browse list appends the global catalogue after the
 * account's own polls, in catalogue order (ADR 046: catalogue polls
 * present exactly like regular polls). They are always open — under
 * All and Active, never Upcoming, Ended, My Drafts or Created;
 * Participated keeps only answered ones. A tag filter hides them
 * (they carry no tags), muting the global community hides them too,
 * and the title search applies. Pure so the rule is testable.
 */
export function browseCataloguePolls<T extends { question: string; answered?: boolean }>(opts: {
  polls: T[];
  tab: PollsBrowseTab;
  query: string;
  tagActive: boolean;
  muted?: ReadonlySet<string>;
}): T[] {
  const { polls, tab, query, tagActive, muted } = opts;
  if (muted?.has('global') || tagActive) return [];
  if (tab === 'upcoming' || tab === 'ended' || tab === 'drafts' || tab === 'created') return [];
  let list = tab === 'participated' ? polls.filter((p) => p.answered === true) : polls;
  const q = query.trim().toLowerCase();
  if (q) list = list.filter((p) => p.question.toLowerCase().includes(q));
  return list;
}
