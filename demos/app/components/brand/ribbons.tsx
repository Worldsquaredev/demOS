import { cn } from '@/lib/utils';

/**
 * Flowing ribbons of color: the brand's sense of transformation and
 * connection. Pure SVG strokes (no blur filters) so it stays cheap on phones.
 * Drift animation is CSS-only and switches off under prefers-reduced-motion.
 *
 * - "vivid": the public hero and closing invitation, on the navy stage.
 * - "soft": a restrained band behind application pages.
 */
export function Ribbons({
  variant = 'vivid',
  idPrefix = 'ribbons',
  animated = true,
  className,
}: {
  variant?: 'vivid' | 'soft';
  idPrefix?: string;
  animated?: boolean;
  className?: string;
}) {
  const id = (name: string) => `${idPrefix}-${name}`;
  const vivid = variant === 'vivid';
  const drift = animated ? 'animate-ribbon-drift motion-reduce:animate-none' : '';
  const driftAlt = animated ? 'animate-ribbon-drift-alt motion-reduce:animate-none' : '';

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className={cn('pointer-events-none absolute inset-0 h-full w-full', className)}
      viewBox="0 0 1440 900"
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <linearGradient id={id('warm')} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="hsl(262 83% 62%)" />
          <stop offset="45%" stopColor="hsl(16 92% 60%)" />
          <stop offset="100%" stopColor="hsl(38 96% 58%)" />
        </linearGradient>
        <linearGradient id={id('cool')} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="hsl(199 100% 55%)" />
          <stop offset="55%" stopColor="hsl(226 92% 62%)" />
          <stop offset="100%" stopColor="hsl(262 83% 66%)" />
        </linearGradient>
        <linearGradient id={id('teal')} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="hsl(170 72% 45%)" />
          <stop offset="100%" stopColor="hsl(199 100% 55%)" />
        </linearGradient>
      </defs>

      <g
        className={drift}
        style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
        opacity={vivid ? 1 : 0.55}
      >
        <path
          d="M1500 110 C1180 150 1040 420 760 470 S260 560 -60 860"
          fill="none"
          stroke={`url(#${id('warm')})`}
          strokeWidth={vivid ? 150 : 120}
          strokeLinecap="round"
          opacity={vivid ? 0.2 : 0.16}
        />
        <path
          d="M1500 110 C1180 150 1040 420 760 470 S260 560 -60 860"
          fill="none"
          stroke={`url(#${id('warm')})`}
          strokeWidth={vivid ? 44 : 30}
          strokeLinecap="round"
          opacity={vivid ? 0.85 : 0.32}
        />
        <path
          d="M1500 96 C1180 136 1040 404 760 452 S260 540 -60 842"
          fill="none"
          stroke="white"
          strokeWidth="2"
          opacity={vivid ? 0.35 : 0.5}
        />
      </g>

      <g
        className={driftAlt}
        style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
        opacity={vivid ? 1 : 0.5}
      >
        <path
          d="M-80 250 C220 170 420 330 640 360 S1120 300 1520 520"
          fill="none"
          stroke={`url(#${id('cool')})`}
          strokeWidth={vivid ? 120 : 100}
          strokeLinecap="round"
          opacity={vivid ? 0.18 : 0.14}
        />
        <path
          d="M-80 250 C220 170 420 330 640 360 S1120 300 1520 520"
          fill="none"
          stroke={`url(#${id('cool')})`}
          strokeWidth={vivid ? 32 : 22}
          strokeLinecap="round"
          opacity={vivid ? 0.8 : 0.3}
        />
      </g>

      <g opacity={vivid ? 1 : 0.5}>
        <path
          d="M880 990 C1040 770 1240 700 1520 720"
          fill="none"
          stroke={`url(#${id('teal')})`}
          strokeWidth={vivid ? 28 : 20}
          strokeLinecap="round"
          opacity={vivid ? 0.7 : 0.3}
        />
        <path
          d="M-60 650 C300 600 520 710 820 640 S1300 520 1520 300"
          fill="none"
          stroke={`url(#${id('warm')})`}
          strokeWidth="8"
          strokeLinecap="round"
          opacity={vivid ? 0.55 : 0.28}
        />
      </g>
    </svg>
  );
}
