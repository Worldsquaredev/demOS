// Stage the Windows share kit into the Tauri resources (M7a, ADR 027).
// Layout: runtime/kit/{demos-windows-setup.exe, demos-android.apk,
// manifest.json, NOTICE.txt} plus runtime/release-keys/*.pub.
//
// `kitDir` is the output of `scripts/release-kit.mjs bundle` (set via
// DEMOS_KIT_DIR). An installer cannot contain its own final bytes, so the
// bundled demos-windows-setup.exe is the installer of a previous build pass
// (see desktop/RELEASE-KIT.md); the running installer additionally copies
// itself into the install dir via the NSIS hook. The staged manifest must
// verify and every listed file must match, or staging fails.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const rm = require('./release-manifest.cjs');

// Release builds trust only the permanent release key(s) (`release*.pub`).
// The development key is staged only for lab builds made with
// DEMOS_ACCEPT_DEV_KITS=1, so an installed release never adopts or offers a
// dev-signed kit or update (SECURITY.md).
function stageKit({ target, kitDir, publicDir, keysDir, includeDevKeys = false, log = console.log }) {
  const kit = path.join(target, 'kit');
  const keys = path.join(target, 'release-keys');
  fs.rmSync(kit, { recursive: true, force: true });
  fs.mkdirSync(kit, { recursive: true });
  fs.mkdirSync(keys, { recursive: true });
  const trusted = [];
  const releaseKeys = [];
  for (const name of fs.readdirSync(keysDir).sort()) {
    if (!name.endsWith('.pub')) continue;
    if (!name.startsWith('release') && !includeDevKeys) continue;
    fs.copyFileSync(path.join(keysDir, name), path.join(keys, name));
    const k = rm.readPublicKeyFile(path.join(keysDir, name));
    trusted.push(k);
    if (name.startsWith('release')) releaseKeys.push(k);
  }
  const notice = path.join(publicDir, 'NOTICE.txt');
  if (fs.existsSync(notice)) fs.copyFileSync(notice, path.join(kit, 'NOTICE.txt'));
  if (!kitDir) {
    log('Share kit: DEMOS_KIT_DIR not set — no packages bundled (NOTICE.txt only).');
    return { packages: [] };
  }
  const names = ['manifest.json', 'manifest-full.json'];
  const verifiedFiles = new Map();
  let res;
  for (const name of names) {
    const file = path.join(kitDir, name);
    if (name === 'manifest-full.json' && !fs.existsSync(file)) continue;
    res = rm.verifyManifest(fs.readFileSync(file, 'utf8'), trusted);
    if (!res.ok) throw new Error(`Share kit manifest rejected: ${res.reason}`);
    for (const entry of res.manifest.packages) {
      let digest = verifiedFiles.get(entry.file);
      const src = path.join(kitDir, entry.file);
      if (!digest && fs.existsSync(src)) {
        digest = rm.hashFile(src);
        verifiedFiles.set(entry.file, digest);
      }
      if (!digest || digest.size !== entry.size || digest.sha256 !== entry.sha256) {
        const reason = !digest ? 'missing-file' : digest.size !== entry.size ? 'size-mismatch' : 'sha256-mismatch';
        throw new Error(`Share kit ${entry.file}: ${reason}`);
      }
    }
    fs.copyFileSync(file, path.join(kit, name));
  }
  for (const name of verifiedFiles.keys()) fs.copyFileSync(path.join(kitDir, name), path.join(kit, name));
  if (fs.existsSync(path.join(kitDir, 'NOTICE.txt'))) fs.copyFileSync(path.join(kitDir, 'NOTICE.txt'), path.join(kit, 'NOTICE.txt'));
  const dev = !releaseKeys.includes(res.manifest.signature.publicKey);
  log(`Share kit staged: ${res.releaseId} (${res.manifest.packages.map((p) => p.file).join(', ')})${dev ? ` — ${rm.DEV_SIGNATURE_NOTICE}` : ''}`);
  return { packages: res.manifest.packages };
}

module.exports = { stageKit };
