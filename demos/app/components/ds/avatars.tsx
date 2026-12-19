import { cn } from '@/lib/utils';

const sizes = {
  sm: 'h-8 w-8 text-xs rounded-lg',
  md: 'h-11 w-11 text-sm rounded-xl',
  lg: 'h-14 w-14 text-lg rounded-2xl',
};

// Deterministic, never photographic: communities have no images, so each gets
// a stable gradient tile from its name.
const GRADIENTS = [
  'from-[hsl(262_70%_52%)] to-[hsl(226_88%_54%)]',
  'from-[hsl(170_72%_34%)] to-[hsl(199_90%_44%)]',
  'from-[hsl(16_85%_52%)] to-[hsl(38_92%_48%)]',
  'from-[hsl(226_80%_50%)] to-[hsl(262_70%_52%)]',
  'from-[hsl(199_90%_40%)] to-[hsl(170_72%_34%)]',
  'from-[hsl(330_70%_50%)] to-[hsl(262_70%_52%)]',
];

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

export function initialsOf(name: string | null | undefined, max = 2) {
  const words = (name ?? '').replace(/\(.*?\)/g, '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  return words.slice(0, max).map((w) => w[0]!.toUpperCase()).join('');
}

export function CommunityAvatar({
  name,
  size = 'md',
  className,
}: {
  name: string;
  size?: keyof typeof sizes;
  className?: string;
}) {
  const gradient = GRADIENTS[hash(name) % GRADIENTS.length];
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center bg-gradient-to-br font-display font-bold text-white shadow-sm',
        gradient,
        sizes[size],
        className
      )}
    >
      {initialsOf(name)}
    </span>
  );
}

export function UserAvatar({
  name,
  size = 'sm',
  className,
}: {
  name: string | null | undefined;
  size?: keyof typeof sizes;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full bg-accent font-semibold text-accent-foreground ring-1 ring-border',
        sizes[size],
        'rounded-full',
        className
      )}
    >
      {initialsOf(name)}
    </span>
  );
}
