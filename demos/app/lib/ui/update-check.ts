/**
 * Merged "Check for updates" decision logic (M7d): online check first —
 * an offer wins outright; otherwise fall back to the nearby-device (LAN)
 * check; the last-checked line and result strings come out of this one
 * pure-ish helper so the UI only renders. Injectable so tests can run it
 * without network. Mobile carries a twin in src/node/update-check.ts.
 */
import type { OnlineOffer } from './online-update';

export type { OnlineOffer };

/** What the online check produced — 'skipped' = deliberately not run
 *  (mobile data gate); 'failed' = attempted but unreachable/errored. */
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
