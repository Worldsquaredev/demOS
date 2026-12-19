import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export type ChipTone = 'teal' | 'violet' | 'blue' | 'amber' | 'coral' | 'neutral';

// Tinted icon tiles. Tones label kinds of activity (proposals, discussion,
// decisions, meetings); they never encode support for an option or outcome.
const tones: Record<ChipTone, string> = {
  teal: 'bg-[hsl(170_72%_42%/0.14)] text-[hsl(170_80%_26%)] dark:text-[hsl(165_70%_62%)]',
  violet: 'bg-[hsl(262_83%_62%/0.14)] text-[hsl(262_62%_44%)] dark:text-[hsl(258_95%_80%)]',
  blue: 'bg-[hsl(226_92%_58%/0.14)] text-[hsl(226_75%_44%)] dark:text-[hsl(214_95%_74%)]',
  amber: 'bg-[hsl(38_96%_55%/0.16)] text-[hsl(30_90%_34%)] dark:text-[hsl(38_95%_66%)]',
  coral: 'bg-[hsl(16_92%_60%/0.14)] text-[hsl(14_75%_40%)] dark:text-[hsl(16_92%_70%)]',
  neutral: 'bg-muted text-muted-foreground',
};

const sizes = {
  sm: 'h-8 w-8 rounded-lg [&_svg]:h-4 [&_svg]:w-4',
  md: 'h-10 w-10 rounded-xl [&_svg]:h-5 [&_svg]:w-5',
  lg: 'h-12 w-12 rounded-2xl [&_svg]:h-6 [&_svg]:w-6',
};

export function IconChip({
  icon: Icon,
  tone = 'neutral',
  size = 'md',
  className,
}: {
  icon: LucideIcon;
  tone?: ChipTone;
  size?: keyof typeof sizes;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex shrink-0 items-center justify-center', tones[tone], sizes[size], className)}
    >
      <Icon strokeWidth={2} />
    </span>
  );
}
