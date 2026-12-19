/**
 * Online update check against GitHub Releases (M7d).
 *
 * checkOnlineUpdate fetches the signed manifest through the app's network
 * layer — the "Use mobile data" gate applies, so a metered connection with
 * the preference off skips without a request — and evaluates it with the
 * release-key-only rules vendored from demos/lib/core/release/online.ts.
 *
 * maybeAutoUpdate is the daily scheduler: one check per local 09:00 slot
 * (a missed slot runs at the next opportunity), a verified background
 * download into the cache dir, one system notification per version, and
 * retries of 30 minutes for transport failures / 1 hour for failed
 * downloads (schedule.ts). State persists in AsyncStorage under
 * demos.updates.autoState so restarts and the service tick pick up where
 * the last run stopped.
 *
 * applyOnlineUpdate prefers a staged file matching the offer (re-hashed
 * before trusting it); otherwise it downloads + verifies, then hands the
 * APK to the system installer via the native installApk — its dialog is
 * the second user confirmation (ADR 028).
 */
import * as FileSystem from 'expo-file-system';
import { requireOptionalNativeModule } from 'expo-modules-core';
import {
  autoCheckDue, CHECK_RETRY_MS, DOWNLOAD_RETRY_MS, evaluateOnlineManifest, isSemver, nextAttemptDue, retryElapsed,
  RELEASE_PUBLIC_KEYS, semverNewer, UPDATE_MANIFEST_URL, verifyPackage,
  type OnlineUpdate,
} from '../vendor/core/release';
import { fetchWithDeadline, isOnCellular, mobileDataBlocked, MobileDataOffError } from './deadlines';
import { currentAppVersion, hashFile } from './kit';
import {
  getAutoUpdateCheck, getDismissedUpdate, getLastOnlineCheck, getUpdateAutoState,
  setLastOnlineCheck, setUpdateAutoState,
  type LastOnlineCheck, type UpdateAutoState,
  getUpdateOnMobileData,
} from './api/mutes';

const ONLINE_TIMEOUT_MS = 10_000;
const THIS_PLATFORM = 'android-apk';

const native = requireOptionalNativeModule<{
  installApk(path: string): Promise<void>;
  showUpdateNotification?(version: string): Promise<boolean>;
  cancelUpdateNotification?(): Promise<void>;
}>('DemosBackgroundSync');

export type OnlineCheck =
  | { ok: true; update: OnlineUpdate }
  | { ok: false; skipped: 'mobile-data-off' }
  | { ok: false; skipped?: undefined; reason: string };

/**
 * Fetch + evaluate the online manifest. A blocked-by-mobile-data check is
 * `{skipped:'mobile-data-off'}` — the network is never touched.
 */
export async function checkOnlineUpdate(
  current: string | null = currentAppVersion(),
  /** Test seam — production always uses RELEASE_PUBLIC_KEYS. */
  trustedKeys: Iterable<string> = RELEASE_PUBLIC_KEYS,
): Promise<OnlineCheck> {
  if (mobileDataBlocked()) return { ok: false, skipped: 'mobile-data-off' };
  let res;
  try {
    res = await fetchWithDeadline(UPDATE_MANIFEST_URL, {}, ONLINE_TIMEOUT_MS);
  } catch (e) {
    if (e instanceof MobileDataOffError) return { ok: false, skipped: 'mobile-data-off' };
    return { ok: false, reason: 'unreachable' };
  }
  if (res.status === 404) return { ok: true, update: { available: false, reason: 'no-manifest' } };
  if (!res.ok) return { ok: false, reason: `http-${res.status}` };
  return { ok: true, update: evaluateOnlineManifest(await res.text(), THIS_PLATFORM, current ?? '', trustedKeys) };
}

export type OnlineOffer = { version: string; releaseId: string; size: number; url: string; sha256: string };
export type ApplyOnlineResult = { ok: boolean; reason?: string; version?: string };

const offerFile = (dir: string, offer: OnlineOffer): string | null => {
  let name: string;
  try { name = new URL(offer.url).pathname.split('/').pop() ?? ''; } catch { name = ''; }
  return !name || name.includes('..') ? null : `${dir}online-${name}`;
};

/** Download the offered APK into the cache dir and verify size + SHA-256.
 *  Streams to a private temp name first — a background download and an
 *  Install press write the same final path, so only a verified file is
 *  moved onto it. A mismatch deletes only the temp. Callers asking for
 *  the same package while it downloads share that one download. */
export function downloadVerifiedApk(offer: OnlineOffer): Promise<DownloadResult> {
  let running = downloads.get(offer.sha256);
  if (!running) {
    running = runDownload(offer).finally(() => { downloads.delete(offer.sha256); });
    downloads.set(offer.sha256, running);
  }
  return running;
}

type DownloadResult = { ok: true; file: string } | { ok: false; reason: string };
const downloads = new Map<string, Promise<DownloadResult>>();

async function runDownload(offer: OnlineOffer): Promise<DownloadResult> {
  const dir = FileSystem.cacheDirectory;
  if (!dir) return { ok: false, reason: 'no-storage' };
  const file = offerFile(dir, offer);
  if (!file) return { ok: false, reason: 'bad-file-name' };
  const tmp = `${file}.part-${Math.random().toString(16).slice(2, 14)}`;
  const drop = () => FileSystem.deleteAsync(tmp, { idempotent: true }).catch(() => {});
  try {
    const res = await FileSystem.downloadAsync(offer.url, tmp);
    if (res.status !== 200) { await drop(); return { ok: false, reason: `http-${res.status}` }; }
    const digest = await hashFile(tmp);
    const check = verifyPackage(
      { platform: THIS_PLATFORM, version: offer.version, file: offer.url.split('/').pop() ?? '', sha256: offer.sha256, size: offer.size },
      digest,
    );
    if (!check.ok) { await drop(); return { ok: false, reason: check.reason }; }
    await FileSystem.deleteAsync(file, { idempotent: true }).catch(() => {});
    await FileSystem.moveAsync({ from: tmp, to: file });
    return { ok: true, file };
  } catch (e) {
    await drop();
    return { ok: false, reason: e instanceof Error ? e.message : 'download-failed' };
  }
}

/** A staged file may be installed only after the same verification the
 *  download ran — re-hash before trusting it. */
async function verifyStaged(offer: OnlineOffer, file: string): Promise<boolean> {
  const info = await FileSystem.getInfoAsync(file, { size: true }).catch(() => null);
  if (!info?.exists) return false;
  const digest = await hashFile(file).catch(() => null);
  if (!digest) return false;
  return verifyPackage(
    { platform: THIS_PLATFORM, version: offer.version, file: file.split('/').pop() ?? '', sha256: offer.sha256, size: offer.size },
    digest,
  ).ok;
}

/** Cheap scheduler check: the staged file exists and is the right size.
 *  The 141 MB hash runs only after a download and again in
 *  applyOnlineUpdate — re-hashing on every 15 s service tick would
 *  drain the battery. */
async function stagedFileOk(offer: OnlineOffer, file: string): Promise<boolean> {
  const info = await FileSystem.getInfoAsync(file, { size: true }).catch(() => null);
  return !!info?.exists && info.size === offer.size;
}

/**
 * Hand the offered APK to the Android system installer — preferring the
 * staged file from maybeAutoUpdate when it matches the offer (re-hashed).
 * The work outlives the screen that started it, so a second press for the
 * same package joins the running one instead of starting another download
 * and a second installer.
 */
export function applyOnlineUpdate(offer: OnlineOffer): Promise<ApplyOnlineResult> {
  if (applying?.sha256 === offer.sha256) return applying.run;
  lastApplyFailure = null;
  const run = runApply(offer)
    .catch((e): ApplyOnlineResult => ({ ok: false, reason: e instanceof Error ? e.message : String(e) }))
    .then((r) => {
      if (!r.ok) lastApplyFailure = { version: offer.version, reason: r.reason ?? 'failed' };
      if (applying?.run === run) applying = null;
      updateListener?.();
      return r;
    });
  applying = { version: offer.version, sha256: offer.sha256, run };
  updateListener?.();
  return run;
}

let applying: { version: string; sha256: string; run: Promise<ApplyOnlineResult> } | null = null;
let lastApplyFailure: { version: string; reason: string } | null = null;
/** What a reopened screen needs: the version being installed, and the last failure. */
export function onlineInstallStatus(): { installing: string | null; failed: { version: string; reason: string } | null } {
  return { installing: applying?.version ?? null, failed: lastApplyFailure };
}

async function runApply(offer: OnlineOffer): Promise<ApplyOnlineResult> {
  let file: string | null = null;
  const ready = (await getUpdateAutoState()).ready;
  if (ready && ready.version === offer.version && ready.sha256 === offer.sha256
    && await verifyStaged(offer, ready.file)) {
    file = ready.file;
  } else {
    const got = await downloadVerifiedApk(offer);
    if (!got.ok) return { ok: false, reason: got.reason };
    file = got.file;
  }
  if (!native?.installApk) return { ok: false, reason: 'needs-native-build' };
  await native.installApk(file);
  return { ok: true, version: offer.version };
}

/* ------------------------- auto-update scheduling ------------------------ */

let inFlight: Promise<void> | null = null;
let updateListener: (() => void) | null = null;
/** The banner re-reads AsyncStorage when this fires. */
export function setOnlineUpdateListener(fn: (() => void) | null): void {
  updateListener = fn;
}

async function storeCheck(value: LastOnlineCheck): Promise<void> {
  await setLastOnlineCheck(value);
  updateListener?.();
}

/**
 * The automatic update pass: cleanup, the daily 09:00 check slot, the
 * background download, and the once-per-version notification. Called at
 * app open, on foregrounding, every minute while open, and on the
 * background service tick. Concurrent calls share the in-flight pass.
 */
export function maybeAutoUpdate(now = new Date(), trustedKeys?: Iterable<string>): Promise<void> {
  if (inFlight) return inFlight;
  inFlight = runAutoUpdate(now, trustedKeys).finally(() => { inFlight = null; });
  return inFlight;
}

async function runAutoUpdate(now: Date, trustedKeys?: Iterable<string>): Promise<void> {
  const state: UpdateAutoState = await getUpdateAutoState();
  const current = currentAppVersion();

  // Once the running version caught up, drop the staged APK + notice.
  if (state.ready && (!isSemver(current) || !semverNewer(state.ready.version, current))) {
    await FileSystem.deleteAsync(state.ready.file, { idempotent: true }).catch(() => {});
    await native?.cancelUpdateNotification?.().catch(() => {});
    delete state.ready;
  }

  if (!(await getAutoUpdateCheck())) { await setUpdateAutoState(state); return; }
  if (mobileDataBlocked()) { await setUpdateAutoState(state); return; } // the preference gates the network; nothing is consumed

  const offer = (await getLastOnlineCheck(current))?.available ?? null;
  const readyMatches = !!(offer && state.ready
    && state.ready.version === offer.version && state.ready.sha256 === offer.sha256
    && await stagedFileOk(offer, state.ready.file));
  const downloadRetryDue = !!offer && !!current && isSemver(current) && semverNewer(offer.version, current)
    && !readyMatches
    && retryElapsed(now, state.downloadFailedAt, DOWNLOAD_RETRY_MS);
  // A download that waited for Wi-Fi starts as soon as Wi-Fi is back.
  const wifiNowDue = !!offer && state.waitingForWifi === offer.version && !readyMatches && !isOnCellular();
  const due = (autoCheckDue(now, state.lastAutoCheckAt ?? null)
    && nextAttemptDue(now, state.nextAttemptAt))
    || downloadRetryDue || wifiNowDue;
  if (!due) { await setUpdateAutoState(state); return; }

  const r = await checkOnlineUpdate(current, trustedKeys);
  if (!r.ok) {
    if (r.skipped === 'mobile-data-off') return;
    state.nextAttemptAt = new Date(now.getTime() + CHECK_RETRY_MS).toISOString();
    await setUpdateAutoState(state);
    return;
  }
  delete state.nextAttemptAt;
  state.lastAutoCheckAt = now.toISOString();
  await storeCheck(r.update.available
    ? { available: r.update, checkedAt: now.toISOString() }
    : { available: null, checkedAt: now.toISOString() });

  const next = r.update.available ? r.update : null;
  if (next && current && isSemver(current) && semverNewer(next.version, current)) {
    const already = state.ready
      && state.ready.version === next.version && state.ready.sha256 === next.sha256
      && await stagedFileOk(next, state.ready.file);
    if (!already && isOnCellular() && !(await getUpdateOnMobileData())) {
      // The whole app is large: wait for Wi-Fi (Settings can allow mobile
      // data; Install from Settings always works and says it uses data).
      state.waitingForWifi = next.version;
    } else if (!already) {
      delete state.waitingForWifi;
      const got = await downloadVerifiedApk(next);
      if (got.ok) {
        state.ready = { ...next, file: got.file };
        delete state.downloadFailedAt;
        if (state.notifiedVersion !== next.version) {
          const shown = await native?.showUpdateNotification?.(next.version).catch(() => false);
          if (shown !== false) state.notifiedVersion = next.version;
        }
      } else {
        state.downloadFailedAt = now.toISOString();
      }
    }
  }
  await setUpdateAutoState(state);
  updateListener?.();
}

/** Settings "Check now": always runs; stores the outcome for the banner.
 *  An offer with auto on kicks the scheduler so the download starts. */
export async function runManualOnlineCheck(): Promise<{ update: OnlineUpdate | null; error?: string }> {
  const r = await checkOnlineUpdate();
  if (!r.ok) {
    if (r.skipped === 'mobile-data-off') return { update: null, error: 'mobile-data-off' };
    await storeCheck({ available: null, checkedAt: new Date().toISOString() });
    return { update: null, error: r.reason };
  }
  const offer = r.update.available ? r.update : null;
  await storeCheck({ available: offer ?? null, checkedAt: new Date().toISOString() });
  if (offer && (await getAutoUpdateCheck())) void maybeAutoUpdate();
  return { update: r.update };
}

export { getDismissedUpdate };
