/**
 * "See what's new" on the phone (stage 5f): the last version that ran is
 * kept in AsyncStorage. noteLaunch() runs at app start, before any setup,
 * so an account already present means this version arrived as an update.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  whatsNew, closeWhatsNew, changelogUrl, type WhatsNewState,
} from '../vendor/core/release/whats-new';
import { getAccountStatus } from './account';
import { currentAppVersion } from './kit';

const KEY = 'demos.whatsNew';

async function readState(): Promise<WhatsNewState | null> {
  try {
    const s = JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null');
    return s && typeof s.version === 'string' ? s : null;
  } catch { return null; }
}

let launch: Promise<WhatsNewState | null> | null = null;

/** Record this launch's version once per app start. */
export function noteLaunch(): Promise<WhatsNewState | null> {
  launch ??= (async () => {
    const version = currentAppVersion();
    if (!version) return null;
    const hasAccount = (await getAccountStatus().catch(() => ({ hasAccount: false }))).hasAccount;
    const r = whatsNew(await readState(), version, hasAccount, Date.now());
    if (r.changed) await AsyncStorage.setItem(KEY, JSON.stringify(r.state)).catch(() => {});
    return r.state;
  })();
  return launch;
}

/** The pill to show on Home now, if any. */
export async function whatsNewToShow(): Promise<{ version: string; url: string } | null> {
  const state = await noteLaunch();
  if (!state) return null;
  const r = whatsNew(state, state.version, true, Date.now());
  return r.show ? { version: state.version, url: changelogUrl(state.version) } : null;
}

/** Opened or closed: hide it for this version. */
export async function closeWhatsNewPill(): Promise<void> {
  const state = await readState();
  if (!state) return;
  const closed = closeWhatsNew(state);
  launch = Promise.resolve(closed);
  await AsyncStorage.setItem(KEY, JSON.stringify(closed)).catch(() => {});
}

export function _resetWhatsNewForTests(): void { launch = null; }
