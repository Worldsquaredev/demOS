import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

const tones = {
  neutral: 'border-border bg-surface-2 text-foreground [&_.callout-icon]:text-muted-foreground',
  info: 'border-info/25 bg-info/8 text-foreground [&_.callout-icon]:text-info',
  warning: 'border-warning/35 bg-warning/8 text-foreground [&_.callout-icon]:text-warning',
};

/** Calm, persistent notes: honest limits, disclaimers, explanations. */
export function Callout({
  tone = 'neutral',
  icon: Icon,
  title,
  children,
  className,
}: {
  tone?: keyof typeof tones;
  icon?: LucideIcon;
  title?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex gap-3 rounded-2xl border p-4 text-sm', tones[tone], className)}>
      {Icon && <Icon className="callout-icon mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />}
      <div className="min-w-0 space-y-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="text-muted-foreground [&_a]:font-medium [&_a]:text-link [&_a]:underline">{children}</div>}
      </div>
    </div>
  );
}
