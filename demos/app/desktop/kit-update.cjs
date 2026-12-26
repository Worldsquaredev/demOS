'use strict';
// Peer update discovery + confirmed install (M7c, ADR 028).
//
// checkForUpdates polls each discovered peer's public /api/kit/manifest with
// a bounded timeout, verifies the signature against the same trusted-key set
// kit-fetch uses, and keeps the highest per-platform version that
// acceptUpdate(version, current) passes — equal or older is never listed,
// unverifiable or unreachable peers are skipped, not fatal.
//
// applyUpdate runs the same verified fetchKit as M7b, then confirms the
// adopted package is the manifest's entry for THIS platform and strictly
// newer before reporting it installable.
//
// spawnInstaller launches the verified installer file detached and WITHOUT
// /S — the NSIS UI is the second user confirmation. The caller then exits:
// the Tauri parent watches the node process and runs the same quit path the
// tray Quit uses, so every binary the installer must replace is released.
// %APPDATA% data survives by default NSIS behavior (install-dir only).
const fs = require('node:fs');
const path = require('node:path');
const rm = require('./release-manifest.cjs');
const { KIT_FILES } = require('./kit.cjs');
const { trustedKeys, fetchKit } = require('./kit-fetch.cjs');
const { currentVersion } = require('./app-version.cjs');

const UPDATE_CHECK_TIMEOUT_MS = 4000;

function signerOf(keys, publicKey) {
  return keys.find((k) => k.publicKey === publicKey)?.kind ?? 'unknown';
}

/**
 * Poll each peer origin for a verified manifest; keep per-platform the
 * highest version that passes acceptUpdate(offered, current).
 * `peers` is [{origin}] (listCandidates() rows or plain origins).
 * Returns { current, updates: [{platform, version, origin, releaseId, signer,
 * notice?}], checkedAt, errors? }.
 */
async function checkForUpdates({
  peers, current = currentVersion(), keysDir,
  fetchImpl = fetch, timeoutMs = UPDATE_CHECK_TIMEOUT_MS,
}) {
  const keys = trustedKeys(keysDir);
  const updates = new Map(); // platform -> best offer
  const errors = [];
  await Promise.allSettled((peers ?? []).map(async (peer) => {
    const origin = typeof peer === 'string' ? peer : peer?.origin;
    if (typeof origin !== 'string' || !origin) return;
    let res;
    try {
      res = await fetchImpl(`${origin}/api/kit/manifest`, { signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      errors.push({ origin, reason: e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'timeout' : 'unreachable' });
      return;
    }
    if (!res.ok) { errors.push({ origin, reason: res.status === 404 ? 'no-kit' : `http-${res.status}` }); return; }
    const verified = rm.verifyManifest(await res.text(), keys.map((k) => k.publicKey));
    if (!verified.ok) { errors.push({ origin, reason: verified.reason }); return; }
    const signer = signerOf(keys, verified.manifest.signature.publicKey);
    for (const entry of verified.manifest.packages) {
      if (entry.platform === 'linux-helper') continue;
      if (!rm.acceptUpdate(entry.version, current ?? '').ok) continue;
      const best = updates.get(entry.platform);
      if (!best || rm.semverNewer(entry.version, best.version)) {
        updates.set(entry.platform, {
          platform: entry.platform,
          version: entry.version,
          origin,
          releaseId: verified.releaseId,
          signer,
          ...(signer === 'development' ? { notice: rm.DEV_SIGNATURE_NOTICE } : {}),
        });
      }
    }
  }));
  return {
    current,
    updates: [...updates.values()],
    checkedAt: new Date().toISOString(),
    ...(errors.length ? { errors } : {}),
  };
}

/**
 * Fetch + verify a peer's kit for `platform`, then confirm the adopted
 * package is the manifest's entry for this platform and strictly newer than
 * `current`. Returns { ok, version?, file?, signer?, notice?, reason? }.
 * `file` is the on-disk verified installer/APK under <dataDir>/kit/.
 */
async function applyUpdate({
  origin, platform, dataDir, current = currentVersion(), keysDir, fetchImpl,
}) {
  if (!Object.hasOwn(KIT_FILES, platform)) return { ok: false, reason: 'bad-platform' };
  if (typeof current !== 'string' || !rm.isSemver(current)) return { ok: false, reason: 'version-unknown' };
  const result = await fetchKit({ origin, dataDir, keysDir, platforms: [platform], fetchImpl });
  const pkg = result.packages?.find((p) => p.platform === platform);
  if (!result.ok || !pkg?.ok) return { ok: false, reason: pkg?.reason ?? result.reason ?? 'fetch-failed' };
  const gate = rm.acceptUpdate(pkg.version, current);
  if (!gate.ok) return { ok: false, reason: gate.reason };
  const file = path.join(dataDir, 'kit', KIT_FILES[platform]);
  if (!fs.existsSync(file)) return { ok: false, reason: 'file-missing' };
  // Re-hash the adopted file against the manifest entry values fetchKit
  // reported — belt and braces between fetch and install.
  const check = rm.verifyPackageFile({ sha256: pkg.sha256, size: pkg.size }, file);
  if (!check.ok) return { ok: false, reason: check.reason };
  return {
    ok: true,
    version: pkg.version,
    file,
    signer: result.signer,
    ...(result.signer === 'development' ? { notice: rm.DEV_SIGNATURE_NOTICE } : {}),
  };
}

/**
 * Launch a verified installer detached with NO silent flag — the installer's
 * own UI is the user's second confirmation. `/UPDATE` puts the Tauri NSIS
 * installer in update mode: it skips the "uninstall first?" page (never
 * uninstalls), never offers to delete app data, and keeps the sign-in
 * startup entry. `spawn`/`unref` are injectable
 * for tests. Returns the child (or whatever spawn returned).
 */
function spawnInstaller(file, { spawnImpl } = {}) {
  const spawn = spawnImpl ?? require('node:child_process').spawn;
  const child = spawn(file, ['/UPDATE'], { detached: true, stdio: 'ignore' });
  child.unref();
  return child;
}

module.exports = { checkForUpdates, applyUpdate, spawnInstaller, UPDATE_CHECK_TIMEOUT_MS };
