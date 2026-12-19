/**
 * Online update checks (M7d): the signed release manifest also lives as a
 * fixed asset on the project's GitHub Releases page. Both apps evaluate it
 * here — pure TS, no Node or DOM APIs — so the trust rules cannot drift:
 * release-signed manifests ONLY (the development key is accepted for LAN
 * kits, never online), a pinned per-release download URL, and the same
 * strictly-newer acceptUpdate guard peer updates already use.
 *
 * A Node twin of these rules lives in demos/app/desktop/release-manifest.cjs;
 * online.test.ts checks the two agree on the same fixtures.
 */
import {
  acceptUpdate, findPackage, RELEASE_PUBLIC_KEYS, verifyManifest,
  type PackageEntry, type Platform, type ReleaseManifest,
} from './manifest';

/** The fixed GitHub Releases "latest" asset both apps poll. */
export const UPDATE_MANIFEST_URL =
  'https://github.com/Worldsquaredev/demOS-releases/releases/latest/download/demOS-manifest.json';

const RELEASE_DOWNLOAD_BASE =
  'https://github.com/Worldsquaredev/demOS-releases/releases/download';

// A release tag: vMAJOR.MINOR.PATCH with an optional prerelease suffix
// (v0.1.2, v0.1.1-beta.2). Anything else cannot name a GitHub release dir.
const RELEASE_ID = /^v\d+\.\d+\.\d+(-[a-z0-9.]+)?$/;

/**
 * Download URL for a package, pinned to the manifest's own release so a
 * newer "latest" landing mid-download cannot swap the file under us.
 */
export function releaseDownloadUrl(m: ReleaseManifest, entry: PackageEntry): string {
  return `${RELEASE_DOWNLOAD_BASE}/${encodeURIComponent(m.releaseId)}/${entry.file}`;
}

export type OnlineUpdate =
  | { available: false; reason?: string }
  | {
      available: true;
      version: string;
      releaseId: string;
      size: number;
      url: string;
      sha256: string;
    };

/**
 * Evaluate a fetched manifest for `platform` running `currentVersion`.
 * Verified against RELEASE_PUBLIC_KEYS only — dev-signed or unknown-key
 * manifests are rejected online even though LAN kits accept the dev key.
 * `{available:false}` covers every rejection: unverifiable, wrong signer,
 * bad releaseId, no entry for this platform, or not strictly newer.
 */
export function evaluateOnlineManifest(
  json: string | unknown,
  platform: Platform,
  currentVersion: string,
  /** Test seam — production callers always use RELEASE_PUBLIC_KEYS. */
  trustedKeys: Iterable<string> = RELEASE_PUBLIC_KEYS,
): OnlineUpdate {
  const verified = verifyManifest(json, trustedKeys);
  if (!verified.ok) return { available: false, reason: verified.reason };
  const m = verified.manifest;
  if (!RELEASE_ID.test(m.releaseId)) return { available: false, reason: 'bad-release-id' };
  const entry = findPackage(m, platform);
  if (!entry) return { available: false, reason: 'no-entry' };
  const gate = acceptUpdate(entry.version, currentVersion);
  if (!gate.ok) return { available: false, reason: gate.reason };
  return {
    available: true,
    version: entry.version,
    releaseId: m.releaseId,
    size: entry.size,
    url: releaseDownloadUrl(m, entry),
    sha256: entry.sha256,
  };
}
