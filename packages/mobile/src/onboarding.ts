import AsyncStorage from '@react-native-async-storage/async-storage';
import { CHARTER_VERSION } from './charter';

// Per-install preferences, deliberately outside node records and backup exports.
export const CHARTER_ACK_KEY = 'demos.charterAck';
export const BACKUP_SKIP_ACK_KEY = 'demos.backupSkipAck';
export async function hasCharterAck(version = CHARTER_VERSION): Promise<boolean> {
  try {
    const ack = JSON.parse(await AsyncStorage.getItem(CHARTER_ACK_KEY) || 'null');
    return ack?.version === version && typeof ack.at === 'string';
  } catch { return false; }
}
export async function acknowledgeCharter(): Promise<void> {
  await AsyncStorage.setItem(CHARTER_ACK_KEY, JSON.stringify({ version: CHARTER_VERSION, at: new Date().toISOString() }));
}
export const hasBackupSkipAck = async () => (await AsyncStorage.getItem(BACKUP_SKIP_ACK_KEY)) === 'true';
export const acknowledgeBackupRisk = () => AsyncStorage.setItem(BACKUP_SKIP_ACK_KEY, 'true');
export const needsBackupPrompt = (saved: unknown, skipped: boolean) => !saved && !skipped;
/** Skipping a backup hides the reminder banner until the next local day. */
export const BACKUP_BANNER_SNOOZE_KEY = 'demos.backupBannerSnoozedUntil';
export const nextLocalDay = (now = new Date()) =>
  new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
export const snoozeBackupBanner = (now = new Date()) =>
  AsyncStorage.setItem(BACKUP_BANNER_SNOOZE_KEY, String(nextLocalDay(now)));
export const backupBannerSnoozedUntil = async () =>
  Number(await AsyncStorage.getItem(BACKUP_BANNER_SNOOZE_KEY)) || 0;
export const showBackupBanner = (saved: unknown, snoozedUntil: number, now = Date.now()) =>
  !saved && now >= snoozedUntil;

export type Gate = 'loading' | 'welcome' | 'charter' | 'backup' | 'unlock' | 'app';
export function accountGate(s: { hasAccount: boolean; unlocked: boolean }, acknowledged: boolean, previous: Gate): Gate {
  if (!s.hasAccount) return 'welcome';
  if (!s.unlocked) return 'unlock';
  if (!acknowledged) return 'charter';
  return previous === 'backup' ? 'backup' : 'app';
}
