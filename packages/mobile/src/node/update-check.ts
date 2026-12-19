/**
 * Merged "Check for updates" decision logic (M7d): online check first —
 * an offer wins outright; otherwise fall back to the nearby-device (LAN)
 * check. Injectable so tests run without network or RN modules. Twin of
 * demos/app/lib/ui/update-check.ts — keep the two in step.
 */
import type { OnlineOffer } from './online-update';
import type { OnlineUpdate } from '../vendor/core/release';
import type { UpdateCheck } from './kit';

export type { OnlineOffer };

/** 'skipped' = deliberately not run (mobile data gate);
 *  'failed' = attempted but unreachable/errored. */
export type OnlineOutcome =
  | { status: 'offer'; offer: OnlineOffer; current: string | null }
  | { status: 'none'; current: string | null }
  | { status: 'failed'; reason: string; current: string | null }
  | { status: 'skipped'; reason: string; current: string | null };

export interface NearbyUpdate {
  platform: string;
  version: string;
  origin: string;
  releaseId?: string;
  signer?: string;
  notice?: string;
}

export interface NearbyOutcome {
  current: string | null;
  updates: NearbyUpdate[];
  errorCount: number;
}

export type MergedUpdateResult =
  | { kind: 'online'; offer: OnlineOffer; current: string | null; note?: never }
  | { kind: 'nearby'; updates: NearbyUpdate[]; errorCount: number; current: string | null; note?: string }
  | { kind: 'latest'; current: string | null; note?: string }
  | { kind: 'unreachable'; reason: string; current: string | null; note?: string };

export function mbOf(size: number): string {
  return (size / (1024 * 1024)).toFixed(0);
}

/**
 * Online first: an offer short-circuits (nearby is never called). When
 * online is skipped (gated) the nearby check still runs and the result
 * carries a note explaining why online didn't. When online failed and
 * nearby has nothing, the result is 'unreachable'.
 */
export async function runMergedUpdateCheck(opts: {
  checkOnline: () => Promise<OnlineOutcome>;
  checkNearby: () => Promise<NearbyOutcome>;
}): Promise<MergedUpdateResult> {
  const online = await opts.checkOnline();
  if (online.status === 'offer') {
    return { kind: 'online', offer: online.offer, current: online.current };
  }
  const note = online.status === 'skipped' ? `Online check skipped — ${online.reason}.` : undefined;
  const nearby = await opts.checkNearby();
  if (nearby.updates.length > 0) {
    return {
      kind: 'nearby',
      updates: nearby.updates,
      errorCount: nearby.errorCount,
      current: nearby.current ?? online.current,
      note,
    };
  }
  if (online.status === 'failed') {
    return {
      kind: 'unreachable',
      reason: online.reason,
      current: nearby.current ?? online.current,
      note,
    };
  }
  return { kind: 'latest', current: nearby.current ?? online.current, note };
}

/** The one-line result every UI renders under the button. */
export function mergedResultLine(r: MergedUpdateResult): string {
  switch (r.kind) {
    case 'online':
      return `demOS ${r.offer.version} is available (${mbOf(r.offer.size)} MB)`;
    case 'nearby':
      return ''; // nearby offers render as their own list rows
    case 'latest':
      return `You have the latest version (${r.current ?? 'unknown'}).`;
    case 'unreachable':
      return `Couldn't reach GitHub (${r.reason}); no newer version on nearby devices.`;
  }
}

/* ---------- adapters from the app's real check shapes (type-only imports) ---------- */

/** runManualOnlineCheck's result → OnlineOutcome. 'mobile-data-off' maps
 *  to 'skipped' so the merged runner still tries nearby with a note. */
export function onlineOutcomeOf(
  r: { update: OnlineUpdate | null; error?: string },
  current: string | null,
): OnlineOutcome {
  if (r.error === 'mobile-data-off') {
    return { status: 'skipped', reason: "'Use mobile data' is off", current };
  }
  if (r.error) return { status: 'failed', reason: r.error, current };
  if (r.update?.available) {
    const { version, releaseId, size, url, sha256 } = r.update;
    return { status: 'offer', offer: { version, releaseId, size, url, sha256 }, current };
  }
  return { status: 'none', current };
}

/** checkForUpdates' result → NearbyOutcome (a transport failure is "none
 *  found" — the merged result's wording already covers that case). */
export function nearbyOutcomeOf(c: Partial<UpdateCheck> | null): NearbyOutcome {
  return {
    current: c?.current ?? null,
    updates: c?.updates ?? [],
    errorCount: c?.errors?.length ?? 0,
  };
}
