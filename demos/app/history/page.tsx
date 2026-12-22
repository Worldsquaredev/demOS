'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Search } from 'lucide-react';
import { PageHeader } from '@/components/ds/page-header';
import { IconChip } from '@/components/ds/icon-chip';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useHistory } from '@/components/history/use-history';
import { HISTORY_LOOK, historyHref } from '@/components/history/history-look';
import {
  ACTION_LABEL, HISTORY_CATEGORIES, filterHistory,
  type HistoryAction, type HistoryCategory, type HistorySort,
} from '../../lib/core/history/history';

/**
 * Your history (owner, 2026-12-21): everything you took part in, to find
 * it again. Private to you, worked out on this device. The menu's counts
 * open this page with a category already chosen; everything here can be
 * changed freely. Open items can still be acted on (change a vote, add a
 * second) from their own page.
 */
const ACTIONS: HistoryAction[] = ['wrote', 'created', 'seconded', 'voted', 'answered', 'commented', 'candidate', 'reported', 'reviewed'];

export default function HistoryPage() {
  const router = useRouter();
  const params = useSearchParams();
  const initial = params?.get('category');
  const [category, setCategory] = useState<HistoryCategory | 'all'>(
    HISTORY_CATEGORIES.includes(initial as HistoryCategory) ? (initial as HistoryCategory) : 'all');
  useEffect(() => {
    if (HISTORY_CATEGORIES.includes(initial as HistoryCategory)) setCategory(initial as HistoryCategory);
  }, [initial]);
  const [text, setText] = useState('');
  const [action, setAction] = useState<HistoryAction | 'all'>('all');
  const [openOnly, setOpenOnly] = useState(false);
  const [sort, setSort] = useState<HistorySort>('recent');
  const { data, isLoading, error } = useHistory();
  const items = useMemo(() => filterHistory(data?.items ?? [], { category, text, action, openOnly, sort }),
    [data, category, text, action, openOnly, sort]);

  const choose = (c: HistoryCategory | 'all') => {
    setCategory(c);
    router.replace(c === 'all' ? '/history' : `/history?category=${c}`, { scroll: false });
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5 px-4 py-5 sm:px-6 lg:py-8">
      <PageHeader title="History" description="Everything you took part in. Only you can see this; it is worked out on this device." />

      <div role="tablist" aria-label="Category" className="flex flex-wrap gap-2">
        {(['all', ...HISTORY_CATEGORIES] as const).map((c) => {
          const look = c === 'all' ? null : HISTORY_LOOK[c];
          const n = c === 'all' ? data?.items.length : data?.counts[c];
          return (
            <button key={c} type="button" role="tab" aria-selected={category === c} onClick={() => choose(c)}
              className={`flex min-h-10 items-center gap-2 rounded-full border px-3.5 text-sm font-medium focus-ring ${category === c ? 'border-primary bg-accent' : 'hover:bg-accent/60'}`}>
              {look && <look.icon aria-hidden="true" className={`h-4 w-4 ${look.text}`} />}
              {look ? look.label : 'All'}
              {typeof n === 'number' && <span className="text-muted-foreground">{n}</span>}
            </button>
          );
        })}
      </div>

      <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
        <div className="relative">
          <Label htmlFor="history-search" className="sr-only">Search your history</Label>
          <Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input id="history-search" type="search" className="pl-9" placeholder="Search by title…" value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <span className="sr-only">What you did</span>
          <select value={action} onChange={(e) => setAction(e.target.value as HistoryAction | 'all')} className="h-10 rounded-xl border bg-background px-3 focus-ring">
            <option value="all">Anything you did</option>
            {ACTIONS.map((a) => <option key={a} value={a}>{ACTION_LABEL[a]}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <span className="sr-only">Order</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as HistorySort)} className="h-10 rounded-xl border bg-background px-3 focus-ring">
            <option value="recent">Most recent first</option>
            <option value="oldest">Oldest first</option>
            <option value="title">By title</option>
          </select>
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} />
        Only what is still open (you can still change a vote or take part)
      </label>

      {isLoading ? (
        <div className="space-y-2.5">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16 w-full rounded-2xl" />)}</div>
      ) : error ? (
        <p role="alert" className="text-sm">Could not load your history. Try again in a moment.</p>
      ) : items.length === 0 ? (
        <p className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
          {data?.items.length ? 'Nothing matches this search.' : 'Nothing yet. Proposals, polls, elections and moderation you take part in show up here.'}
        </p>
      ) : (
        <ul className="space-y-2.5" aria-label="Your history">
          {items.map((i) => {
            const look = HISTORY_LOOK[i.category];
            return (
              <li key={i.key}>
                <Link href={historyHref(i)} className="flex min-h-11 items-center gap-3 rounded-2xl border bg-card px-3.5 py-3 shadow-[var(--highlight),var(--shadow-xs)] hover:border-primary/30 focus-ring">
                  <IconChip icon={look.icon} tone={look.tone} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-foreground">{i.title}</span>
                    <span className="mt-0.5 block truncate text-sm text-muted-foreground">
                      {[i.actions.map((a) => ACTION_LABEL[a]).join(', '), i.lastAt ? new Date(i.lastAt).toLocaleDateString() : ''].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  {i.open && <span className="shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium">Open</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
