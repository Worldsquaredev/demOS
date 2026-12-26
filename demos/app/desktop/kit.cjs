// Desktop share kit (M7a, ADR 027). At startup the server assembles the
// node's kit in app data (`<DEMOS_DATA_DIR>/kit/`) from:
//   1. the bundled kit staged by prepare.cjs (`runtime/kit/`),
//   2. `kit-adopt/` in the install dir — the NSIS post-install hook copies
//      the running installer and any adjacent *.apk / demos-manifest.json
//      there ("installer copies itself", "installer adopts adjacent APK"),
//   3. any *.apk sitting directly in the install dir.
// The manifest is signed, so adoption never edits it: a file is listed as
// servable ONLY when its SHA-256 and size match an entry of a manifest that
// verifies against a trusted key. Everything else is held but not served.
// kit-http.cjs serves only status-authorized entries over the LAN proxy;
// this module prepares and reports (`kit-status.json`).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const rm = require('./release-manifest.cjs');

const KIT_FILES = {
  'windows-x64': 'demos-windows-setup.exe',
  'android-apk': 'demos-android.apk',
  'linux-helper': 'demos-linux-helper.tar.gz',
};
const FULL_MANIFEST_NAME = 'manifest-full.json';
const HELPER_MANIFEST_NAME = 'manifest-helper.json';
const MANIFEST_NAMES = ['manifest.json', 'demos-manifest.json', FULL_MANIFEST_NAME];

/** Development builds, tests and lab builds (DEMOS_ACCEPT_DEV_KITS=1) may
 *  trust non-release keys; an installed release never does. */
function acceptDevKits(env = process.env) {
  return env.DEMOS_ACCEPT_DEV_KITS === '1' || env.NODE_ENV !== 'production';
}

/** The trusted keys in a runtime's release-keys dir. An installed release
 *  reads only release*.pub: the Windows installer does not delete files an
 *  older version left (0.1.6 staged dev-release.pub there), so a stale
 *  development key must never be trusted (SECURITY.md; found 2026-12-19). */
function loadTrustedKeys(keysDir, { includeDev = acceptDevKits() } = {}) {
  const keys = [];
  if (!fs.existsSync(keysDir)) return keys;
  for (const name of fs.readdirSync(keysDir).sort()) {
    if (!name.endsWith('.pub')) continue;
    if (!name.startsWith('release') && !includeDev) continue;
    try {
      keys.push({ publicKey: rm.readPublicKeyFile(path.join(keysDir, name)), kind: name.startsWith('release') ? 'release' : 'development' });
    } catch { /* ignore malformed key files */ }
  }
  return keys;
}

// Same pattern as the NSIS hook (demos*.apk), case-insensitive like Windows.
const isDemosApk = (n) => /^demos.*\.apk$/i.test(n);
const listDir = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []);

function loadManifests(dirs, trusted) {
  const out = [];
  for (const dir of dirs) {
    for (const name of MANIFEST_NAMES) {
      const f = path.join(dir, name);
      if (!fs.existsSync(f)) continue;
      const res = rm.verifyManifest(fs.readFileSync(f, 'utf8'), trusted.map((k) => k.publicKey));
      out.push({ file: f, full: name === FULL_MANIFEST_NAME, ...res });
    }
  }
  return out;
}

// Async so a ~227 MB installer hash does not block the server's loop.
async function matchEntry(manifests, platform, file) {
  if (!fs.existsSync(file)) return null;
  const { sha256, size } = await rm.hashFileAsync(file);
  for (const m of manifests) {
    if (!m.ok) continue;
    const e = m.manifest.packages.find((p) => p.platform === platform);
    if (e && e.sha256 === sha256 && e.size === size) return { entry: e, manifest: m.manifest, file: m.file };
  }
  return null;
}

/**
 * Assemble the kit. Returns the status written to `kit/kit-status.json`.
 * Copies are only made into app data; the bundled/install dirs are read-only.
 */
async function prepareKit({ runtimeDir, installDir = path.dirname(runtimeDir), dataDir }) {
  const kitDir = path.join(dataDir, 'kit');
  fs.mkdirSync(kitDir, { recursive: true });
  const bundled = path.join(runtimeDir, 'kit');
  const adopt = path.join(installDir, 'kit-adopt');
  const trusted = loadTrustedKeys(path.join(runtimeDir, 'release-keys'));
  // `incoming` holds manifests fetched+verified from peers by kit-fetch.cjs;
  // they are re-verified here like any other before a file turns servable.
  const manifests = loadManifests([bundled, adopt, path.join(kitDir, 'incoming')], trusted);
  const helperManifests = [...manifests.filter((m) => m.full), ...manifests.filter((m) => !m.full)];

  const candidates = {
    'windows-x64': [path.join(bundled, KIT_FILES['windows-x64']), path.join(adopt, KIT_FILES['windows-x64'])],
    'android-apk': [
      path.join(bundled, KIT_FILES['android-apk']),
      ...listDir(adopt).filter(isDemosApk).map((n) => path.join(adopt, n)),
      ...listDir(installDir).filter(isDemosApk).map((n) => path.join(installDir, n)),
    ],
    'linux-helper': [path.join(bundled, KIT_FILES['linux-helper'])],
  };

  const packages = [];
  let helperManifest;
  for (const platform of Object.keys(KIT_FILES)) {
    const sources = platform === 'linux-helper' ? helperManifests : manifests;
    const dest = path.join(kitDir, KIT_FILES[platform]);
    let match = await matchEntry(sources, platform, dest);
    let source = match ? 'kept' : null;
    const present = candidates[platform].filter((c) => fs.existsSync(c));
    // Highest verified version wins; on a tie keep what is already in place.
    let best = null;
    for (const c of present) {
      const m = await matchEntry(sources, platform, c);
      if (m && (!best || rm.semverNewer(m.entry.version, best.m.entry.version))) best = { c, m };
    }
    if (best && (!match || rm.semverNewer(best.m.entry.version, match.entry.version))) {
      await fs.promises.copyFile(best.c, dest);
      match = best.m;
      source = best.c;
    } else if (!match) {
      if (!fs.existsSync(dest) && present.length) {
        // Adopted but unverifiable: held, never served.
        await fs.promises.copyFile(present[0], dest);
        source = present[0];
      }
    }
    if (!fs.existsSync(dest)) continue;
    if (platform === 'linux-helper') helperManifest = match?.file;
    const signer = match ? trusted.find((k) => k.publicKey === match.manifest.signature.publicKey) : null;
    packages.push({
      platform,
      file: KIT_FILES[platform],
      servable: !!match,
      ...(match ? { version: match.entry.version, sha256: match.entry.sha256, size: match.entry.size, releaseId: match.manifest.releaseId, signer: signer?.kind ?? 'unknown' } : { reason: 'no verified manifest entry matches this file' }),
      ...(source && source !== 'kept' ? { adoptedFrom: source } : {}),
    });
  }
  const legacy = manifests.filter((m) => m.ok && !m.full);
  const verified = legacy.find((m) => m.manifest.packages.every((p) => p.platform !== 'linux-helper'))
    ?? legacy.find((m) => m.manifest.packages.length === 1);
  const full = helperManifest
    ? manifests.find((m) => m.file === helperManifest)
    : manifests.find((m) => m.ok && m.full);
  const coversLegacy = full && (!verified || verified.manifest.packages.every(
    (p) => full.manifest.packages.some((entry) => entry.platform === p.platform),
  ));
  const fullFile = coversLegacy && full.file !== verified?.file ? full.file : undefined;
  const helperFile = helperManifest !== verified?.file && helperManifest !== fullFile ? helperManifest : undefined;
  for (const [name, file] of [
    ['manifest.json', verified?.file],
    [FULL_MANIFEST_NAME, fullFile],
    [HELPER_MANIFEST_NAME, helperFile],
  ]) {
    const dest = path.join(kitDir, name);
    if (file) fs.copyFileSync(file, dest);
    else fs.rmSync(dest, { force: true });
  }
  for (const dir of [bundled, adopt]) {
    const n = path.join(dir, 'NOTICE.txt');
    if (fs.existsSync(n)) { fs.copyFileSync(n, path.join(kitDir, 'NOTICE.txt')); break; }
  }
  const development = packages.some((p) => p.servable && p.signer !== 'release');
  const status = {
    // The running app's version (M7c): the update check and the Settings UI
    // read this same field via app-version.cjs so they never disagree.
    version: require('./app-version.cjs').currentVersion(),
    // Where this exact version's source is, under which license (AGPL 6(e), 13).
    source: require('./source-info.cjs').sourceInfo(require('./app-version.cjs').currentVersion()),
    packages,
    manifests: manifests.map((m) => ({ file: m.file, ok: m.ok, ...(m.ok ? { releaseId: m.releaseId } : { reason: m.reason }) })),
    ...(development ? { notice: rm.DEV_SIGNATURE_NOTICE } : {}),
    serving: 'desktop LAN live (status-authorized packages only)',
  };
  fs.writeFileSync(path.join(kitDir, 'kit-status.json'), `${JSON.stringify(status, null, 2)}\n`);
  return status;
}

module.exports = { prepareKit, loadTrustedKeys, acceptDevKits, KIT_FILES, HELPER_MANIFEST_NAME };
