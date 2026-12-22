/**
 * The order of the Home activity feed, shared by both apps (owner,
 * 2026-12-21). Most relevant and most urgent first:
 *
 *   1. meetings happening now, in groups you belong to;
 *   2. your groups' items with a deadline (votes closing, meetings starting,
 *      decision reviews due), least time left first;
 *   3. your groups' other news (new proposals, replies, results), newest
 *      first;
 *   4. then the same three for public content outside your groups (Global's
 *      polls included: everyone is in Global automatically).
 *
 * Items whose deadline has passed, and meetings that have ended, drop out.
 * With `mineFirst` (the phone's single Activity list, owner 2026-12-21),
 * what you created or took part in comes before everything else, each part
 * in the order above. The desktop shows those under a separate "My stuff".
 * No platform APIs: the phone uses a vendored copy.
 */

export interface Rankable {
  key: string;
  /** In a group this account joined (Global does not count). */
  affiliated: boolean;
  /** Meetings: when it starts and ends (ms). */
  meetingStart?: number | null;
  meetingEnd?: number | null;
  /** Votes and other items that close (ms). */
  deadline?: number | null;
  /** Already due now (for example a decision review): the most urgent deadline. */
  due?: boolean;
  /** When it happened, for news (ms). */
  at?: number | null;
  /** Created by this account or taken part in directly. */
  mine?: boolean;
}

/** A meeting with no end time is treated as lasting this long. */
export const MEETING_DEFAULT_MS = 2 * 60 * 60 * 1000;

type Placed = { tier: number; order: number };

/** Where an item goes, or null when it no longer belongs in the feed. */
export function feedPlace(item: Rankable, now: number, opts: { mineFirst?: boolean } = {}): Placed | null {
  const group = (item.affiliated ? 0 : 3) + (opts.mineFirst && !item.mine ? 6 : 0);
  if (item.meetingStart != null && Number.isFinite(item.meetingStart)) {
    const end = item.meetingEnd != null && Number.isFinite(item.meetingEnd) ? item.meetingEnd : item.meetingStart + MEETING_DEFAULT_MS;
    if (end <= now) return null;
    if (item.meetingStart <= now) return { tier: group, order: end };
    return { tier: group + 1, order: item.meetingStart };
  }
  if (item.due) return { tier: group + 1, order: now };
  if (item.deadline != null && Number.isFinite(item.deadline)) {
    if (item.deadline <= now) return null;
    return { tier: group + 1, order: item.deadline };
  }
  const at = item.at != null && Number.isFinite(item.at) ? item.at : -Infinity;
  return { tier: group + 2, order: -at };
}

/** The feed in order. Ties keep their incoming order (stable). */
export function rankFeed<T extends Rankable>(items: readonly T[], now: number, opts: { mineFirst?: boolean } = {}): T[] {
  return items
    .map((item, i) => ({ item, i, place: feedPlace(item, now, opts) }))
    .filter((x): x is { item: T; i: number; place: Placed } => x.place !== null)
    .sort((a, b) => a.place.tier - b.place.tier || a.place.order - b.place.order || a.i - b.i)
    .map((x) => x.item);
}

/** A date string, number or Date as ms, or null. */
export function toMs(value: string | number | Date | null | undefined): number | null {
  if (value == null || value === '') return null;
  const ms = typeof value === 'number' ? value : value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}
