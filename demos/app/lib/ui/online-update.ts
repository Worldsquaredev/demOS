/**
 * Online update state (M7d): the node owns the auto preference and the
 * check/download state under <DEMOS_DATA_DIR>; these are the client
 * wrappers for /api/updates/*. The "Later" dismissal stays device-local
 * (it hides this device's banner only). The fetch itself happens
 * server-side — GitHub never sees this page.
 */

export interface OnlineOffer {
  version: string;
  releaseId: string;
  size: number;
  url: string;
  sha256: string;
}

export interface OnlineCheckResult {
  current: string | null;
  available: OnlineOffer | null;
  detail?: string;
  error?: string;
  checkedAt: string;
}

export interface UpdateState {
  auto: boolean;
  current: string | null;
  lastCheck: OnlineCheckResult | null;
  ready: { version: string; size: number } | null;
}

const AUTO_KEY = 'demos.updates.auto';
const MIGRATED_KEY = 'demos.updates.autoMigrated';
const DISMISSED_KEY = 'demos.updates.dismissed';

export const UPDATE_EVENT = 'demos:updates-changed';
const notify = () => {
  try { window.dispatchEvent(new Event(UPDATE_EVENT)); } catch { /* SSR */ }
};

const read = (key: string): string | null => {
  try { return typeof window === 'undefined' ? null : window.localStorage.getItem(key); } catch { return null; }
};
const write = (key: string, value: string | null) => {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch { /* optional preference */ }
};

let migrated = false;
/** One-time move of an "off" saved in browser storage to the node file. */
async function migrateAutoPref(): Promise<void> {
  if (migrated) return;
  migrated = true;
  if (read(AUTO_KEY) === 'false' && read(MIGRATED_KEY) === null) {
    try {
      await fetch('/api/updates/settings', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ auto: false }),
      });
    } catch { migrated = false; return; }
  }
  write(MIGRATED_KEY, '1');
}

/** GET /api/updates/state; also performs the auto-preference migration. */
export async function fetchUpdateState(): Promise<UpdateState | null> {
  await migrateAutoPref();
  try {
    const res = await fetch('/api/updates/state');
    return res.ok ? ((await res.json()) as UpdateState) : null;
  } catch {
    return null;
  }
}

/** Save the "check + download automatically" preference to the node. */
export async function setAutoUpdateCheck(on: boolean): Promise<void> {
  try {
    await fetch('/api/updates/settings', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ auto: on }),
    });
  } catch { /* optional preference */ }
  notify();
}

/** The version whose "Later" was clicked — hidden until a newer one lands. */
export const getDismissedUpdate = (): string | null => read(DISMISSED_KEY);
export function dismissUpdate(version: string) {
  write(DISMISSED_KEY, version);
  notify();
}

/** GET /api/updates/check (session-gated); the node stores the result. */
export async function runOnlineCheck(): Promise<OnlineCheckResult | null> {
  try {
    const res = await fetch('/api/updates/check');
    if (!res.ok) return null;
    const result = (await res.json()) as OnlineCheckResult;
    notify();
    return result;
  } catch {
    return null;
  }
}

/** Confirm + POST /api/updates/install. `downloaded` picks the wording:
 *  a staged file installs straight away, otherwise the download size is
 *  stated up front. On success the app quits itself so the installer can
 *  replace files — the promise's ok/installing flags tell the caller what
 *  happened before the exit. */
export async function installOnlineUpdate(
  offer: OnlineOffer, { downloaded = false }: { downloaded?: boolean } = {},
): Promise<{ ok: boolean; installing?: boolean; reason?: string }> {
  const mb = (offer.size / (1024 * 1024)).toFixed(0);
  const text = downloaded
    ? `Install demOS ${offer.version}? demOS will close and the Windows installer will open. Your data is kept.`
    : `Install demOS ${offer.version}? This downloads about ${mb} MB first. demOS will close and the Windows installer will open. Your data is kept.`;
  if (!window.confirm(text)) return { ok: false, reason: 'cancelled' };
  try {
    const res = await fetch('/api/updates/install', { method: 'POST' });
    const body = await res.json();
    if (!res.ok || !body.installing) return { ok: false, reason: body.reason ?? body.error ?? 'failed' };
    return { ok: true, installing: true };
  } catch {
    return { ok: false, reason: 'install-failed' };
  }
}

export function onUpdatesChanged(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(UPDATE_EVENT, listener);
  return () => window.removeEventListener(UPDATE_EVENT, listener);
}

/* ------------------------------------------------------------------ */
/* Merged "Check for updates" — online first, nearby devices as fallback */

import {
  runMergedUpdateCheck, type MergedUpdateResult, type NearbyOutcome, type OnlineOutcome,
} from './update-check';

type NearbyCheck = {
  current: string | null;
  updates: NearbyOutcome['updates'];
  errors?: { origin: string; reason: string }[];
};

async function onlineOutcome(): Promise<OnlineOutcome> {
  const r = await runOnlineCheck();
  if (!r) return { status: 'failed', reason: 'request-failed', current: null };
  if (r.error) return { status: 'failed', reason: r.error, current: r.current };
  if (r.available) return { status: 'offer', offer: r.available, current: r.current };
  return { status: 'none', current: r.current };
}

export async function checkNearbyUpdates(): Promise<NearbyOutcome> {
  try {
    const res = await fetch('/api/kit/update-check');
    if (!res.ok) return { current: null, updates: [], errorCount: 0 };
    const c = (await res.json()) as NearbyCheck;
    return { current: c.current ?? null, updates: c.updates ?? [], errorCount: c.errors?.length ?? 0 };
  } catch {
    return { current: null, updates: [], errorCount: 0 };
  }
}

/** One "Check for updates" button: GitHub first, nearby devices after. */
export async function mergedUpdateCheck(): Promise<MergedUpdateResult> {
  return runMergedUpdateCheck({ checkOnline: onlineOutcome, checkNearby: checkNearbyUpdates });
}
