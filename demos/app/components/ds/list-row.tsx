import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { IconChip, type ChipTone } from './icon-chip';

/** A tappable row: leading icon tile, title, supporting line, chevron. */
export function ListRow({
  href,
  icon,
  tone = 'neutral',
  title,
  meta,
  trailing,
  className,
}: {
  href: string;
  icon?: LucideIcon;
  tone?: ChipTone;
  title: React.ReactNode;
  meta?: React.ReactNode;
  trailing?: React.ReactNode;
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={cn(
        'group flex items-center gap-3 rounded-2xl border bg-card px-3.5 py-3 shadow-[var(--highlight),var(--shadow-xs)]',
        'transition-[border-color,box-shadow,background-color] duration-2 ease-out hover:border-primary/30 hover:shadow-[var(--highlight),var(--shadow-sm)] focus-ring',
        className
      )}
    >
      {icon && <IconChip icon={icon} tone={tone} />}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold text-foreground">{title}</span>
        {meta && <span className="mt-0.5 block truncate text-sm text-muted-foreground">{meta}</span>}
      </span>
      {trailing}
      <ChevronRight
        className="h-5 w-5 shrink-0 text-muted-foreground transition-transform duration-2 group-hover:translate-x-0.5"
        aria-hidden="true"
      />
    </Link>
  );
}
