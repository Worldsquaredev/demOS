'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Ported from demos/app/components/marketing/reveal.tsx
 * (react-intersection-observer → plain IntersectionObserver, same contract):
 * content is visible without JavaScript; once hydrated, items below the fold
 * ease in as they enter the viewport. No scroll hijacking, and no motion at
 * all under prefers-reduced-motion.
 */
export function Reveal({
  children,
  delay = 0,
  className,
  as: Tag = 'div',
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
  as?: 'div' | 'li' | 'article' | 'section' | 'ul' | 'figure';
}) {
  const ref = useRef<HTMLElement | null>(null);
  const [inView, setInView] = useState(false);
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    setArmed(true);
    const el = ref.current;
    if (!el || typeof IntersectionObserver !== 'function') { setInView(true); return; }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) { setInView(true); io.disconnect(); }
      },
      { rootMargin: '0px 0px -8% 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const hidden = armed && !inView;

  return (
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    <Tag
      ref={ref as any}
      style={{ transitionDelay: hidden ? '0ms' : `${delay}ms` }}
      className={`reveal${hidden ? ' reveal-hidden' : ''}${className ? ` ${className}` : ''}`}
    >
      {children}
    </Tag>
  );
}
