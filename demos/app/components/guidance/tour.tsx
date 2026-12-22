'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import { parseSeen, serializeSeen, tourSteps, type TourId } from '../../../lib/core/help/tours';

/**
 * Product tours on the desktop (owner, 2026-12-21; steps in
 * lib/core/help/tours.ts). A tour starts the first time a person opens that
 * part of the app; it points at elements marked `data-tour="..."`. It never
 * blocks for long: Skip, Esc or finishing marks it seen on this device, and
 * Help & tips can show it again.
 */
const KEY = 'demos.tours.seen';
const read = () => { try { return parseSeen(localStorage.getItem(KEY)); } catch { return parseSeen(null); } };
export function markTourSeen(id: TourId) { try { const s = read(); s.add(id); localStorage.setItem(KEY, serializeSeen(s)); } catch { /* private mode */ } }
export function tourSeen(id: TourId): boolean { return read().has(id); }
export function resetTours() { try { localStorage.removeItem(KEY); } catch { /* private mode */ } }

type Rect = { top: number; left: number; width: number; height: number };

export function Tour({ id, delayMs = 700, enabled = true }: { id: TourId; delayMs?: number; enabled?: boolean }) {
  const steps = useMemo(() => tourSteps(id, 'desktop'), [id]);
  const [index, setIndex] = useState<number | null>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const next = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!enabled || tourSeen(id)) return;
    const t = setTimeout(() => setIndex(0), delayMs);
    return () => clearTimeout(t);
  }, [id, delayMs, enabled]);

  const step = index === null ? null : steps[index];
  const measure = useCallback(() => {
    if (!step?.target) { setRect(null); return; }
    const el = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
    const r = el?.getBoundingClientRect();
    setRect(r && r.width > 0 && r.height > 0 ? { top: r.top, left: r.left, width: r.width, height: r.height } : null);
  }, [step?.target]);

  useLayoutEffect(() => {
    if (!step) return;
    const el = step.target ? document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`) : null;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el?.scrollIntoView?.({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
    measure();
    const t = setTimeout(measure, 350);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    next.current?.focus();
    return () => { clearTimeout(t); window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); };
  }, [step, measure]);

  const close = useCallback(() => { markTourSeen(id); setIndex(null); }, [id]);
  useEffect(() => {
    if (index === null) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, close]);

  if (!step || index === null) return null;
  const last = index === steps.length - 1;
  const pad = 8;
  const cardTop = rect ? (rect.top + rect.height + pad + 220 < window.innerHeight ? rect.top + rect.height + pad + 4 : Math.max(16, rect.top - pad - 220)) : null;
  const cardLeft = rect ? Math.min(Math.max(16, rect.left), window.innerWidth - 376) : null;

  // A portal: page content sits inside an animated (transformed) wrapper,
  // which would make "fixed" relative to it instead of the window.
  return createPortal(
    <div className="fixed inset-0 z-[100]" data-testid="tour-overlay">
      {rect ? (
        <div aria-hidden="true" className="pointer-events-none fixed rounded-xl ring-4 ring-primary"
          style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2, boxShadow: '0 0 0 9999px hsl(0 0% 0% / 0.55)' }} />
      ) : (
        <div aria-hidden="true" className="fixed inset-0" style={{ background: 'hsl(0 0% 0% / 0.55)' }} />
      )}
      <div role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-body"
        className="surface fixed w-[min(360px,calc(100vw-32px))] space-y-3 p-5 shadow-xl"
        style={cardTop === null ? { top: '50%', left: '50%', transform: 'translate(-50%, -50%)' } : { top: cardTop, left: cardLeft! }}>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground" aria-live="polite">Step {index + 1} of {steps.length}</p>
        <h2 id="tour-title" className="font-display text-lg font-bold">{step.title}</h2>
        <p id="tour-body" className="text-sm text-muted-foreground">{step.body}</p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button ref={next} size="sm" onClick={() => (last ? close() : setIndex(index + 1))}>{last ? 'Done' : 'Next'}</Button>
          {index > 0 && <Button size="sm" variant="outline" onClick={() => setIndex(index - 1)}>Back</Button>}
          {!last && <Button size="sm" variant="ghost" onClick={close}>Skip tour</Button>}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Help & tips: show every tour again from the start. */
export function ReplayToursButton() {
  const [done, setDone] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="outline" onClick={() => { resetTours(); setDone(true); }}>Show the tours again</Button>
      <span role="status" className="text-sm text-muted-foreground">{done ? 'The tours will start again as you open each part of demOS.' : ''}</span>
    </div>
  );
}
