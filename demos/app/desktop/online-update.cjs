'use strict';
// Online update check + verified download (M7d, GitHub Releases).
//
// checkOnlineUpdate fetches the signed manifest from the fixed "latest"
// URL with a bounded timeout and evaluates it with the release-key-only
// rules in release-manifest.cjs — dev-signed or unknown-key manifests are
// rejected online even though LAN kits accept the dev key.
//
// downloadOnlineUpdate streams the pinned release asset to
// <dataDir>/kit/online/<file> while hashing it, then checks size + SHA-256
// against the manifest entry — a mismatch deletes the file. Callers then
// spawn the installer via kit-update.cjs's spawnInstaller (update mode, no /S) and exit.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const rm = require('./release-manifest.cjs');
const { currentVersion } = require('./app-version.cjs');

const ONLINE_TIMEOUT_MS = 10000;
const THIS_PLATFORM = 'windows-x64';

/**
 * Fetch + evaluate the online manifest for this platform.
 * Returns { current, available, detail?, error?, checkedAt }:
 *  - available: the evaluated update object or null.
 *  - detail: the evaluator's rejection reason (e.g. 'untrusted-key',
 *    'not-newer') — kept separate from `error` so "no update found" never
 *    looks like a failure.
 *  - error: only for transport failures (unreachable, http-5xx, timeout).
 */
async function checkOnlineUpdate({
  platform = THIS_PLATFORM,
  current = currentVersion(),
  fetchImpl = fetch,
  timeoutMs = ONLINE_TIMEOUT_MS,
  url = rm.UPDATE_MANIFEST_URL,
  // Test seam — production always uses the release keys.
  trustedKeys = undefined,
} = {}) {
  const checkedAt = () => new Date().toISOString();
  let res;
  try {
    res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs), redirect: 'follow' });
  } catch {
    return { current, available: null, error: 'unreachable', checkedAt: checkedAt() };
  }
  if (res.status === 404) return { current, available: null, detail: 'no-manifest', checkedAt: checkedAt() };
  if (!res.ok) return { current, available: null, error: `http-${res.status}`, checkedAt: checkedAt() };
  let text;
  try {
    text = await res.text();
  } catch {
    return { current, available: null, error: 'unreachable', checkedAt: checkedAt() };
  }
  const result = rm.evaluateOnlineManifest(text, platform, current ?? '', trustedKeys);
  if (!result.available) {
    return { current, available: null, detail: result.reason, checkedAt: checkedAt() };
  }
  const { reason: _drop, ...offer } = result;
  return { current, available: offer, checkedAt: checkedAt() };
}

function fileNameOf(offer) {
  const name = new URL(offer.url).pathname.split('/').pop() ?? '';
  if (!name || name.includes('..') || name.includes('/') || name.includes('\\')) {
    throw new Error('bad-file-name');
  }
  return name;
}

/**
 * Stream `offer.url` to <dataDir>/kit/online/<file> while hashing, verify
 * size + sha256 against the manifest entry, delete on any mismatch.
 * No total timeout: the AbortController fires only after `stallMs`
 * without a chunk, so a slow-but-moving 200 MB download is fine.
 * Returns { ok, file?, reason? }.
 */
async function downloadOnlineUpdate({ dataDir, offer, fetchImpl = fetch, stallMs = 60000 }) {
  if (typeof dataDir !== 'string' || !dataDir) return { ok: false, reason: 'no-data-dir' };
  const name = fileNameOf(offer);
  const dir = path.join(dataDir, 'kit', 'online');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  // The scheduler and an Install press can download the same offer
  // concurrently — stream to a private temp and rename onto the final
  // path only after the hash checks out, so a partial file never lands
  // on the final name.
  const tmp = `${file}.part-${crypto.randomBytes(6).toString('hex')}`;
  const ac = new AbortController();
  let stalled = false;
  let timer = setTimeout(() => { stalled = true; ac.abort(); }, stallMs);
  const arm = () => { clearTimeout(timer); timer = setTimeout(() => { stalled = true; ac.abort(); }, stallMs); };
  let res;
  try {
    res = await fetchImpl(offer.url, { signal: ac.signal, redirect: 'follow' });
  } catch {
    clearTimeout(timer);
    return { ok: false, reason: 'unreachable' };
  }
  if (!res.ok || !res.body) { clearTimeout(timer); return { ok: false, reason: `http-${res.status}` }; }
  const hash = crypto.createHash('sha256');
  let size = 0;
  try {
    const tap = new (require('node:stream').Transform)({
      transform(chunk, _enc, cb) {
        arm();
        hash.update(chunk);
        size += chunk.length;
        cb(size > offer.size ? new Error('size-mismatch') : null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(res.body), tap, fs.createWriteStream(tmp));
  } catch {
    fs.rmSync(tmp, { force: true });
    return { ok: false, reason: size > offer.size ? 'size-mismatch' : stalled ? 'stalled' : 'download-failed' };
  } finally {
    clearTimeout(timer);
  }
  if (size !== offer.size) {
    fs.rmSync(tmp, { force: true });
    return { ok: false, reason: 'size-mismatch' };
  }
  if (hash.digest('hex') !== offer.sha256) {
    fs.rmSync(tmp, { force: true });
    return { ok: false, reason: 'sha256-mismatch' };
  }
  fs.renameSync(tmp, file);
  return { ok: true, file };
}

module.exports = { checkOnlineUpdate, downloadOnlineUpdate, ONLINE_TIMEOUT_MS, THIS_PLATFORM };
