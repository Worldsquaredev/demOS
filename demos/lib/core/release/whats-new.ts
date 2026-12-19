/**
 * "See what's new" pill (stage 5f): shown on Home for 7 days after the app
 * was actually updated, never on a fresh install, until the person opens
 * or closes it. Both apps keep a small record of the last version that
 * ran; this module is the one rule over it.
 */
import { semverNewer } from './manifest';
import { CLOCK_SLACK_MS } from '../time';

export const WHATS_NEW_MS = 7 * 86_400_000;
export const CHANGELOG_URL = 'https://demos.us.com/changelog/';

export interface WhatsNewState {
  /** Last version that ran on this install. */
  version: string;
  /** When this install moved to `version` from an older one. */
  updatedAt?: number;
  /** Opened or closed for `version`. */
  closed?: boolean;
}

const newer = (a: string, b: string): boolean => {
  try { return semverNewer(a, b); } catch { return false; }
};

export const changelogUrl = (version: string): string => `${CHANGELOG_URL}#${version}`;

/**
 * `existingInstall`: the app held an account before this version first ran
 * (an update from a version that kept no record). Returns the state to
 * store (when `changed`) and whether the pill shows now.
 */
export function whatsNew(
  stored: WhatsNewState | null, current: string, existingInstall: boolean, now: number,
): { state: WhatsNewState; show: boolean; changed: boolean } {
  let state: WhatsNewState;
  let changed = true;
  if (!stored) state = existingInstall ? { version: current, updatedAt: now } : { version: current };
  else if (newer(current, stored.version)) state = { version: current, updatedAt: now };
  else if (stored.version !== current) state = { version: current };
  else { state = stored; changed = false; }
  const at = state.updatedAt;
  const show = typeof at === 'number' && !state.closed &&
    at <= now + CLOCK_SLACK_MS && now - at < WHATS_NEW_MS;
  return { state, show, changed };
}

export const closeWhatsNew = (state: WhatsNewState): WhatsNewState => ({ ...state, closed: true });
