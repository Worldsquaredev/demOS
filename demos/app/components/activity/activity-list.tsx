'use client';

import Link from 'next/link';
import { BarChart3, ChevronRight, Flag, Info, MessagesSquare, Pencil, ThumbsUp, Users, FileText, Ticket } from 'lucide-react';
import { IconChip, type ChipTone } from '@/components/ds/icon-chip';
import { useHiddenFeedKeys, type ActivityItem } from '@/components/shell/use-workspace-data';
import { activityItemKey } from '@/lib/activity-items';
import { skipFeedItem } from '@/lib/ui/local-prefs';

const KIND: Record<string, { icon: typeof Info; tone: ChipTone; label: string }> = {
  seconded: { icon: ThumbsUp, tone: 'teal', label: 'Seconded' },
  'vote-opened': { icon: BarChart3, tone: 'violet', label: 'Vote opened' },
  'vote-closing': { icon: BarChart3, tone: 'violet', label: 'Vote closing' },
  comment: { icon: MessagesSquare, tone: 'blue', label: 'Comment' },
  flagged: { icon: Flag, tone: 'amber', label: 'Flagged' },
  revised: { icon: Pencil, tone: 'blue', label: 'Revised' },
  drawn: { icon: Users, tone: 'teal', label: 'Drawn for a role' },
  nominated: { icon: Ticket, tone: 'violet', label: 'Nominated' },
  'report-overdue': { icon: FileText, tone: 'amber', label: 'Report overdue' },
};

export const formatActivityDate = (iso?: string) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';

/**
 * Real activity on the member's proposals, polls, and content. Each row
 * carries the skip-for-today control (the chevron is its own button —
 * the link still opens the item); skipped rows leave the list until the
 * next day, permanently on the third skip, and always stay reachable
 * through their community.
 */
export function ActivityList({ items, limit }: { items: ActivityItem[]; limit?: number }) {
  const skipped = useHiddenFeedKeys();
  const visible = items.filter((item) => !skipped.has(activityItemKey(item)));
  const rows = limit === undefined ? visible : visible.slice(0, limit);
  return (
    <ul className="divide-y rounded-2xl border bg-card shadow-[var(--highlight),var(--shadow-xs)]">
      {rows.map((item, i) => {
        const kind = KIND[item.kind] ?? { icon: Info, tone: 'neutral' as const, label: 'Update' };
        return (
          <li key={`${activityItemKey(item)}-${i}`} className="flex items-stretch gap-1.5 pr-1.5 first:[&>a]:rounded-t-2xl last:[&>a]:rounded-b-2xl">
            <Link href={item.href} className="flex min-w-0 flex-1 items-start gap-3 px-3.5 py-3 transition-colors hover:bg-accent/40 focus-ring">
              <IconChip icon={kind.icon} tone={kind.tone} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-foreground [overflow-wrap:anywhere]">{item.message}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {kind.label}
                  {item.createdAt ? ` · ${formatActivityDate(item.createdAt)}` : ''}
                </span>
              </span>
            </Link>
            <button
              type="button"
              aria-label={`Skip "${item.message}" for today`}
              onClick={() => skipFeedItem(activityItemKey(item))}
              className="flex h-11 w-11 shrink-0 items-center justify-center self-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-ring"
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
