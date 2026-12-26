'use strict';
// Verified kit receiver (M7b, ADR 027): the mirror image of kit-http.cjs.
// fetchKit pulls a peer's public kit surface, verifies the signed manifest
// against the same trusted keys kit.cjs uses (runtime release-keys plus the
// committed development key), streams each wanted package to a temp file,
// checks sha256+size, and only then moves it into <dataDir>/kit/. The
// fetched manifest is dropped into kit/incoming/ so the next prepareKit
// scan re-verifies everything before the file becomes servable — fetched
// bytes are never trusted on arrival alone.
//
// Adoption is signature+hash gated, not version gated: a peer's older kit
// is still stored and reported (update decisions are M7c's acceptUpdate).
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const rm = require('./release-manifest.cjs');
const { KIT_FILES, loadTrustedKeys } = require('./kit.cjs');

// The committed development public key. Accepted (labelled) only outside a
// production server (next dev, desktop:dev, tests) or when a lab build sets
// DEMOS_ACCEPT_DEV_KITS=1 — never by an installed release (SECURITY.md).
const DEV_KEY_FILE = path.join(__dirname, 'dev-release.pub');

function acceptDevKits(env = process.env) {
  return env.DEMOS_ACCEPT_DEV_KITS === '1' || env.NODE_ENV !== 'production';
}

function trustedKeys(keysDir) {
  // Default: the install runtime's staged key set (DEMOS_RUNTIME_DIR is set
  // by server.cjs); fall back to this file's dir for plain `next dev`.
  if (!keysDir) {
    for (const candidate of [
      process.env.DEMOS_RELEASE_KEYS_DIR,
      process.env.DEMOS_RUNTIME_DIR && path.join(process.env.DEMOS_RUNTIME_DIR, 'release-keys'),
      path.join(__dirname, 'release-keys'),
    ]) {
      if (candidate && fs.existsSync(candidate)) { keysDir = candidate; break; }
    }
  }
  const keys = loadTrustedKeys(keysDir ?? path.join(__dirname, 'release-keys'));
  if (acceptDevKits() && fs.existsSync(DEV_KEY_FILE)) {
    try {
      const dev = rm.readPublicKeyFile(DEV_KEY_FILE);
      if (!keys.some((k) => k.publicKey === dev)) keys.push({ publicKey: dev, kind: 'development' });
    } catch { /* ignore a malformed dev key file */ }
  }
  return keys;
}

function validateOrigin(origin) {
  let url;
  try { url = new URL(origin); } catch { throw Object.assign(new Error('bad-origin'), { code: 'bad-origin' }); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.search || url.hash || url.pathname !== '/') {
    throw Object.assign(new Error('bad-origin'), { code: 'bad-origin' });
  }
  return url.origin;
}

// A second fetch from the same origin while one is running returns the same
// promise (a double-tap); fetches from different origins run on their own
// unique temp files.
const fetchInFlight = new Map();

function fetchKit(args) {
  const key = String(args?.origin);
  if (!fetchInFlight.has(key)) {
    fetchInFlight.set(key, runFetchKit(args).finally(() => { fetchInFlight.delete(key); }));
  }
  return fetchInFlight.get(key);
}

/**
 * Fetch + verify a peer's kit into `<dataDir>/kit/`.
 * Returns { ok, reason?, releaseId?, signer?, notice?, packages? } where
 * packages lists each attempted platform with its own ok/reason. Any
 * failure deletes the temp file and stores nothing for that package.
 */
async function runFetchKit({ origin, dataDir, keysDir, platforms, fetchImpl = fetch }) {
  const base = validateOrigin(origin);
  if (!dataDir) return { ok: false, reason: 'no-data-dir' };
  const keys = trustedKeys(keysDir);
  const kitDir = path.join(dataDir, 'kit');
  const incoming = path.join(kitDir, 'incoming');
  fs.mkdirSync(incoming, { recursive: true });

  const manifestUrl = `${base}/api/kit/manifest`;
  const fetchManifest = (url) => fetchImpl(url).catch((e) => ({ error: e }));
  let manifestRes = await fetchManifest(`${manifestUrl}?full=1`);
  if (manifestRes?.status === 404) manifestRes = await fetchManifest(manifestUrl);
  if (!manifestRes || manifestRes.error || !manifestRes.ok) {
    return { ok: false, reason: manifestRes && manifestRes.status === 404 ? 'no-kit' : 'manifest-unreachable' };
  }
  const verified = rm.verifyManifest(await manifestRes.text(), keys.map((k) => k.publicKey));
  if (!verified.ok) return { ok: false, reason: verified.reason };
  const signer = keys.find((k) => k.publicKey === verified.manifest.signature.publicKey)?.kind ?? 'unknown';

  const wanted = (platforms ?? rm.PLATFORMS).filter((p) => rm.PLATFORMS.includes(p));
  const results = [];
  let storedAny = false;
  for (const platform of wanted) {
    const entry = verified.manifest.packages.find((p) => p.platform === platform);
    if (!entry) { results.push({ platform, ok: false, reason: 'not-in-manifest' }); continue; }
    const tmp = path.join(kitDir, `.fetch-${platform}-${crypto.randomBytes(6).toString('hex')}.tmp`);
    try {
      const res = await fetchImpl(`${base}/api/kit/package?platform=${encodeURIComponent(platform)}`);
      if (!res.ok || !res.body) throw Object.assign(new Error('package-unreachable'), { code: 'package-unreachable' });
      // Stop as soon as the peer sends more than the signed manifest lists.
      let size = 0;
      const cap = new Transform({
        transform(chunk, _enc, cb) {
          size += chunk.length;
          if (size > entry.size) cb(Object.assign(new Error('size-mismatch'), { code: 'size-mismatch' }));
          else cb(null, chunk);
        },
      });
      await pipeline(res.body, cap, fs.createWriteStream(tmp));
      const check = rm.verifyPackageFile(entry, tmp);
      if (!check.ok) throw Object.assign(new Error(check.reason), { code: check.reason });
      fs.renameSync(tmp, path.join(kitDir, KIT_FILES[platform]));
      storedAny = true;
      results.push({ platform, ok: true, version: entry.version, sha256: entry.sha256, size: entry.size, file: KIT_FILES[platform] });
    } catch (e) {
      try { fs.rmSync(tmp, { force: true }); } catch { /* best effort */ }
      results.push({ platform, ok: false, reason: e.code === 'package-unreachable' ? 'package-unreachable' : (e.code || 'fetch-failed') });
    }
  }
  if (storedAny) {
    const writeManifest = (name, manifest) =>
      fs.writeFileSync(path.join(incoming, name), `${JSON.stringify(manifest, null, 2)}\n`);
    const packages = verified.manifest.packages;
    const mixed = packages.length > 1 && packages.some((p) => p.platform === 'linux-helper');
    const legacyPath = path.join(incoming, 'manifest.json');
    const fullPath = path.join(incoming, 'manifest-full.json');
    if (mixed) {
      const legacyRes = await fetchManifest(manifestUrl);
      const legacy = legacyRes?.ok
        ? rm.verifyManifest(await legacyRes.text().catch(() => ''), keys.map((k) => k.publicKey))
        : null;
      if (legacy?.ok && legacy.releaseId === verified.releaseId &&
          legacy.manifest.signature.publicKey === verified.manifest.signature.publicKey &&
          legacy.manifest.packages.every((p) => p.platform !== 'linux-helper' && packages.some((entry) =>
            entry.platform === p.platform && entry.version === p.version && entry.file === p.file &&
            entry.sha256 === p.sha256 && entry.size === p.size))) {
        writeManifest('manifest.json', legacy.manifest);
      } else {
        fs.rmSync(legacyPath, { force: true });
      }
      writeManifest('manifest-full.json', verified.manifest);
    } else {
      writeManifest('manifest.json', verified.manifest);
      fs.rmSync(fullPath, { force: true });
    }
  }
  return {
    ok: storedAny,
    ...(storedAny ? {} : { reason: results.find((r) => !r.ok)?.reason ?? 'no-packages' }),
    releaseId: verified.releaseId,
    signer,
    ...(signer === 'development' ? { notice: rm.DEV_SIGNATURE_NOTICE } : {}),
    packages: results,
  };
}

/**
 * Re-run the startup kit scan so freshly fetched files turn servable ONLY
 * through the same signature+digest verification path. server.cjs exports
 * DEMOS_RUNTIME_DIR (the install runtime dir holding kit/ + release-keys/);
 * in plain `next dev` it is unset and __dirname (this file's dir) is used.
 */
async function rescanKit(dataDir) {
  const { prepareKit } = require('./kit.cjs');
  return prepareKit({ runtimeDir: process.env.DEMOS_RUNTIME_DIR || __dirname, dataDir });
}

module.exports = { fetchKit, trustedKeys, acceptDevKits, validateOrigin, rescanKit };
