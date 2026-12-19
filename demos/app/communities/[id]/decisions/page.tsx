'use client';

import { use, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, ScrollText } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { SectionHeader } from '@/components/ds/section-header';
import { IconChip } from '@/components/ds/icon-chip';
import { useCommunity } from '@/components/community/use-community';

interface RegisterEntry {
  proposalId: string;
  title: string;
  outcome: {
    proposalId: string;
    state: string;
    text: string;
    effect: string;
    closedAt?: number;
  };
}

type Filter = 'all' | 'adopted' | 'not-adopted' | 'challenged';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'adopted', label: 'Adopted' },
  { key: 'not-adopted', label: 'Not adopted' },
  { key: 'challenged', label: 'Challenged' },
];

const matches = (e: RegisterEntry, f: Filter): boolean => {
  if (f === 'all') return true;
  if (f === 'adopted') return e.outcome.state === 'adopted' || e.outcome.state === 'confirmed' || e.outcome.state === 'kept-after-review';
  if (f === 'not-adopted') return e.outcome.state === 'not-adopted' || e.outcome.state === 'overturned';
  return e.outcome.state === 'challenged';
};

export default function DecisionsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: community, isLoading } = useCommunity(id);
  const [filter, setFilter] = useState<Filter>('all');
  const register = ((community as { register?: RegisterEntry[] } | undefined)?.register ?? [])
    .filter((e) => matches(e, filter));

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6">
      <Link
        href={`/communities/${id}`}
        className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground focus-ring"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Back to community
      </Link>

      <SectionHeader
        title="Decisions"
        description="The community's decision register — every outcome is derived from the records the community holds."
      />

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter decisions">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            role="tab"
            aria-selected={filter === f.key}
            onClick={() => setFilter(f.key)}
            className={`min-h-11 rounded-full border px-4 text-sm font-semibold focus-ring ${
              filter === f.key ? 'bg-surface-2 text-foreground' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="space-y-2.5">
          <Skeleton className="h-16 w-full rounded-2xl" />
          <Skeleton className="h-16 w-full rounded-2xl" />
        </div>
      ) : register.length === 0 ? (
        <p className="rounded-2xl border bg-card p-4 text-sm text-muted-foreground">
          {filter === 'all'
            ? 'No decided proposals yet. Decisions appear here once a vote closes.'
            : 'Nothing under this filter.'}
        </p>
      ) : (
        <ul className="space-y-2.5">
          {register.map((e) => (
            <li key={e.proposalId}>
              <Link
                href={`/proposals/${e.proposalId}`}
                className="flex min-h-11 items-center gap-3 rounded-2xl border bg-card px-3.5 py-3 shadow-[var(--highlight),var(--shadow-xs)] transition-[border-color,box-shadow] duration-2 ease-out hover:border-primary/30 hover:shadow-[var(--highlight),var(--shadow-sm)] focus-ring"
              >
                <IconChip icon={ScrollText} tone="violet" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-foreground">{e.title}</span>
                  <span className="mt-0.5 block truncate text-sm text-muted-foreground">{e.outcome.text}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
