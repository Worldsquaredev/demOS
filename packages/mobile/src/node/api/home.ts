import { listCommunities, type CommunitySummary } from './communities';
import { listProposals, type ProposalSummary } from './proposals';
import { getAccountBallot, listVotes, type VoteContext, type VoteSummary } from './votes';
import { listGlobalPolls, type GpollPollView } from './gpolls';
import { activityFeed, type ActivityItem, type ActivityKind } from './activity';
import { getHiddenFeedKeys, getMutedCommunities } from './mutes';
import { me, view } from './common';
import { growthSuggestions, type GrowthSuggestion } from '../../vendor/core/governance/growth';
import { dueReviews, type DueReview } from '../../vendor/core/governance/outcome';
import type { CommunityRulebook } from '../../vendor/core/records/rules';
import { rankFeed, toMs, type Rankable } from '../../vendor/core/feed/rank';
import { communityResources } from './workspace';

type FeedTimestamp = string | number | Date | null;

export interface FeedVoteItem {
  type: 'vote';
  /** Skip/dedupe key — the vote identity `kind:id`. Activity events
   *  about this vote share the key, so a skip counts for both. */
  key: string;
  kind: 'poll' | 'election' | 'gpoll';
  /** Pushed-screen route for the tile body. */
  nav: 'vote' | 'gpoll';
  context: VoteContext;
  id: string;
  title: string;
  communityId: string | null;
  /** Ordering timestamp — catalogue polls carry none and sort last. */
  sortAt: FeedTimestamp;
  /** A 'vote-closing' event folded into this tile as a chip. */
  closing: boolean;
  /** When voting closes; the feed puts the soonest first. */
  endsAt?: FeedTimestamp;
  /** Already answered: stays (first, as yours) until it closes. */
  answered?: boolean;
}

/** A meeting in one of your groups (owner, 2026-12-21): at the top while it
 *  is happening, then by how soon it starts. */
export interface FeedMeetingItem {
  type: 'meeting';
  key: string;
  id: string;
  title: string;
  communityId: string;
  startsAt: string;
  endsAt: string | null;
  sortAt: FeedTimestamp;
  /** You set it up. */
  mine?: boolean;
}

export interface FeedUpdateItem {
  type: 'update';
  /** `kind:id` when the event is about a vote, otherwise a stable id
   *  from kind + target + time. */
  key: string;
  kind: ActivityKind;
  message: string;
  screen: string;
  params: Record<string, unknown>;
  communityId: string | null;
  sortAt: FeedTimestamp;
}

export interface FeedProposalItem {
  type: 'proposal';
  key: string;
  id: string;
  title: string;
  communityId: string | null;
  sortAt: FeedTimestamp;
}

export interface FeedSuggestionItem {
  type: 'suggestion';
  /** Skip/dedupe key — `growth:<communityId>:<suggestionId>`. */
  key: string;
  /** The `growth-<level>` id, carried as `fromSuggestion`. */
  suggestionId: string;
  title: string;
  summary: string;
  reason: string;
  ruleChange: CommunityRulebook;
  /** When a member already proposed it, the row links there. */
  takenBy?: string;
  communityId: string;
  sortAt: string | null;
}

export interface FeedReviewItem {
  type: 'review';
  /** Skip/dedupe key — `review:<communityId>:<proposalId>`. */
  key: string;
  proposalId: string;
  title: string;
  reviewAt: string;
  communityId: string;
  sortAt: string | null;
}

export type FeedItem = FeedVoteItem | FeedUpdateItem | FeedProposalItem | FeedSuggestionItem | FeedReviewItem | FeedMeetingItem;

export interface HomeContent {
  communities: CommunitySummary[];
  proposals: ProposalSummary[];
  votes: VoteSummary[];
  /** The global catalogue polls for the Browse "Polls" list — empty when
   *  the global community is muted on this device. */
  gpolls: GpollPollView[];
  /**
   * The Home "Activity" feed: open polls and elections from unmuted
   * joined communities, updates about your content, and new proposals
   * by other accounts — one list, newest first, catalogue polls last.
   * A row leaves the feed once it is answered or skipped — never
   * because it closed in the community list.
   */
  feed: FeedItem[];
}

export const HOME_FEED_CAP = 20;
export const COMMUNITY_FEED_CAP = 8;

/** A vote leaves the feed once the user has a recorded or in-flight choice. */
const answered = async (v: VoteSummary): Promise<boolean> => {
  if (v.my && v.my.state !== 'none' && !v.my.withdrawn) return true;
  if (!v.anonymous) return (await getAccountBallot(v.kind, v.id)) !== null;
  return false;
};

/** The vote key an activity event points at, when its target is a vote. */
const eventVoteKey = (e: ActivityItem): string | null =>
  e.screen === 'vote'
    ? `${String((e.params as { kind?: string })?.kind ?? 'poll')}:${String((e.params as { id?: string })?.id)}`
    : null;

function timestampOrNull(value: FeedTimestamp): number | null {
  const ms = typeof value === 'string' ? Date.parse(value) : value instanceof Date ? value.getTime() : value;
  return ms !== null && Number.isFinite(ms) ? ms : null;
}

/**
 * The merged Home/Activity feed — pure, so the merge rules are unit
 * testable. One item per vote: a 'vote-opened' event whose vote has a
 * tile is dropped, a 'vote-closing' becomes a chip on that tile, and
 * other vote events collapse into the tile's key. Items sort newest
 * first; catalogue polls carry no timestamp and sort last in their
 * catalogue order.
 */
export function buildActivityFeed(opts: {
  votes: FeedVoteItem[];
  events: ActivityItem[];
  proposals: ProposalSummary[];
  suggestions?: (GrowthSuggestion & { communityId: string })[];
  reviews?: (DueReview & { communityId: string })[];
  meetings?: FeedMeetingItem[];
  /** Groups this account joined; Global and other public content rank after them. */
  joinedIds?: ReadonlySet<string>;
  me: string | null;
  skipped?: ReadonlySet<string>;
  communityId?: string;
  cap?: number;
  now?: number;
}): FeedItem[] {
  const { votes, events, proposals, me: myId, communityId } = opts;
  const skipped = opts.skipped ?? new Set<string>();
  const cap = opts.cap ?? HOME_FEED_CAP;
  const inScope = (cid: string | null | undefined) =>
    communityId === undefined || cid === communityId;

  const scopedVotes = votes.filter((v) => inScope(v.communityId));
  const tileKeys = new Set(scopedVotes.map((v) => v.key));
  const closing = new Set<string>();
  const updates: FeedUpdateItem[] = [];
  for (const e of events) {
    if (!inScope(e.communityId ?? null)) continue;
    const voteKey = eventVoteKey(e);
    if (voteKey && tileKeys.has(voteKey)) {
      if (e.kind === 'vote-closing') closing.add(voteKey);
      continue;
    }
    const key = voteKey ??
      `act:${e.kind}:${String((e.params as { id?: string })?.id ?? '')}:${e.createdAt ?? ''}`;
    updates.push({
      type: 'update', key, kind: e.kind, message: e.message,
      screen: e.screen, params: e.params as Record<string, unknown>,
      communityId: e.communityId ?? null, sortAt: e.createdAt,
    });
  }

  const items: FeedItem[] = [
    ...scopedVotes.map((v) => (closing.has(v.key) ? { ...v, closing: true } : v)),
    ...updates,
    ...proposals
      .filter((p) => inScope(p.communityId))
      .map((p): FeedProposalItem => ({
        type: 'proposal', key: `proposal:${p.id}`, id: p.id, title: p.title,
        communityId: p.communityId, sortAt: p.updatedAt,
      })),
    // Growth suggestions (ADR 066) sit under the same skip rules;
    // sortAt null keeps them after dated items.
    ...(opts.suggestions ?? [])
      .filter((s) => inScope(s.communityId))
      .map((s): FeedSuggestionItem => ({
        type: 'suggestion', key: `growth:${s.communityId}:${s.id}`,
        suggestionId: s.id, title: s.title, summary: s.summary,
        reason: s.reason, ruleChange: s.ruleChange, takenBy: s.takenBy,
        communityId: s.communityId, sortAt: null,
      })),
    // 5b/J: adopted decisions past their review date ask "keep,
    // change or end?" until a review proposal is published.
    ...(opts.reviews ?? [])
      .filter((r) => inScope(r.communityId))
      .map((r): FeedReviewItem => ({
        type: 'review', key: `review:${r.communityId}:${r.proposalId}`,
        proposalId: r.proposalId, title: r.title, reviewAt: r.reviewAt,
        communityId: r.communityId, sortAt: null,
      })),
    ...(opts.meetings ?? []).filter((m) => inScope(m.communityId)),
  ];
  // One order for both apps (vendor/core/feed/rank.ts): meetings happening
  // now, then deadlines by time left, then news newest first; content from
  // your own groups before Global and other public content.
  const affiliated = (cid: string | null) => !!cid && cid !== 'global' && (!opts.joinedIds || opts.joinedIds.has(cid));
  // Yours first (owner, 2026-12-21): votes you answered, meetings you set
  // up, your own proposals, and updates about your things (the activity
  // events are about your content).
  const myProposal = new Set(proposals.filter((p) => !!myId && p.authorId === myId).map((p) => `proposal:${p.id}`));
  const isMine = (i: FeedItem) => (i.type === 'vote' && !!i.answered) || (i.type === 'meeting' && !!i.mine)
    || i.type === 'update' || (i.type === 'proposal' && myProposal.has(i.key));
  const rankable = (i: FeedItem): Rankable => {
    const base = { key: i.key, affiliated: affiliated(i.communityId), at: timestampOrNull(i.sortAt), mine: isMine(i) };
    if (i.type === 'meeting') return { ...base, meetingStart: toMs(i.startsAt), meetingEnd: toMs(i.endsAt) };
    if (i.type === 'vote') return { ...base, deadline: toMs(i.endsAt ?? null) };
    if (i.type === 'review') return { ...base, due: true };
    return base;
  };
  const ranked = rankFeed(items.map((item) => ({ ...rankable(item), item })), opts.now ?? Date.now(), { mineFirst: true }).map((r) => r.item);

  const out: FeedItem[] = [];
  const seen = new Set<string>();
  for (const i of ranked) {
    if (seen.has(i.key) || skipped.has(i.key)) continue;
    seen.add(i.key);
    out.push(i);
    if (out.length >= cap) break;
  }
  return out;
}

async function gatherFeed(communityId?: string) {
  const [communities, mutedIds, skipped] = await Promise.all([
    listCommunities(), getMutedCommunities(), getHiddenFeedKeys(),
  ]);
  const muted = new Set(mutedIds);
  const joined = communities.filter(c => c.myRole === 'owner' || c.myRole === 'member');
  const scoped = joined.filter(c => !muted.has(c.id) &&
    (communityId === undefined || c.id === communityId));
  const content = await Promise.all(scoped.map(async c => ({
    proposals: await listProposals(c.id),
    votes: await listVotes(c.id),
  })));
  const gpolls = await listGlobalPolls().catch(() => ({ polls: [] as GpollPollView[] }));
  const events = me() ? await activityFeed().catch(() => [] as ActivityItem[]) : [];

  const newest = (a: { updatedAt: string | null }, b: { updatedAt: string | null }) =>
    String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? ''));
  const allVotes = content.flatMap(c => c.votes).sort(newest);
  const tiles: FeedVoteItem[] = [];
  for (const v of allVotes) {
    if (v.status !== 'open' || skipped.has(`${v.kind}:${v.id}`)) continue;
    // An answered vote stays, first, until it closes; one with no closing date leaves once answered.
    const done = await answered(v);
    const end = v.endDate ? Date.parse(v.endDate) : NaN;
    if (done && !(Number.isFinite(end) && end > Date.now())) continue;
    tiles.push({
      answered: done,
      type: 'vote', key: `${v.kind}:${v.id}`, kind: v.kind, nav: 'vote',
      context: v.context, id: v.id, title: v.title,
      communityId: v.communityId, sortAt: v.updatedAt ?? v.startDate, closing: false, endsAt: v.endDate,
    });
  }
  // The catalogue polls belong to the global community — muting it
  // mutes them too, exactly like its regular polls.
  if ((!communityId || communityId === 'global') && !muted.has('global')) {
    for (const p of gpolls.polls) {
      if (p.answered || skipped.has(`gpoll:${p.id}`)) continue;
      tiles.push({
        type: 'vote', key: `gpoll:${p.id}`, kind: 'gpoll', nav: 'gpoll',
        context: 'poll', id: p.id, title: p.question,
        communityId: 'global', sortAt: null, closing: false,
      });
    }
  }
  const proposals = content.flatMap(c => c.proposals).sort(newest);
  // Growth suggestions fire per scoped community against the shared view.
  const now = Date.now();
  const suggestionLists = await Promise.all(
    scoped.map(async (c) =>
      (await growthSuggestions(view(), c.id, now).catch(() => [] as GrowthSuggestion[]))
        .map((s) => ({ ...s, communityId: c.id }))));
  const suggestions = suggestionLists.flat();
  const reviewLists = await Promise.all(
    scoped.map(async (c) =>
      (await dueReviews(view(), c.id, now).catch(() => [] as DueReview[]))
        .map((r) => ({ ...r, communityId: c.id }))));
  const reviews = reviewLists.flat();
  const meetingLists = await Promise.all(scoped.filter((c) => c.id !== 'global').map(async (c) =>
    (await communityResources(c.id, 'event').catch(() => [])).flatMap((m): FeedMeetingItem[] => {
      const startsAt = m.startDate ?? null;
      if (!startsAt || toMs(startsAt) === null) return [];
      return [{ type: 'meeting', key: `meeting:${m.id}`, id: m.id, title: m.title, communityId: c.id,
        startsAt, endsAt: m.endDate ?? null, sortAt: startsAt, mine: !!m.mine }];
    })));
  const meetings = meetingLists.flat().filter((m) => !skipped.has(m.key));
  const joinedIds = new Set(joined.map((c) => c.id));
  return { joined, joinedIds, muted, skipped, proposals, votes: allVotes, tiles, events, suggestions, reviews, meetings,
    gpolls: muted.has('global') ? [] : gpolls.polls };
}

/**
 * The Browse "Polls" list appends the global catalogue after the
 * account's own polls, in catalogue order. Catalogue polls are always
 * open, so they appear under All and Open, never Ended; the title
 * search applies. Pure so the merge rules are testable.
 */
export function browseCataloguePolls<T extends { question: string }>(
  polls: T[], state: 'all' | 'open' | 'ended', query: string,
): T[] {
  if (state === 'ended') return [];
  const q = query.trim().toLocaleLowerCase();
  return polls.filter((p) => !q || p.question.toLocaleLowerCase().includes(q));
}

export async function homeContent(): Promise<HomeContent> {
  const g = await gatherFeed();
  return {
    communities: g.joined,
    proposals: g.proposals,
    votes: g.votes,
    gpolls: g.gpolls,
    feed: buildActivityFeed({
      votes: g.tiles, events: g.events, proposals: g.proposals,
      suggestions: g.suggestions, reviews: g.reviews, meetings: g.meetings, joinedIds: g.joinedIds,
      me: me(), skipped: g.skipped, cap: HOME_FEED_CAP,
    }),
  };
}

/** The community page's Activity section — same rules filtered to one
 *  community (the catalogue polls only for demOS global), capped low. */
export async function communityFeed(communityId: string): Promise<FeedItem[]> {
  const g = await gatherFeed(communityId);
  return buildActivityFeed({
    votes: g.tiles, events: g.events, proposals: g.proposals,
    suggestions: g.suggestions, reviews: g.reviews, meetings: g.meetings, joinedIds: g.joinedIds,
    me: me(), skipped: g.skipped, communityId, cap: COMMUNITY_FEED_CAP,
  });
}
