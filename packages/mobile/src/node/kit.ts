/**
 * M7b share kit on Android (ADR 027). Two halves:
 *  - serve: the DemosBackgroundSync native module runs a tiny HTTP server
 *    (port 43182) on the LAN while the app is alive, serving the staged
 *    assets/kit files — public, like the desktop kit routes, because the
 *    receiver verifies the signed manifest + package digests itself.
 *  - receive: fetchKit pulls a peer's public kit surface, verifies the
 *    manifest against RELEASE_PUBLIC_KEYS + the development key, hashes
 *    every downloaded package and keeps only what verifies. No version
 *    gate here — update decisions are M7c's acceptUpdate.
 */
import * as FileSystem from 'expo-file-system/legacy';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { Platform } from 'react-native';
import {
  acceptUpdate, DEV_RELEASE_PUBLIC_KEYS, DEV_SIGNATURE_NOTICE, PLATFORMS, RELEASE_PUBLIC_KEYS,
  signerKind, verifyManifest, verifyPackage,
  type Platform as KitPlatform, type ReleaseManifest,
} from '../vendor/core/release';
import { fetchWithDeadline, type NodeResponse } from './deadlines';

declare const __DEV__: boolean | undefined;

/** The signers this build trusts for nearby kits and updates. Release builds
 *  trust only the permanent release key; the development key is accepted in
 *  development builds alone (SECURITY.md). */
export function defaultTrustedKitKeys(dev: boolean = typeof __DEV__ !== 'undefined' && !!__DEV__): readonly string[] {
  return dev ? [...RELEASE_PUBLIC_KEYS, ...DEV_RELEASE_PUBLIC_KEYS] : [...RELEASE_PUBLIC_KEYS];
}

const KIT_FILES: Record<KitPlatform, string> = {
  'windows-x64': 'demos-windows-setup.exe',
  'android-apk': 'demos-android.apk',
  'linux-helper': 'demos-linux-helper.tar.gz',
};

export const HELPER_KIT_FILE = KIT_FILES['linux-helper'];

type KitNative = {
  isKitServeEnabled(): Promise<boolean>;
  setKitServeEnabled(enabled: boolean): Promise<void>;
  syncKitServing(): Promise<void>;
  kitServeStatus(): Promise<{ enabled: boolean; running: boolean; port: number; files: string[] }>;
  shareApk(): Promise<void>;
  shareHelper(): Promise<void>;
  installApk(path: string): Promise<void>;
  showUpdateNotification(version: string): Promise<boolean>;
  cancelUpdateNotification(): Promise<void>;
};
const native = requireOptionalNativeModule<KitNative>('DemosBackgroundSync');

export const kitServingAvailable = Platform.OS === 'android' && native !== null;

export async function kitServeStatus() {
  return native ? native.kitServeStatus() : { enabled: false, running: false, port: 43182, files: [] };
}
export async function setKitServeEnabled(enabled: boolean): Promise<void> {
  if (!native) throw new Error('Kit sharing needs an Android build with the demOS background module.');
  await native.setKitServeEnabled(enabled);
}
export async function isKitServeEnabled(): Promise<boolean> {
  return native ? native.isKitServeEnabled() : false;
}
/** Reapply the default-on preference while the app is visible (App boot/active). */
export async function syncKitServing(): Promise<void> {
  if (kitServingAvailable && native) await native.syncKitServing().catch(() => {});
}
/** Hand the running APK to a nearby phone via the system share sheet. */
export async function shareAppToNearbyPhone(): Promise<void> {
  if (!native) throw new Error('Sharing the app needs an Android build with the demOS background module.');
  await native.shareApk();
}

export async function shareHelperBundle(): Promise<void> {
  if (!native) throw new Error('Sharing the helper needs an Android build with the demOS background module.');
  await native.shareHelper();
}

function validateOrigin(origin: string): string {
  let url: URL;
  try { url = new URL(origin); } catch { throw new Error('bad-origin'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.search || url.hash || url.pathname !== '/') {
    throw new Error('bad-origin');
  }
  return url.origin;
}

/** base64 → bytes (Hermes has no Buffer; atob is unreliable for big files). */
function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  const table = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n = (table.indexOf(clean[i]) << 18) | (table.indexOf(clean[i + 1] === '=' ? 'A' : clean[i + 1]) << 12) |
      (table.indexOf(clean[i + 2] === '=' ? 'A' : clean[i + 2]) << 6) | table.indexOf(clean[i + 3] === '=' ? 'A' : clean[i + 3]);
    out[o++] = (n >> 16) & 0xff;
    if (clean[i + 2] !== '=') out[o++] = (n >> 8) & 0xff;
    if (clean[i + 3] !== '=') out[o++] = n & 0xff;
  }
  return out.subarray(0, o);
}

// Hashing streams fixed-size chunks: a multiple of 3 keeps every chunk's
// base64 self-contained, so a 40 MB+ installer never sits in JS memory whole.
const HASH_CHUNK = 3 * 349_525;

/** Streaming SHA-256 + size of a file — exported for the online-update download check. */
export async function hashFile(uri: string): Promise<{ sha256: string; size: number }> {
  const info = await FileSystem.getInfoAsync(uri);
  if (!info.exists || typeof info.size !== 'number') throw new Error('no-file');
  const hasher = sha256.create();
  for (let position = 0; position < info.size; position += HASH_CHUNK) {
    const b64 = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
      position,
      length: Math.min(HASH_CHUNK, info.size - position),
    });
    hasher.update(base64ToBytes(b64));
  }
  return { sha256: bytesToHex(hasher.digest()), size: info.size };
}

export type FetchKitResult = {
  ok: boolean;
  reason?: string;
  releaseId?: string;
  signer?: string;
  notice?: string;
  packages: { platform: string; ok: boolean; version?: string; reason?: string }[];
};

// A second fetch from the same origin while one is running returns the same
// promise (a double-tap); fetches from different origins run on their own
// unique temp files.
const fetchInFlight = new Map<string, Promise<FetchKitResult>>();

export function fetchKit(
  origin: string,
  platforms?: string[],
  /** Overrides the trusted signer set; defaults to defaultTrustedKitKeys(). */
  trustedKeys: readonly string[] = defaultTrustedKitKeys(),
): Promise<FetchKitResult> {
  let running = fetchInFlight.get(origin);
  if (!running) {
    running = runFetchKit(origin, platforms, trustedKeys).finally(() => { fetchInFlight.delete(origin); });
    fetchInFlight.set(origin, running);
  }
  return running;
}

async function runFetchKit(
  origin: string,
  platforms: string[] | undefined,
  trustedKeys: readonly string[],
): Promise<FetchKitResult> {
  const base = validateOrigin(origin);
  const root = FileSystem.documentDirectory;
  if (!root) return { ok: false, reason: 'no-storage', packages: [] };
  const kitDir = `${root}kit/`;
  await FileSystem.makeDirectoryAsync(kitDir, { intermediates: true }).catch(() => {});

  const manifestUrl = `${base}/api/kit/manifest`;
  const fetchManifest = (url: string) => fetchWithDeadline(url, {}, 10_000).catch(() => null);
  let manifestRes = await fetchManifest(`${manifestUrl}?full=1`);
  if (manifestRes?.status === 404) manifestRes = await fetchManifest(manifestUrl);
  if (!manifestRes) return { ok: false, reason: 'manifest-unreachable', packages: [] };
  if (manifestRes.status === 404) return { ok: false, reason: 'no-kit', packages: [] };
  if (!manifestRes.ok) return { ok: false, reason: 'manifest-unreachable', packages: [] };
  const verified = verifyManifest(await manifestRes.text(), trustedKeys);
  if (!verified.ok) return { ok: false, reason: verified.reason, packages: [] };
  const signer = signerKind(verified.manifest.signature.publicKey, DEV_RELEASE_PUBLIC_KEYS);

  const wanted = (platforms ?? [...PLATFORMS]).filter((p): p is KitPlatform => (PLATFORMS as readonly string[]).includes(p));
  const results: FetchKitResult['packages'] = [];
  let storedAny = false;
  for (const platform of wanted) {
    const entry = verified.manifest.packages.find((p) => p.platform === platform);
    if (!entry) { results.push({ platform, ok: false, reason: 'not-in-manifest' }); continue; }
    const tmp = `${kitDir}.fetch-${platform}-${Math.random().toString(16).slice(2, 14)}.tmp`;
    try {
      const res = await FileSystem.downloadAsync(
        `${base}/api/kit/package?platform=${encodeURIComponent(platform)}`, tmp);
      if (res.status !== 200) throw new Error('package-unreachable');
      const digest = await hashFile(tmp);
      const check = verifyPackage(entry, digest);
      if (!check.ok) throw new Error(check.reason);
      await FileSystem.moveAsync({ from: tmp, to: `${kitDir}${KIT_FILES[platform]}` });
      storedAny = true;
      results.push({ platform, ok: true, version: entry.version });
    } catch (e) {
      await FileSystem.deleteAsync(tmp, { idempotent: true }).catch(() => {});
      results.push({ platform, ok: false, reason: e instanceof Error ? e.message : 'fetch-failed' });
    }
  }
  if (storedAny) {
    // Keep the verified manifest so status/serving re-checks stay honest.
    await FileSystem.writeAsStringAsync(`${kitDir}manifest.json`, `${JSON.stringify(verified.manifest, null, 2)}\n`);
  }
  return {
    ok: storedAny,
    ...(storedAny ? {} : { reason: results.find((r) => !r.ok)?.reason ?? 'no-packages' }),
    releaseId: verified.releaseId,
    signer,
    ...(signer === 'development' ? { notice: DEV_SIGNATURE_NOTICE } : {}),
    packages: results,
  };
}

// --- M7c peer update check + confirmed install (ADR 028) ---------------

const THIS_PLATFORM: KitPlatform = 'android-apk';
const UPDATE_CHECK_TIMEOUT_MS = 4000;

/** The running app's version (app.json `expo.version` via expo-constants). */
export function currentAppVersion(): string | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const Constants = require('expo-constants').default;
    const v = Constants?.expoConfig?.version ?? Constants?.manifest?.version;
    return typeof v === 'string' && v ? v : null;
  } catch { return null; }
}

export type UpdateOffer = {
  platform: KitPlatform;
  version: string;
  origin: string;
  releaseId: string;
  signer: string;
  notice?: string;
};
export type UpdateCheck = {
  current: string | null;
  updates: UpdateOffer[];
  checkedAt: string;
  errors?: { origin: string; reason: string }[];
};

/**
 * Poll each discovered peer's /api/kit/manifest (bounded timeout), verify the
 * signature, keep the highest android-apk version that acceptUpdate passes —
 * equal/older are never listed; failing peers are skipped, not fatal.
 * Runs only on demand over the LAN (ADR 028's Wi-Fi-only default).
 */
export async function checkForUpdates(
  peers: { origin?: string }[],
  current: string | null = currentAppVersion(),
  trustedKeys: readonly string[] = defaultTrustedKitKeys(),
): Promise<UpdateCheck> {
  const updates = new Map<string, UpdateOffer>();
  const errors: { origin: string; reason: string }[] = [];
  await Promise.allSettled((peers ?? []).map(async (peer) => {
    const origin = typeof peer === 'string' ? peer : peer?.origin;
    if (typeof origin !== 'string' || !origin) return;
    let res: NodeResponse;
    try { res = await fetchWithDeadline(`${validateOrigin(origin)}/api/kit/manifest`, {}, UPDATE_CHECK_TIMEOUT_MS); }
    catch { errors.push({ origin, reason: 'unreachable' }); return; }
    if (!res.ok) { errors.push({ origin, reason: res.status === 404 ? 'no-kit' : `http-${res.status}` }); return; }
    const verified = verifyManifest(await res.text(), trustedKeys);
    if (!verified.ok) { errors.push({ origin, reason: verified.reason }); return; }
    const signer = signerKind(verified.manifest.signature.publicKey, DEV_RELEASE_PUBLIC_KEYS);
    for (const entry of verified.manifest.packages) {
      if (entry.platform !== THIS_PLATFORM || current === null) continue;
      if (!acceptUpdate(entry.version, current).ok) continue;
      const best = updates.get(entry.platform);
      if (!best || semverGt(entry.version, best.version)) {
        updates.set(entry.platform, {
          platform: entry.platform, version: entry.version, origin,
          releaseId: verified.releaseId, signer,
          ...(signer === 'development' ? { notice: DEV_SIGNATURE_NOTICE } : {}),
        });
      }
    }
  }));
  return {
    current, updates: [...updates.values()], checkedAt: new Date().toISOString(),
    ...(errors.length ? { errors } : {}),
  };
}

function semverGt(a: string, b: string): boolean {
  const pa = a.split('.').map(Number); const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] > pb[i];
  return false;
}

/** Verified android-apk already in kit/ that is newer than `current`. */
async function verifiedLocalUpdate(current: string): Promise<{ file: string; version: string } | null> {
  const root = FileSystem.documentDirectory;
  if (!root) return null;
  const kitDir = `${root}kit/`;
  let manifest: ReleaseManifest | null = null;
  try { manifest = JSON.parse(await FileSystem.readAsStringAsync(`${kitDir}manifest.json`)); } catch { return null; }
  const entry = manifest?.packages.find((p) => p.platform === THIS_PLATFORM);
  if (!entry || !acceptUpdate(entry.version, current).ok) return null;
  const file = `${kitDir}${KIT_FILES[THIS_PLATFORM]}`;
  const info = await FileSystem.getInfoAsync(file);
  if (!info.exists) return null;
  const digest = await hashFile(file);
  return verifyPackage(entry, digest).ok ? { file, version: entry.version } : null;
}

export type ApplyUpdateResult = { ok: boolean; reason?: string; version?: string; signer?: string; notice?: string };

/**
 * Ensure a verified, strictly-newer APK is in documentDirectory/kit/
 * (fetching from `origin` if needed), then hand it to the Android system
 * installer via FileProvider ACTION_VIEW — that system dialog is the second
 * user confirmation (ADR 028). A same-signature upgrade keeps app data;
 * a release-signed APK over a debug-signed install fails honestly in the OS.
 */
export async function applyUpdate(
  origin: string,
  current: string | null = currentAppVersion(),
  trustedKeys: readonly string[] = defaultTrustedKitKeys(),
): Promise<ApplyUpdateResult> {
  if (current === null) return { ok: false, reason: 'version-unknown' };
  const base = validateOrigin(origin);
  let found = await verifiedLocalUpdate(current);
  let signer: string | undefined;
  if (!found) {
    const result = await fetchKit(base, [THIS_PLATFORM], trustedKeys);
    const pkg = result.packages.find((p) => p.platform === THIS_PLATFORM);
    if (!result.ok || !pkg?.ok) return { ok: false, reason: pkg?.reason ?? result.reason ?? 'fetch-failed' };
    const gate = acceptUpdate(pkg.version!, current);
    if (!gate.ok) return { ok: false, reason: gate.reason };
    signer = result.signer;
    found = await verifiedLocalUpdate(current);
    if (!found) return { ok: false, reason: 'file-missing' };
  }
  if (!native) throw new Error('Installing updates needs an Android build with the demOS background module.');
  await native.installApk(found.file);
  return {
    ok: true, version: found.version, signer,
    ...(signer === 'development' ? { notice: DEV_SIGNATURE_NOTICE } : {}),
  };
}

/** Local kit summary for the Settings card — what this device could serve. */
export async function localKitSummary(): Promise<{ file: string; version?: string; signer?: string }[]> {
  const root = FileSystem.documentDirectory;
  if (!root) return [];
  const kitDir = `${root}kit/`;
  let manifest: { packages: { platform: KitPlatform; version: string; file: string }[]; signature: { publicKey: string } } | null = null;
  try { manifest = JSON.parse(await FileSystem.readAsStringAsync(`${kitDir}manifest.json`)); } catch { /* none */ }
  const out: { file: string; version?: string; signer?: string }[] = [];
  for (const platform of PLATFORMS) {
    const file = `${kitDir}${KIT_FILES[platform]}`;
    const info = await FileSystem.getInfoAsync(file);
    if (!info.exists) continue;
    const entry = manifest?.packages.find((p) => p.platform === platform);
    out.push({
      file: KIT_FILES[platform],
      version: entry?.version,
      signer: manifest ? signerKind(manifest.signature.publicKey, DEV_RELEASE_PUBLIC_KEYS) : undefined,
    });
  }
  return out;
}
