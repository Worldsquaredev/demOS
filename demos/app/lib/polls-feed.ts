/**
 * Home-feed rule (ADR 046 merge): a poll stays in the feed until it is
 * answered or dismissed. Community polls list newest first, then the
 * global catalogue polls in catalogue order. Pure so the rule is
 * testable outside the dashboard component.
 */
export interface FeedCommunityPoll {
  id: string;
  title: string;
  communityId?: string | null;
  answered?: boolean;
  /** 5b/F reminder inputs: poll end and the rulebook's reminder hours. */
  endDate?: string | null;
  reminderHoursBefore?: number;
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
  cap: number;
  now?: number;
}): PollFeedItem[] {
  const { communityPolls, cataloguePolls, dismissed, muted, cap } = opts;
  const now = opts.now ?? Date.now();
  const items: PollFeedItem[] = [];
  for (const p of communityPolls) {
    if (!p.communityId || p.answered || muted?.has(p.communityId) || dismissed.has(`poll:${p.id}`)) continue;
    const end = p.endDate ? Date.parse(p.endDate) : NaN;
    const remindH = p.reminderHoursBefore ?? 0;
    const respondBy = remindH > 0 && Number.isFinite(end) &&
      now >= end - remindH * 3600_000 && now < end ? p.endDate! : undefined;
    items.push({
      key: `poll:${p.id}`, id: p.id, title: p.title,
      href: `/polls/${p.id}`, communityId: p.communityId, respondBy,
    });
  }
  // Growth suggestions sit with the polls under the same skip rules.
  // One already taken up links to that proposal instead of the
  // governance page.
  for (const s of opts.suggestions ?? []) {
    const key = `growth:${s.communityId}:${s.id}`;
    if (muted?.has(s.communityId) || dismissed.has(key)) continue;
    items.push({
      key, id: s.id, title: s.title,
      href: s.takenBy ? `/proposals/${s.takenBy}` : `/communities/${s.communityId}/governance`,
      communityId: s.communityId, suggestion: s,
    });
  }
  for (const r of opts.reviews ?? []) {
    const key = `review:${r.communityId}:${r.proposalId}`;
    if (muted?.has(r.communityId) || dismissed.has(key)) continue;
    items.push({
      key, id: r.proposalId, title: `Review: keep, change or end? ${r.title}`,
      href: `/proposals/new?communityId=${r.communityId}&reviewOf=${r.proposalId}`,
      communityId: r.communityId,
    });
  }
  // The catalogue polls belong to the global community — muting it
  // mutes them too, exactly like its regular polls.
  if (!muted?.has('global')) {
    for (const p of cataloguePolls) {
      if (p.answered || dismissed.has(`gpoll:${p.id}`)) continue;
      items.push({ key: `gpoll:${p.id}`, id: p.id, title: p.question, href: `/polls/${p.id}`, communityId: 'global' });
    }
  }
  return items.slice(0, cap);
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
