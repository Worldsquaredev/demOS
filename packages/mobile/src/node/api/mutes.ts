/**
 * Per-community mute (ADR 020) — a LOCAL device setting only: never a
 * record, never synced. Stored as a JSON string array under the
 * AsyncStorage key `demos.community-mutes` (the web keeps the same
 * setting in localStorage under the same key). Muted communities —
 * the global community included — are filtered out of activityFeed.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { _setUseMobileDataCache } from '../deadlines';
import { acceptUpdate } from '../../vendor/core/release/manifest';

export const COMMUNITY_MUTES_KEY = 'demos.community-mutes';
export const POLL_DISMISSALS_KEY = 'demos.poll-dismissals';
const NOTIFICATION_TYPES_KEY = 'demos.notification-types';
export type NotificationPreferences = { proposalUpdates: boolean; votesClosing: boolean; moderation: boolean };
export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  proposalUpdates: true, votesClosing: true, moderation: true,
};
export async function getNotificationPreferences(): Promise<NotificationPreferences> {
  try {
    const saved = JSON.parse(await AsyncStorage.getItem(NOTIFICATION_TYPES_KEY) || '{}');
    return Object.fromEntries(Object.entries(DEFAULT_NOTIFICATION_PREFERENCES).map(
      ([key, fallback]) => [key, typeof saved?.[key] === 'boolean' ? saved[key] : fallback],
    )) as NotificationPreferences;
  } catch { return { ...DEFAULT_NOTIFICATION_PREFERENCES }; }
}
export async function setNotificationPreferences(value: NotificationPreferences): Promise<void> {
  try { await AsyncStorage.setItem(NOTIFICATION_TYPES_KEY, JSON.stringify(value)); } catch { /* optional preference */ }
}
export function notificationEnabled(kind: string, prefs: NotificationPreferences): boolean {
  if (kind === 'seconded' || kind === 'comment' || kind === 'vote-opened') return prefs.proposalUpdates;
  if (kind === 'vote-closing') return prefs.votesClosing;
  if (kind === 'flagged') return prefs.moderation;
  return true;
}

export async function getMutedCommunities(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(COMMUNITY_MUTES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export async function setMutedCommunities(ids: string[]): Promise<void> {
  try {
    await AsyncStorage.setItem(COMMUNITY_MUTES_KEY, JSON.stringify([...new Set(ids)]));
  } catch { /* optional setting — storage failures must not break the app */ }
}

export async function isCommunityMuted(id: string): Promise<boolean> {
  return (await getMutedCommunities()).includes(id);
}

export async function setCommunityMuted(id: string, muted: boolean): Promise<void> {
  const current = new Set(await getMutedCommunities());
  if (muted) current.add(id);
  else current.delete(id);
  await setMutedCommunities([...current]);
}

/**
 * Per-item feed skips — a LOCAL device setting only, same contract as
 * community mutes (never a record, never synced). Stored as a JSON map
 * under `demos.feed-skips`: `{ [key]: { count, until } }` — the web
 * keeps the same setting in localStorage under the same key. A skip
 * hides the item until the next local midnight; the third skip hides
 * it from Home and Activity for good. Skipped items still appear in
 * their community lists. Keys: votes `kind:id`, proposals
 * `proposal:id`, activity events `act:…`; an event about a vote shares
 * the vote's key so a skip counts for both.
 * Replaces `demos.poll-dismissals`, migrated on first read to
 * `{ count: 1, until: next local midnight }` and then deleted.
 */
export const FEED_SKIPS_KEY = 'demos.feed-skips';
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

export async function getFeedSkips(): Promise<Record<string, FeedSkip>> {
  try {
    const raw = await AsyncStorage.getItem(FEED_SKIPS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      // The new map is the source of truth — clear any legacy remnant.
      await AsyncStorage.removeItem(POLL_DISMISSALS_KEY).catch(() => {});
      return parsed as Record<string, FeedSkip>;
    }
  } catch { /* fall through to the legacy migration */ }
  const migrated: Record<string, FeedSkip> = {};
  try {
    const legacyRaw = await AsyncStorage.getItem(POLL_DISMISSALS_KEY);
    const legacy = legacyRaw ? JSON.parse(legacyRaw) : [];
    const until = nextLocalMidnight();
    for (const k of Array.isArray(legacy) ? legacy : []) {
      if (typeof k === 'string') migrated[k] = { count: 1, until };
    }
  } catch { /* ignore malformed legacy data */ }
  try {
    await AsyncStorage.removeItem(POLL_DISMISSALS_KEY);
    if (Object.keys(migrated).length > 0) {
      await AsyncStorage.setItem(FEED_SKIPS_KEY, JSON.stringify(migrated));
    }
  } catch { /* optional setting — storage failures must not break the app */ }
  return migrated;
}

/** Keys currently hidden from Home and Activity lists. */
export async function getHiddenFeedKeys(now = Date.now()): Promise<Set<string>> {
  const skips = await getFeedSkips();
  return new Set(Object.keys(skips).filter((k) => feedSkipHides(skips[k], now)));
}

export async function skipFeedItem(key: string): Promise<void> {
  const skips = await getFeedSkips();
  skips[key] = { count: (skips[key]?.count ?? 0) + 1, until: nextLocalMidnight() };
  try {
    await AsyncStorage.setItem(FEED_SKIPS_KEY, JSON.stringify(skips));
  } catch { /* optional setting — storage failures must not break the app */ }
}

/**
 * "Use mobile data" — a LOCAL device setting only, default on. When
 * off and the device is on cellular, fetchWithDeadline rejects with
 * MobileDataOffError so nothing touches the metered network.
 */
export const USE_MOBILE_DATA_KEY = 'demos.network.useMobileData';

export async function getUseMobileData(): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(USE_MOBILE_DATA_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

let useMobileDataListener: (() => void) | null = null;
export function setUseMobileDataListener(fn: (() => void) | null): void {
  useMobileDataListener = fn;
}

export async function setUseMobileData(value: boolean): Promise<void> {
  _setUseMobileDataCache(value);
  try {
    await AsyncStorage.setItem(USE_MOBILE_DATA_KEY, String(value));
  } catch { /* optional setting — storage failures must not break the app */ }
  useMobileDataListener?.();
}

/**
 * Online update checks (M7d) — LOCAL device settings only. `demos.updates.auto`
 * gates the automatic check (default on); `demos.updates.dismissed` is the
 * version whose "Later" was tapped; `demos.updates.lastCheck` is the last
 * result the Home banner and Settings read.
 */
export const AUTO_UPDATE_KEY = 'demos.updates.auto';
export const UPDATE_DISMISSED_KEY = 'demos.updates.dismissed';
export const LAST_ONLINE_CHECK_KEY = 'demos.updates.lastCheck';

export interface LastOnlineCheck {
  available: { version: string; releaseId: string; size: number; url: string; sha256: string } | null;
  checkedAt: string;
}

export async function getAutoUpdateCheck(): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(AUTO_UPDATE_KEY);
    return raw === null ? true : raw === 'true';
  } catch { return true; }
}

export async function setAutoUpdateCheck(value: boolean): Promise<void> {
  try {
    await AsyncStorage.setItem(AUTO_UPDATE_KEY, String(value));
  } catch { /* optional setting */ }
}

/** Owner, 2026-12-19: automatic update downloads (the whole app, ~100 MB+)
 *  wait for Wi-Fi unless the person allows mobile data here (default off).
 *  The daily check itself is a small file and still runs. */
export const UPDATE_MOBILE_DATA_KEY = 'demos.updates.mobileData';

export async function getUpdateOnMobileData(): Promise<boolean> {
  try { return (await AsyncStorage.getItem(UPDATE_MOBILE_DATA_KEY)) === 'true'; } catch { return false; }
}

export async function setUpdateOnMobileData(value: boolean): Promise<void> {
  try { await AsyncStorage.setItem(UPDATE_MOBILE_DATA_KEY, String(value)); } catch { /* optional setting */ }
}

export async function getDismissedUpdate(): Promise<string | null> {
  try { return await AsyncStorage.getItem(UPDATE_DISMISSED_KEY); } catch { return null; }
}

export async function dismissUpdate(version: string): Promise<void> {
  try {
    await AsyncStorage.setItem(UPDATE_DISMISSED_KEY, version);
  } catch { /* optional setting */ }
}

export async function getLastOnlineCheck(current: string | null): Promise<LastOnlineCheck | null> {
  try {
    const raw = await AsyncStorage.getItem(LAST_ONLINE_CHECK_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.checkedAt !== 'string') return null;
    if (parsed.available && !acceptUpdate(parsed.available.version, current ?? '').ok) {
      return { ...parsed, available: null };
    }
    return parsed;
  } catch { return null; }
}

export async function setLastOnlineCheck(value: LastOnlineCheck): Promise<void> {
  try {
    await AsyncStorage.setItem(LAST_ONLINE_CHECK_KEY, JSON.stringify(value));
  } catch { /* optional setting */ }
}

/**
 * Automatic-update bookkeeping for the daily 09:00 scheduler (M7d+):
 * lastAutoCheckAt claims today's slot; nextAttemptAt is the transport
 * retry; ready is the verified staged APK; downloadFailedAt is the 1 h
 * retry; notifiedVersion marks the notification already shown.
 */
export const UPDATE_AUTO_STATE_KEY = 'demos.updates.autoState';

export interface UpdateAutoState {
  lastAutoCheckAt?: string;
  nextAttemptAt?: string;
  ready?: { version: string; releaseId: string; size: number; sha256: string; url: string; file: string };
  downloadFailedAt?: string;
  notifiedVersion?: string;
  /** An offer whose download waits for Wi-Fi (owner, 2026-12-19). */
  waitingForWifi?: string;
}

export async function getUpdateAutoState(): Promise<UpdateAutoState> {
  try {
    const raw = await AsyncStorage.getItem(UPDATE_AUTO_STATE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch { return {}; }
}

export async function setUpdateAutoState(value: UpdateAutoState): Promise<void> {
  try {
    await AsyncStorage.setItem(UPDATE_AUTO_STATE_KEY, JSON.stringify(value));
  } catch { /* optional setting */ }
}
