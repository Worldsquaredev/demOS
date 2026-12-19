/**
 * Global catalogue poll screen (ADR 046) — presented like any other
 * poll in demOS global (vote.tsx layout). Single questions use
 * selectable rows; ranked questions reorder with Move up / Move down
 * buttons that carry accessibility labels (no drag-only control).
 * Results show only after answering: counts + percent for single,
 * points + first-choice share for ranked, plus the respondent count.
 * Always open — "Change answer" at any time, no end date anywhere.
 * The pushed screen is a thin wrapper around GpollBody.
 */
import React from 'react';
import { GpollBody } from './gpoll-body';
export { GpollBody };

/** Pushed route — the whole screen IS the shared body so the Home
 *  feed tile can expand into the identical experience. */
export function GpollScreen({ id }: { id: string }) {
  return <GpollBody id={id} />;
}
