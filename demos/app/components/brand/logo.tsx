import * as React from 'react';
import Link from 'next/link';
import { cn } from '@/lib/utils';

// The approved demOS pillar symbol. Rendered as a CSS mask over the master
// PNG so it can take any color (currentColor, white on navy, brand gradient)
// without redrawing its geometry. Replace the mask source with the SVG
// master when it is supplied.
const MASK = 'url(/logo-color.png)';
const maskStyle: React.CSSProperties = {
  WebkitMaskImage: MASK,
  maskImage: MASK,
  WebkitMaskSize: 'contain',
  maskSize: 'contain',
  WebkitMaskRepeat: 'no-repeat',
  maskRepeat: 'no-repeat',
  WebkitMaskPosition: 'center',
  maskPosition: 'center',
};

type Tone = 'current' | 'brand' | 'white';

const toneClass: Record<Tone, string> = {
  current: 'bg-current',
  brand: 'bg-brand-gradient',
  white: 'bg-white',
};

export function LogoMark({
  className,
  tone = 'brand',
  label,
}: {
  className?: string;
  tone?: Tone;
  /** Accessible name; omit when the mark sits next to visible "demOS" text. */
  label?: string;
}) {
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn('inline-block h-8 w-8 shrink-0', toneClass[tone], className)}
      style={maskStyle}
    />
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('font-display text-xl font-extrabold tracking-tight', className)}>
      demOS
    </span>
  );
}

/** Mark + wordmark, linking home. */
export function Logo({
  href = '/',
  tone = 'brand',
  className,
  markClassName,
  wordmarkClassName,
}: {
  href?: string;
  tone?: Tone;
  className?: string;
  markClassName?: string;
  wordmarkClassName?: string;
}) {
  return (
    <Link
      href={href}
      className={cn('inline-flex items-center gap-2 rounded-lg focus-ring', className)}
    >
      <LogoMark tone={tone} className={markClassName} />
      <Wordmark className={wordmarkClassName} />
      <span className="inline-flex items-center rounded-full border border-warning/30 bg-warning/12 px-1.5 py-0 text-[10px] font-bold uppercase tracking-wide text-warning">
        beta
      </span>
    </Link>
  );
}
