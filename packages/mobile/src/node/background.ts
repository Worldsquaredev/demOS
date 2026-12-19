import { requireOptionalNativeModule } from 'expo-modules-core';
import { PermissionsAndroid, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

type BackgroundModule = {
  isEnabled(): Promise<boolean>;
  setEnabled(enabled: boolean): Promise<void>;
  openAppSettings?(): Promise<void>;
  openSyncNoticeSettings?(): Promise<void>;
};
const native = requireOptionalNativeModule<BackgroundModule>('DemosBackgroundSync');

/** Open this app's Android application-details page (data settings). */
export async function openAppSettings(): Promise<void> {
  if (!native?.openAppSettings) throw new Error('Android data settings need an Android build with the demOS background module.');
  await native.openAppSettings();
}

/** Open Android's switch for the background-sync notice (hide it; syncing
 *  continues). Builds without the function fall back to the app page. */
export async function openSyncNoticeSettings(): Promise<void> {
  if (native?.openSyncNoticeSettings) return native.openSyncNoticeSettings();
  return openAppSettings();
}

export const backgroundAvailable = Platform.OS === 'android' && native !== null;
export async function isBackgroundEnabled(): Promise<boolean> {
  return native ? native.isEnabled() : false;
}
/** Background sync shows no notification (its channel is created hidden,
 *  DemosNodeService), so it never needs the notification permission. */
export async function setBackgroundEnabled(enabled: boolean): Promise<void> {
  if (!backgroundAvailable || !native) throw new Error('Background sync needs an Android build with the demOS background module.');
  await native.setEnabled(enabled);
}

/** AsyncStorage flag: the permission dialog is shown once per install. */
const ASKED_KEY = 'demos.background.notifAsked';
/** Test-only reset (JEST_WORKER_ID required). */
export async function _resetAskedForTests(): Promise<void> {
  if (!process.env.JEST_WORKER_ID) return;
  await AsyncStorage.removeItem(ASKED_KEY);
}

/** Reapply the native default-on preference only while the app is visible.
 *  Background sync itself needs no permission. On Android 13+ the
 *  notification permission (for "update ready" and decision reminders) is
 *  requested through the system dialog ONCE per install; the answer never
 *  stops background sync. */
export async function restoreBackgroundSync(): Promise<void> {
  if (!backgroundAvailable || !native || !await isBackgroundEnabled()) return;
  if (Number(Platform.Version) >= 33 && !await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS)) {
    const asked = await AsyncStorage.getItem(ASKED_KEY);
    if (!asked) {
      await AsyncStorage.setItem(ASKED_KEY, '1');
      await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    }
  }
  await native.setEnabled(true);
}
