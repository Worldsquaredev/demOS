'use client';

import { BarChart3, CalendarDays } from 'lucide-react';
import { ListRow } from '@/components/ds/list-row';
import { voteKind } from '@/lib/ui/proposal-stage';
import { isVoteOpen, type CommunityEvent, type CommunityPoll } from './use-community';

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

const VOTE_META = { rules: 'Rule change vote', removal: 'Removal vote', proposal: 'Proposal vote', poll: 'Poll' };

function voteMeta(p: CommunityPoll, now: number) {
  const parts = [VOTE_META[voteKind(p.proposalId)]];
  if (p.startDate && new Date(p.startDate).getTime() > now) parts.push(`opens ${when(p.startDate)}`);
  else parts.push('voting open');
  if (p.endDate) parts.push(`closes ${when(p.endDate)}`);
  return parts.join(' · ');
}

/** Upcoming meetings and open votes for one community, soonest first. */
export function WhatsNext({
  events = [],
  polls = [],
  limit = 4,
  emptyText = 'Nothing scheduled yet. Meetings and open votes will show up here.',
}: {
  events?: CommunityEvent[];
  polls?: CommunityPoll[];
  limit?: number;
  emptyText?: string;
}) {
  const now = Date.now();
  const upcoming = events
    .filter((e) => new Date(e.start).getTime() > now - 3_600_000)
    .sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime())
    .map((e) => ({ key: `e-${e.id}`, at: new Date(e.start).getTime(), node: (
      <ListRow href={e.link || '#'} icon={CalendarDays} tone="amber" title={e.title} meta={when(e.start)} />
    ) }));
  const open = polls
    .filter((p) => isVoteOpen(p, now))
    .map((p) => ({ key: `p-${p.id}`, at: new Date(p.createdAt ?? 0).getTime(), node: (
      <ListRow href={`/polls/${p.id}`} icon={BarChart3} tone="violet" title={p.title} meta={voteMeta(p, now)} />
    ) }));

  const items = [...upcoming, ...open.sort((a, b) => b.at - a.at)].slice(0, limit);
  if (!items.length) return <p className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">{emptyText}</p>;
  return (
    <ul className="space-y-2.5">
      {items.map((i) => (
        <li key={i.key}>{i.node}</li>
      ))}
    </ul>
  );
}
