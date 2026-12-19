'use client';

import { Check, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';

/**
 * Ballot and results primitives. Every option is styled identically: no
 * option is favored by color, order emphasis, motion, or celebration. The
 * selected and leading states are conveyed in text as well as visually.
 */
export function BallotOption({
  label,
  description,
  mode,
  selected = false,
  rank,
  disabled,
  busy,
  onSelect,
}: {
  label: string;
  description?: string | null;
  mode: 'single' | 'multi' | 'ranked';
  selected?: boolean;
  rank?: number;
  disabled?: boolean;
  busy?: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={disabled}
      aria-pressed={mode === 'single' ? undefined : selected}
      className={cn(
        'flex w-full items-center gap-3 rounded-2xl border bg-card px-4 py-3.5 text-left shadow-[var(--highlight),var(--shadow-xs)]',
        'transition-[border-color,box-shadow,background-color,transform] duration-2 ease-out active:scale-[0.99] focus-ring',
        'hover:border-input disabled:cursor-not-allowed disabled:opacity-60',
        selected && 'border-ring bg-accent/50 ring-2 ring-ring/25'
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'flex h-6 w-6 shrink-0 items-center justify-center border-2 text-xs font-bold transition-colors duration-2',
          mode === 'multi' ? 'rounded-md' : 'rounded-full',
          selected ? 'border-ring bg-ring text-white dark:text-[hsl(231_55%_8%)]' : 'border-input'
        )}
      >
        {busy ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : mode === 'ranked' ? (
          rank ?? ''
        ) : selected ? (
          <Check className="h-3.5 w-3.5" strokeWidth={3} />
        ) : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-foreground">{label}</span>
        {description && <span className="mt-0.5 block text-sm text-muted-foreground">{description}</span>}
      </span>
      {mode === 'ranked' && rank ? <span className="sr-only">Ranked {rank}</span> : null}
      {mode !== 'ranked' && selected ? <span className="sr-only">Selected</span> : null}
      {busy && <span className="sr-only">Recording your vote</span>}
    </button>
  );
}

export function ResultBar({
  label,
  count,
  total,
  mine,
  note,
  showPercentage = true,
}: {
  label: string;
  count: number;
  total: number;
  mine?: boolean;
  /** Neutral text label such as "Most votes so far". */
  note?: string;
  showPercentage?: boolean;
}) {
  const pct = total > 0 ? Math.round((count / total) * 100) : 0;
  const voteCount = `${count} vote${count === 1 ? '' : 's'}`;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="font-medium text-foreground">{label}</span>
          {mine && <Badge variant="outline">Your vote</Badge>}
          {note && <Badge variant="neutral">{note}</Badge>}
        </span>
        <span className="shrink-0 tabular-nums text-muted-foreground">
          {showPercentage && `${pct}% · `}{voteCount}
        </span>
      </div>
      <div
        className="h-2.5 overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={`${label}: ${showPercentage ? `${pct} percent, ` : ''}${voteCount}`}
      >
        <div
          className="h-full origin-left animate-grow-x rounded-full bg-primary/75 motion-reduce:animate-none"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
