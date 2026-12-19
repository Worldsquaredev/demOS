import { CHARTER_VERSION } from '../charter';

/** Install-local only: never exported in an account backup or synced. */
export function hasCharterAck(version = CHARTER_VERSION): boolean {
  try {
    const ack = JSON.parse(read('demos.charterAck') || 'null');
    return ack?.version === version && typeof ack.at === 'string';
  } catch { return false; }
}
export function acknowledgeCharter() {
  // Unlike optional UI preferences, a failed gate write must be visible.
  window.localStorage.setItem('demos.charterAck', JSON.stringify({ version: CHARTER_VERSION, at: new Date().toISOString() }));
}
export const hasBackupSkipAck = () => read('demos.backupSkipAck') === 'true';
export const acknowledgeBackupRisk = () => window.localStorage.setItem('demos.backupSkipAck', 'true');
export const needsBackupPrompt = (saved: unknown, skipped: boolean) => !saved && !skipped;
export const SETUP_LANDING = '/dashboard';

// Small, device-local UI preferences. Nothing here leaves the browser.
const KEYS = {
  currentCommunity: 'demos.currentCommunity',
  activitySeen: 'demos.activity.lastSeen',
  communityMutes: 'demos.community-mutes',
  pollDismissals: 'demos.poll-dismissals', // legacy — migrated to feedSkips
  feedSkips: 'demos.feed-skips',
  notificationTypes: 'demos.notification-types',
} as const;

function read(key: string): string | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Storage unavailable (private mode, quota): preferences are optional.
  }
}

/** The community Home shows, chosen with the community switcher. */
export const getCurrentCommunity = () => read(KEYS.currentCommunity);
export const setCurrentCommunity = (id: string | null) => write(KEYS.currentCommunity, id);

/** When the member last opened Activity; drives the calm "new" dot. */
export const getActivitySeenAt = (): number => Number(read(KEYS.activitySeen) ?? 0) || 0;
export const markActivitySeen = (at: number = Date.now()) => write(KEYS.activitySeen, String(at));

export function hasUnseenActivity(items: Array<{ createdAt?: string | number }>, seenAt: number) {
  return items.some((i) => i.createdAt != null && new Date(i.createdAt).getTime() > seenAt);
}

/**
 * Per-community mute (ADR 020) — a LOCAL device setting only, never a
 * record and never synced. Muted communities (including 'global') are
 * filtered out of the activity feed.
 */
export const MUTES_EVENT = 'demos:mutes-changed';

export function getMutedCommunities(): string[] {
  try {
    const raw = read(KEYS.communityMutes);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function setMutedCommunities(ids: string[]) {
  write(KEYS.communityMutes, JSON.stringify([...new Set(ids)]));
  try {
    window.dispatchEvent(new Event(MUTES_EVENT));
  } catch { /* SSR */ }
}

export function setCommunityMuted(id: string, muted: boolean) {
  const current = new Set(getMutedCommunities());
  if (muted) current.add(id);
  else current.delete(id);
  setMutedCommunities([...current]);
}

/**
 * Per-item feed skips — a LOCAL device setting only, same contract as
 * community mutes (never a record, never synced). `demos.feed-skips`
 * maps each feed key (`kind:id` for votes, `act:…` for activity events)
 * to `{ count, until }`. A skip hides the item until the next local
 * midnight; the third skip hides it for good. Skipped items still
 * appear in their community lists. Replaces `demos.poll-dismissals`,
 * migrated on first read to `{ count: 1, until: next local midnight }`
 * and then deleted — the same contract the mobile app uses.
 */
export interface FeedSkip { count: number; until: number }

/** The next local midnight after `now` — the skip expiry boundary. */
export function nextLocalMidnight(now = Date.now()): number {
  const d = new Date(now);
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}

/** Hidden while `now < until`, or permanently once `count` reaches 3. */
export function feedSkipHides(skip: FeedSkip | undefined, now = Date.now()): boolean {
  return skip !== undefined && (skip.count >= 3 || now < skip.until);
}

export function getFeedSkips(): Record<string, FeedSkip> {
  try {
    const raw = read(KEYS.feedSkips);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      // The new map is the source of truth — clear any legacy remnant.
      write(KEYS.pollDismissals, null);
      return parsed as Record<string, FeedSkip>;
    }
  } catch { /* fall through to the legacy migration */ }
  const migrated: Record<string, FeedSkip> = {};
  try {
    const legacyRaw = read(KEYS.pollDismissals);
    const legacy = legacyRaw ? JSON.parse(legacyRaw) : [];
    const until = nextLocalMidnight();
    for (const k of Array.isArray(legacy) ? legacy : []) {
      if (typeof k === 'string') migrated[k] = { count: 1, until };
    }
  } catch { /* ignore malformed legacy data */ }
  write(KEYS.pollDismissals, null);
  if (Object.keys(migrated).length > 0) {
    write(KEYS.feedSkips, JSON.stringify(migrated));
  }
  return migrated;
}

/** Keys currently hidden from the Home feed and Activity lists. */
export function getHiddenFeedKeys(now = Date.now()): Set<string> {
  const skips = getFeedSkips();
  return new Set(Object.keys(skips).filter((k) => feedSkipHides(skips[k], now)));
}

export function skipFeedItem(key: string) {
  const skips = getFeedSkips();
  skips[key] = { count: (skips[key]?.count ?? 0) + 1, until: nextLocalMidnight() };
  write(KEYS.feedSkips, JSON.stringify(skips));
  try {
    window.dispatchEvent(new Event(MUTES_EVENT));
  } catch { /* SSR */ }
}

/** ADR 020: device-local activity categories, never replicated or pushed. */
export type NotificationPreferences = { proposalUpdates: boolean; votesClosing: boolean; moderation: boolean };
export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  proposalUpdates: true, votesClosing: true, moderation: true,
};

export function getNotificationPreferences(): NotificationPreferences {
  try {
    const saved = JSON.parse(read(KEYS.notificationTypes) || '{}');
    return Object.fromEntries(Object.entries(DEFAULT_NOTIFICATION_PREFERENCES).map(
      ([key, fallback]) => [key, typeof saved?.[key] === 'boolean' ? saved[key] : fallback],
    )) as NotificationPreferences;
  } catch { return { ...DEFAULT_NOTIFICATION_PREFERENCES }; }
}

export function setNotificationPreferences(value: NotificationPreferences) {
  write(KEYS.notificationTypes, JSON.stringify(value));
  try { window.dispatchEvent(new Event(MUTES_EVENT)); } catch { /* SSR */ }
}

/** Unknown kinds remain visible rather than silently suppressing new duties. */
export function notificationEnabled(kind: string, prefs: NotificationPreferences): boolean {
  if (kind === 'seconded' || kind === 'comment' || kind === 'vote-opened') return prefs.proposalUpdates;
  if (kind === 'vote-closing') return prefs.votesClosing;
  if (kind === 'flagged') return prefs.moderation;
  return true;
}

export function onMutesChanged(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(MUTES_EVENT, listener);
  return () => window.removeEventListener(MUTES_EVENT, listener);
}
