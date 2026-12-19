import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

export type StageState = 'complete' | 'current' | 'upcoming';
export interface Stage {
  label: string;
  state: StageState;
}

const STATE_TEXT: Record<StageState, string> = {
  complete: 'done',
  current: 'current step',
  upcoming: 'not yet',
};

/**
 * Lifecycle progress (e.g. Proposed → Seconded → Voting → Closed).
 * Meaning is carried by labels and icons, not color alone.
 */
export function StageTracker({
  stages,
  label = 'Progress',
  className,
}: {
  stages: Stage[];
  label?: string;
  className?: string;
}) {
  return (
    <ol aria-label={label} className={cn('flex items-start', className)}>
      {stages.map((stage, i) => {
        const reached = stage.state !== 'upcoming';
        return (
          <li
            key={stage.label}
            aria-current={stage.state === 'current' ? 'step' : undefined}
            className="relative flex min-w-0 flex-1 flex-col items-center text-center"
          >
            {i > 0 && (
              <span
                aria-hidden="true"
                className={cn(
                  'absolute right-1/2 top-3 h-0.5 w-full -translate-y-1/2 rounded-full',
                  reached ? 'bg-success/70' : 'bg-border'
                )}
              />
            )}
            <span
              aria-hidden="true"
              className={cn(
                'relative z-10 flex h-6 w-6 items-center justify-center rounded-full border-2 bg-card transition-colors duration-3',
                stage.state === 'complete' && 'border-success bg-success text-white dark:text-[hsl(231_55%_8%)]',
                stage.state === 'current' && 'border-primary ring-4 ring-primary/20',
                stage.state === 'upcoming' && 'border-input'
              )}
            >
              {stage.state === 'complete' && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
              {stage.state === 'current' && <span className="h-2 w-2 rounded-full bg-primary" />}
            </span>
            <span
              className={cn(
                'mt-1.5 px-1 text-xs leading-tight',
                stage.state === 'current' ? 'font-semibold text-foreground' : 'font-medium text-muted-foreground'
              )}
            >
              {stage.label}
              <span className="sr-only">, {STATE_TEXT[stage.state]}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
