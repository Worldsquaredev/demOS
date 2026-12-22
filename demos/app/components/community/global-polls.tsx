'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from 'next-auth/react';
import { Activity, BarChart3, CalendarDays, ChevronDown, FileText, Users, X } from 'lucide-react';
import { SectionHeader } from '@/components/ds/section-header';
import Link from 'next/link';
import { pollsFeedItems, type FeedSuggestion, type FeedReview, type FeedMeeting, type FeedUpdate, type PollFeedItem } from '@/lib/polls-feed';
import { mergeFeed } from '@/lib/merge-feed';
import { getHiddenFeedKeys, MUTES_EVENT, skipFeedItem } from '@/lib/ui/local-prefs';
import { useMutedCommunities } from '@/components/shell/use-workspace-data';
import { IconChip } from '@/components/ds/icon-chip';
import { PollVoteBody } from '@/components/polls/poll-vote-body';
import { GpollBody } from '@/components/polls/gpoll-body';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';

export interface GpollListItem {
  id: string;
  section: 'B' | 'C' | 'A' | 'D';
  question: string;
  options: string[];
  kind: 'single' | 'ranked';
  answered: boolean;
  myChoice?: number | number[];
  pending: boolean;
  ringSize?: number;
}

export interface GpollListResponse {
  state: 'no-account' | 'no-key-yet' | 'waiting-for-members' | 'ready' | 'key-conflict';
  polls: GpollListItem[];
}

export function useGlobalPolls(enabled = true) {
  return useQuery<GpollListResponse>({
    queryKey: ['global-polls'],
    queryFn: async () => {
      const res = await fetch('/api/global-polls');
      if (!res.ok) throw new Error('Failed to load polls');
      return res.json();
    },
    enabled,
  });
}

interface CommunityPollRow {
  id: string;
  title: string;
  communityId?: string | null;
  status: string;
  createdAt?: string;
  endDate?: string | null;
  createdById?: string;
}

function readSkipped(): Set<string> {
  return getHiddenFeedKeys();
}

/**
 * Dashboard feed: open polls from every joined community (the global
 * community's catalogue polls included), in one list. A poll stays
 * until it is answered or skipped here (skips hide it until the next
 * day, permanently on the third skip) — it always remains in its
 * community's polls section.
 */
export function PollsFeed({
  mineIds,
  communityNames,
  updates = [],
  title = 'Polls to answer',
  href = '/communities/global?tab=polls',
  cap = 4,
  show = 'all',
  emptyText = 'Nothing needs you right now. Meetings, votes and news from your groups show up here.',
  collapsible = false,
  defaultOpen = true,
}: {
  mineIds: Set<string>;
  communityNames: Map<string, string>;
  /** Home "Activity" (owner, 2026-12-21): updates about your content, in the same list. */
  updates?: FeedUpdate[];
  title?: string;
  href?: string;
  cap?: number;
  /** Home shows "My stuff" (yours) and "Activity" (the rest) without
   *  repeating an item; the Activity page shows everything (owner, 2026-12-21). */
  show?: 'mine' | 'others' | 'all';
  emptyText?: string;
  /** A title bar that opens and closes the list (Home's Activity starts
   *  closed, My stuff open; owner, 2026-12-21). The choice is kept on this device. */
  collapsible?: boolean;
  defaultOpen?: boolean;
}) {
  const openKey = `demos.home.${show}.open`;
  const [sectionOpen, setSectionOpen] = useState(defaultOpen);
  useEffect(() => {
    if (!collapsible) return;
    try { const v = localStorage.getItem(openKey); if (v !== null) setSectionOpen(v === '1'); } catch { /* private mode */ }
  }, [collapsible, openKey]);
  const toggleSection = () => {
    const next = !sectionOpen;
    setSectionOpen(next);
    try { localStorage.setItem(openKey, next ? '1' : '0'); } catch { /* private mode */ }
  };
  const { data: gpolls, isFetched: gpollsFetched } = useGlobalPolls();
  const { data: communityPolls, isFetched: pollsFetched } = useQuery<CommunityPollRow[]>({
    queryKey: ['polls-feed'],
    queryFn: async () => {
      const res = await fetch('/api/polls?limit=50');
      if (!res.ok) throw new Error('Failed to load polls');
      const body = await res.json();
      return Array.isArray(body) ? body : (body.data ?? []);
    },
  });
  const { data: votedPolls, isFetched: votedFetched } = useQuery<CommunityPollRow[]>({
    queryKey: ['polls-feed-voted'],
    queryFn: async () => {
      const res = await fetch('/api/polls?mine=voted&limit=50');
      if (!res.ok) return [];
      const body = await res.json();
      return Array.isArray(body) ? body : (body.data ?? []);
    },
  });
  // Growth suggestions (ADR 066): one query per joined community, the
  // community detail response carries them for members.
  const communityIds = [...mineIds].sort();
  const suggestionQueries = useQueries({
    queries: communityIds.map((cid) => ({
      queryKey: ['growth-suggestions', cid],
      queryFn: async () => {
        const res = await fetch(`/api/communities/${cid}`);
        if (!res.ok) return [] as FeedSuggestion[];
        const body = await res.json();
        return ((body.growthSuggestions ?? []) as Omit<FeedSuggestion, 'communityId'>[])
          .map((s) => ({ ...s, communityId: cid }));
      },
    })),
  });
  const suggestions = suggestionQueries.flatMap((q) => q.data ?? []);
  const suggestionsFetched = suggestionQueries.every((q) => q.isFetched);
  // Due reviews (5b/J): same per-community fetch, carried on the same
  // community detail response.
  const reviewQueries = useQueries({
    queries: communityIds.map((cid) => ({
      queryKey: ['due-reviews', cid],
      queryFn: async () => {
        const res = await fetch(`/api/communities/${cid}`);
        if (!res.ok) return [] as FeedReview[];
        const body = await res.json();
        return ((body.dueReviews ?? []) as Omit<FeedReview, 'communityId'>[])
          .map((r) => ({ ...r, communityId: cid }));
      },
    })),
  });
  const reviews = reviewQueries.flatMap((q) => q.data ?? []);
  // Meetings in every joined group (owner, 2026-12-21): a meeting in
  // progress leads the list, then the soonest to start.
  const meetingQueries = useQueries({
    queries: communityIds.filter((cid) => cid !== 'global').map((cid) => ({
      queryKey: ['events', cid],
      queryFn: async () => {
        const res = await fetch(`/api/communities/${cid}/events`);
        if (!res.ok) return [] as FeedMeeting[];
        return (((await res.json()).data ?? []) as Array<{ id: string; title: string; start: string; end?: string | null; link?: string }>)
          .map((e) => ({ ...e, communityId: cid }));
      },
    })),
  });
  const meetings = meetingQueries.flatMap((q) => (q.data ?? []) as FeedMeeting[]);
  // New proposals by other members of your groups, as news (the phone does
  // the same); the proposal Spotlight on Home is folded into this list.
  const { data: session } = useSession();
  const myId = (session?.user as { id?: string } | undefined)?.id;
  const proposalQueries = useQueries({
    queries: communityIds.filter((cid) => cid !== 'global').map((cid) => ({
      queryKey: ['feed-proposals', cid],
      queryFn: async () => {
        const res = await fetch(`/api/communities/${cid}`);
        if (!res.ok) return [] as Array<{ id: string; title: string; authorId?: string; seconds?: string[]; updatedAt?: string; createdAt?: string; communityId: string }>;
        return (((await res.json()).proposals ?? []) as Array<{ id: string; title: string; authorId?: string; seconds?: string[]; updatedAt?: string; createdAt?: string }>)
          .map((p) => ({ ...p, communityId: cid }));
      },
    })),
  });
  // Yours (written or seconded) go to "My stuff"; others' to Activity.
  const proposalUpdates: FeedUpdate[] = proposalQueries.flatMap((q) => q.data ?? [])
    .map((p) => {
      const mine = !!myId && (p.authorId === myId || (p.seconds ?? []).includes(myId));
      return { key: `proposal:${p.id}`, message: mine ? p.title : `New proposal: ${p.title}`, href: `/proposals/${p.id}`, communityId: p.communityId, at: p.updatedAt ?? p.createdAt ?? null, mine };
    });

  const queryClient = useQueryClient();
  const proposeSuggestion = useMutation({
    mutationFn: async (s: FeedSuggestion) => {
      const res = await fetch(`/api/communities/${s.communityId}/rules`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          change: s.ruleChange,
          title: `Suggested: ${s.title}`,
          description: `A growth suggestion as the community grew. ${s.summary} ${s.reason}`,
          fromSuggestion: s.id,
        }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Failed');
      return res.json();
    },
    onSuccess: (proposal, s) => {
      toast({ title: 'Rule change proposed', description: 'It needs discussion and seconds before members can vote on it.' });
      // The next fetch carries `takenBy`, so the tile becomes a
      // "Second this proposal" link instead of offering a copy.
      void queryClient.invalidateQueries({ queryKey: ['growth-suggestions', s.communityId] });
    },
    onError: (err: Error) => toast({ title: 'Error', description: err.message, variant: 'destructive' }),
  });

  const muted = useMutedCommunities();
  const [dismissed, setDismissed] = useState<Set<string>>(() => readSkipped());
  useEffect(() => {
    const sync = () => setDismissed(readSkipped());
    window.addEventListener(MUTES_EVENT, sync);
    return () => window.removeEventListener(MUTES_EVENT, sync);
  }, []);

  const attributedVoted = new Set((Array.isArray(votedPolls) ? votedPolls : []).map((p) => p.id));
  const open = (Array.isArray(communityPolls) ? communityPolls : [])
    .filter((p) =>
      p.status === 'PUBLISHED' &&
      !!p.communityId &&
      !muted.has(p.communityId) &&
      (p.communityId === 'global' || mineIds.has(p.communityId)))
    .sort((a, b) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime());

  // Anonymous ballots don't appear in ?mine=voted — ask each candidate
  // (the first cap+6 after mute/dismissal filters) for its own-vote
  // state, the same endpoint the poll page reads.
  const candidates = open.filter((p) => !dismissed.has(`poll:${p.id}`)).slice(0, 10);
  const ownVotes = useQueries({
    queries: candidates.map((p) => ({
      queryKey: ['poll-feed-vote', p.id],
      queryFn: async () => {
        const res = await fetch(`/api/polls/${p.id}/vote`);
        if (!res.ok) return null;
        return res.json();
      },
    })),
  });
  const answeredIds = new Set(attributedVoted);
  candidates.forEach((p, i) => {
    const v = ownVotes[i]?.data;
    if (!v) return;
    if (v.anonymous === true) {
      // Same rule as mobile: any in-flight or recorded ballot answers
      // it; a withdrawn ballot does not.
      if (v.state !== 'none' && v.withdrawn !== true) answeredIds.add(p.id);
    } else if (Array.isArray(v) && v.length > 0) answeredIds.add(p.id);
  });

  const items = pollsFeedItems({
    communityPolls: open.map((p) => ({
      ...p,
      answered: answeredIds.has(p.id),
      reminderHoursBefore: (p as { ruleSnapshot?: { reminderHoursBefore?: number } })
        .ruleSnapshot?.reminderHoursBefore,
    })),
    cataloguePolls: gpolls?.polls ?? [],
    dismissed,
    muted,
    suggestions,
    reviews,
    meetings,
    updates: [...updates, ...proposalUpdates],
    affiliatedIds: mineIds,
    me: myId ?? null,
    cap: 200,
  }).filter((i) => show === 'all' || (show === 'mine') === !!i.mine);

  // Append-only within a visit: reloads may add at the end but never
  // remove, reorder or collapse what is on screen (answered tiles
  // stay until the next mount); dismissals apply immediately.
  const [expanded, setExpanded] = useState<string | null>(null);
  const [visible, setVisible] = useState<PollFeedItem[]>([]);
  // Populate only once every source has settled: an answered poll whose
  // own-vote state hasn't loaded yet would otherwise be appended — and
  // append-only would keep it on screen for the whole visit.
  const ready = gpollsFetched && pollsFetched && votedFetched && suggestionsFetched && reviewQueries.every((q) => q.isFetched) && ownVotes.every((q) => q.isFetched) &&
    meetingQueries.every((q) => q.isFetched) && proposalQueries.every((q) => q.isFetched);
  useEffect(() => {
    if (!ready) return;
    setVisible(prev => {
      const merged = mergeFeed(prev, items, { dismissed, cap });
      return merged.length === prev.length &&
        merged.every((m, i) => m.key === prev[i].key) ? prev : merged;
    });
  }, [items, dismissed, ready]);

  const header = (count: number) => (collapsible ? (
    <div className="flex items-end justify-between gap-3">
      <h2 className="font-display text-lg font-bold tracking-tight text-foreground">
        <button type="button" onClick={toggleSection} aria-expanded={sectionOpen} aria-controls={`feed-${show}-list`}
          className="flex items-center gap-2 rounded-lg focus-ring" id={`feed-${show}-title`}>
          <ChevronDown aria-hidden="true" className={`h-5 w-5 text-muted-foreground transition-transform duration-2 motion-reduce:transition-none ${sectionOpen ? '' : '-rotate-90'}`} />
          {title}
          {count > 0 && <span className="text-sm font-medium text-muted-foreground">({count})</span>}
        </button>
      </h2>
      {href && <Link href={href} className="text-sm font-semibold text-link focus-ring rounded">View all</Link>}
    </div>
  ) : <SectionHeader title={<span id={`feed-${show}-title`}>{title}</span>} href={href} />);

  if (!visible.length) {
    if (show === 'others' && title !== 'Activity') return null;
    if (!ready) return null;
    return (
      <section aria-labelledby={`feed-${show}-title`} className="space-y-3">
        {header(0)}
        {(!collapsible || sectionOpen) && <p id={`feed-${show}-list`} className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">{emptyText}</p>}
      </section>
    );
  }
  return (
    <section aria-labelledby={`feed-${show}-title`} className="space-y-3">
      {header(visible.length)}
      {(!collapsible || sectionOpen) && <ul id={`feed-${show}-list`} className="space-y-2.5">
        {visible.map((p) => {
          const isOpen = expanded === p.key;
          if (p.kind === 'meeting' || p.kind === 'update' || p.kind === 'review') {
            const start = p.startsAt ? Date.parse(p.startsAt) : NaN;
            const live = p.kind === 'meeting' && Number.isFinite(start) && start <= Date.now();
            const where = communityNames.get(p.communityId) ?? (p.communityId === 'global' ? 'Global' : undefined);
            const meta = p.kind === 'meeting'
              ? [live ? 'Happening now' : `Meeting · ${new Date(start).toLocaleString()}`, where].filter(Boolean).join(' · ')
              : p.kind === 'review' ? `The review date arrived${where ? ` in ${where}` : ''}`
              : [where, p.at ? new Date(p.at).toLocaleDateString() : ''].filter(Boolean).join(' · ');
            return (
              <li key={p.key}>
                <div className="flex items-stretch gap-1.5">
                  <Link href={p.href} className="group flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-2xl border bg-card px-3.5 py-3 text-left shadow-[var(--highlight),var(--shadow-xs)] transition-[border-color,box-shadow] duration-2 ease-out hover:border-primary/30 focus-ring">
                    <IconChip icon={p.kind === 'meeting' ? CalendarDays : p.kind === 'review' ? FileText : Activity} tone={p.kind === 'meeting' ? 'amber' : 'blue'} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-foreground">{p.title}</span>
                      <span className={`mt-0.5 block truncate text-sm ${live ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>{meta}</span>
                    </span>
                  </Link>
                  <button type="button" aria-label={`Hide "${p.title}" for today`} title="Hide for today"
                    onClick={() => { skipFeedItem(p.key); setDismissed(readSkipped()); }}
                    className="flex h-11 w-11 shrink-0 items-center justify-center self-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-ring">
                    <X className="h-5 w-5" aria-hidden="true" />
                  </button>
                </div>
              </li>
            );
          }
          return (
            <li key={p.key}>
              <div className="flex items-stretch gap-1.5">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={`poll-feed-panel-${p.id}`}
                  onClick={() => setExpanded((current) => (current === p.key ? null : p.key))}
                  className="group flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-2xl border bg-card px-3.5 py-3 text-left shadow-[var(--highlight),var(--shadow-xs)] transition-[border-color,box-shadow,background-color] duration-2 ease-out hover:border-primary/30 hover:shadow-[var(--highlight),var(--shadow-sm)] focus-ring"
                >
                  <IconChip icon={p.suggestion ? Users : BarChart3} tone="violet" />
                  <span className="min-w-0 flex-1">
                    <span id={`poll-feed-title-${p.id}`} className="block truncate font-semibold text-foreground">{p.title}</span>
                    <span className="mt-0.5 block truncate text-sm text-muted-foreground">
                      {communityNames.get(p.communityId) ?? (p.communityId === 'global' ? 'Global' : undefined)}
                    </span>
                    {p.respondBy && (
                      <span className="mt-0.5 block truncate text-sm font-semibold text-foreground">
                        Respond by {new Date(p.respondBy).toLocaleString()}
                      </span>
                    )}
                  </span>
                  {/* Owner, 2026-12-21: one arrow (open / close the answer panel), one X (hide). */}
                  <ChevronDown
                    className={`h-5 w-5 shrink-0 text-muted-foreground transition-transform duration-2 motion-reduce:transition-none ${isOpen ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </button>
                <button
                  type="button"
                  aria-label={`Skip "${p.title}" for today`}
                  title="Hide for today"
                  onClick={() => {
                    skipFeedItem(p.key);
                    setDismissed(readSkipped());
                    if (isOpen) setExpanded(null);
                  }}
                  className="flex h-11 w-11 shrink-0 items-center justify-center self-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-ring"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
              {isOpen && (
                <div
                  id={`poll-feed-panel-${p.id}`}
                  role="region"
                  aria-labelledby={`poll-feed-title-${p.id}`}
                  className="mt-2 rounded-2xl border bg-card p-4 shadow-[var(--highlight),var(--shadow-xs)]"
                >
                  {p.suggestion ? (
                    <div className="space-y-3 text-sm">
                      <p className="text-foreground">{p.suggestion.summary}</p>
                      <p className="text-muted-foreground">{p.suggestion.reason}</p>
                      {p.suggestion.takenBy ? (
                        <Link
                          href={`/proposals/${p.suggestion.takenBy}`}
                          className="inline-flex min-h-11 items-center text-sm font-semibold text-link underline focus-ring"
                        >
                          Second this proposal
                        </Link>
                      ) : (
                        <>
                          <Button
                            variant="outline" size="sm"
                            disabled={proposeSuggestion.isPending}
                            onClick={() => proposeSuggestion.mutate(p.suggestion!)}
                          >
                            Propose this
                          </Button>
                          <Link
                            href={p.href}
                            className="inline-flex min-h-11 items-center text-sm font-semibold text-link underline focus-ring"
                          >
                            Open ways to decide
                          </Link>
                        </>
                      )}
                    </div>
                  ) : (
                    <>
                      {p.key.startsWith('gpoll:') ? <GpollBody id={p.id} bare /> : <PollVoteBody id={p.id} bare />}
                      <Link
                        href={p.href}
                        className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-link underline focus-ring"
                      >
                        Open full page
                      </Link>
                    </>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>}
    </section>
  );
}
