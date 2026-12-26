// Node twin of demos/lib/core/release/manifest.ts (M7a, ADR 027/028) for
// the desktop server and the release-kit CLI, which run as plain Node
// without a TS toolchain. Uses node:crypto only. The rules here (canonical
// JSON, shape checks, ed25519 over the manifest minus `signature`) must
// match the TS core exactly; demos/lib/core/release/manifest.test.ts
// cross-checks both implementations on the same fixtures.
'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');

const PLATFORMS = ['windows-x64', 'android-apk', 'linux-helper'];
const DEV_SIGNATURE_NOTICE = 'Development signature, release key pending (M9)';
// Twin of RELEASE_PUBLIC_KEYS in demos/lib/core/release/manifest.ts —
// the owner's permanent offline release key (M7d). Kept identical by
// manifest.test.ts / online.test.ts.
const RELEASE_PUBLIC_KEYS = [
  '2b50671b28b1f73d7428bfa3937538d1ec7877b4ee44dfd196a19925c39e75d4',
];
// Twin of DEV_RELEASE_PUBLIC_KEYS in demos/lib/core/release/manifest.ts —
// the public half of the committed dev-release.pub (private half is
// git-ignored). Accepted for LAN share kits only, always labelled.
const DEV_RELEASE_PUBLIC_KEYS = [
  '75a3c98c25f05c104a27ba4e874b7afeaff3cbaaf62c0e08f91581753b32799c',
];
const HEX64 = /^[0-9a-f]{64}$/;
const HEX128 = /^[0-9a-f]{128}$/;
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const HEX40 = /^[0-9a-f]{40}$/;
const HTTPS_URL = /^https:\/\/[^\s"<>\\]{1,500}$/;
const SPDX_EXPR = /^[A-Za-z0-9.+\- ()]{1,100}$/;
const MANIFEST_KEYS = ['manifestVersion', 'releaseId', 'builtAt', 'packages', 'signature'];
const PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');
const SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

function canonicalJson(value) {
  if (value === undefined || typeof value === 'function' || typeof value === 'symbol') return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`);
  return `{${entries.join(',')}}`;
}

function sameKeys(o, keys) {
  const got = Object.keys(o).sort();
  const want = [...keys].sort();
  return got.length === want.length && got.every((k, i) => k === want[i]);
}

const isSemver = (v) => typeof v === 'string' && SEMVER.test(v);

function semverNewer(a, b) {
  if (!isSemver(a) || !isSemver(b)) throw new Error('invalid-semver');
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] > pb[i];
  return false;
}

/** Downgrade / same-version guard for an offered update (ADR 028). */
function acceptUpdate(offered, current) {
  if (!isSemver(offered) || !isSemver(current)) return { ok: false, reason: 'invalid-version' };
  return semverNewer(offered, current) ? { ok: true } : { ok: false, reason: 'not-newer' };
}

// Optional signed source reference (AGPL 6(e)) — twin of sourceShapeError in
// the TS core. Must not be emitted until 0.1.7 is the oldest client in use.
function sourceShapeError(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return 'bad-source';
  if (!sameKeys(s, ['url', 'commit', 'archiveSha256', 'license'])) return 'bad-source';
  if (typeof s.url !== 'string' || !HTTPS_URL.test(s.url)) return 'bad-source';
  if (typeof s.commit !== 'string' || !HEX40.test(s.commit)) return 'bad-source';
  if (typeof s.archiveSha256 !== 'string' || !HEX64.test(s.archiveSha256)) return 'bad-source';
  if (typeof s.license !== 'string' || !SPDX_EXPR.test(s.license)) return 'bad-source';
  return null;
}

function packageShapeError(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'bad-package';
  if (!sameKeys(p, ['platform', 'version', 'file', 'sha256', 'size'])) return 'bad-package';
  if (!PLATFORMS.includes(p.platform)) return 'bad-platform';
  if (!isSemver(p.version)) return 'bad-version';
  if (typeof p.file !== 'string' || !FILE.test(p.file) || p.file.includes('..')) return 'bad-file';
  if (typeof p.sha256 !== 'string' || !HEX64.test(p.sha256)) return 'bad-sha256';
  if (typeof p.size !== 'number' || !Number.isSafeInteger(p.size) || p.size < 0) return 'bad-size';
  return null;
}

function manifestShapeError(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return 'not-an-object';
  if (!sameKeys(m, 'source' in m ? [...MANIFEST_KEYS, 'source'] : MANIFEST_KEYS)) return 'unexpected-fields';
  if ('source' in m && sourceShapeError(m.source)) return 'bad-source';
  if (m.manifestVersion !== 1) return 'unsupported-manifest-version';
  if (typeof m.releaseId !== 'string' || !/^[A-Za-z0-9._-]{1,64}$/.test(m.releaseId)) return 'bad-release-id';
  if (typeof m.builtAt !== 'string' || !ISO.test(m.builtAt) || Number.isNaN(Date.parse(m.builtAt))) return 'bad-built-at';
  if (!Array.isArray(m.packages) || m.packages.length === 0 || m.packages.length > PLATFORMS.length) return 'bad-packages';
  const seenPlatform = new Set();
  const seenFile = new Set();
  for (const p of m.packages) {
    const err = packageShapeError(p);
    if (err) return err;
    if (seenPlatform.has(p.platform) || seenFile.has(p.file)) return 'duplicate-package';
    seenPlatform.add(p.platform);
    seenFile.add(p.file);
  }
  const s = m.signature;
  if (!s || typeof s !== 'object' || Array.isArray(s) || !sameKeys(s, ['alg', 'publicKey', 'sig'])) return 'bad-signature-field';
  if (s.alg !== 'ed25519') return 'unsupported-alg';
  if (typeof s.publicKey !== 'string' || !HEX64.test(s.publicKey)) return 'bad-public-key';
  if (typeof s.sig !== 'string' || !HEX128.test(s.sig)) return 'bad-sig';
  return null;
}

function signingBytes(m) {
  const { signature: _drop, ...rest } = m;
  return Buffer.from(canonicalJson(rest), 'utf8');
}

function privateKeyObject(hex) {
  if (!HEX64.test(hex)) throw new Error('bad-private-key');
  return crypto.createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, Buffer.from(hex, 'hex')]), format: 'der', type: 'pkcs8' });
}

function publicKeyObject(hex) {
  return crypto.createPublicKey({ key: Buffer.concat([SPKI_PREFIX, Buffer.from(hex, 'hex')]), format: 'der', type: 'spki' });
}

function publicKeyHex(privateHex) {
  const der = crypto.createPublicKey(privateKeyObject(privateHex)).export({ format: 'der', type: 'spki' });
  return Buffer.from(der).subarray(SPKI_PREFIX.length).toString('hex');
}

/** Fresh ed25519 keypair as lowercase hex (32-byte seed, 32-byte public). */
function generateKeyPair() {
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  const der = privateKey.export({ format: 'der', type: 'pkcs8' });
  const priv = Buffer.from(der).subarray(PKCS8_PREFIX.length).toString('hex');
  return { privateKey: priv, publicKey: publicKeyHex(priv) };
}

function signManifest(unsigned, privateHex) {
  const { signature: _drop, ...rest } = unsigned;
  const sig = crypto.sign(null, signingBytes(rest), privateKeyObject(privateHex)).toString('hex');
  const signed = { ...rest, signature: { alg: 'ed25519', publicKey: publicKeyHex(privateHex), sig } };
  const err = manifestShapeError(signed);
  if (err) throw new Error(err);
  return signed;
}

function verifyManifest(json, trustedKeys) {
  let m = json;
  if (typeof json === 'string') {
    try { m = JSON.parse(json); } catch { return { ok: false, reason: 'invalid-json' }; }
  }
  const shape = manifestShapeError(m);
  if (shape) return { ok: false, reason: shape };
  let valid = false;
  try {
    valid = crypto.verify(null, signingBytes(m), publicKeyObject(m.signature.publicKey), Buffer.from(m.signature.sig, 'hex'));
  } catch {
    valid = false;
  }
  if (!valid) return { ok: false, reason: 'bad-signature' };
  if (trustedKeys !== undefined) {
    const set = new Set([...trustedKeys].map((k) => k.toLowerCase()));
    if (!set.has(m.signature.publicKey)) return { ok: false, reason: 'untrusted-key' };
  }
  return { ok: true, releaseId: m.releaseId, manifest: m };
}

/** Streaming SHA-256 + size of a file (installers are ~40-60 MB). */
function hashFile(file) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.allocUnsafe(1 << 20);
  let size = 0;
  try {
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (n === 0) break;
      hash.update(buf.subarray(0, n));
      size += n;
    }
  } finally {
    fs.closeSync(fd);
  }
  return { sha256: hash.digest('hex'), size };
}

function verifyPackageFile(entry, file) {
  const { sha256, size } = hashFile(file);
  if (size !== entry.size) return { ok: false, reason: 'size-mismatch' };
  if (sha256 !== entry.sha256) return { ok: false, reason: 'sha256-mismatch' };
  return { ok: true };
}

/** Same { sha256, size } as hashFile without holding the event loop —
 *  a ~227 MB installer sync-read would stall the local server. */
function hashFileAsync(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    let size = 0;
    fs.createReadStream(file)
      .on('data', (chunk) => { hash.update(chunk); size += chunk.length; })
      .on('error', reject)
      .on('end', () => resolve({ sha256: hash.digest('hex'), size }));
  });
}

/* ---- Online-update twins of demos/lib/core/release/online.ts (M7d) ---- */

const UPDATE_MANIFEST_URL =
  'https://github.com/Worldsquaredev/demOS-releases/releases/latest/download/demOS-manifest.json';
const RELEASE_DOWNLOAD_BASE =
  'https://github.com/Worldsquaredev/demOS-releases/releases/download';
const RELEASE_ID = /^v\d+\.\d+\.\d+(-[a-z0-9.]+)?$/;

function releaseDownloadUrl(m, entry) {
  return `${RELEASE_DOWNLOAD_BASE}/${encodeURIComponent(m.releaseId)}/${entry.file}`;
}

/**
 * Verify a fetched online manifest — RELEASE_PUBLIC_KEYS only (dev-signed
 * manifests are never trusted online) — then the same strictly-newer gate
 * as peer updates. {available:false,reason} covers every rejection.
 */
function evaluateOnlineManifest(json, platform, currentVersion, trustedKeys = RELEASE_PUBLIC_KEYS) {
  const verified = verifyManifest(json, trustedKeys);
  if (!verified.ok) return { available: false, reason: verified.reason };
  const m = verified.manifest;
  if (!RELEASE_ID.test(m.releaseId)) return { available: false, reason: 'bad-release-id' };
  const entry = m.packages.find((p) => p.platform === platform);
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

/** Read a key file written by `release-kit.mjs gen-key`. */
function readKeyFile(file) {
  const k = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (k.alg !== 'ed25519' || !HEX64.test(k.privateKey)) throw new Error('bad-key-file');
  if (publicKeyHex(k.privateKey) !== k.publicKey) throw new Error('key-file-public-key-mismatch');
  return k;
}

/** Classify a manifest signer — twin of signerKind in the TS core.
 * `devKeys` are the development keys the caller has chosen to accept. */
function signerKind(publicKey, devKeys = []) {
  const k = String(publicKey).toLowerCase();
  if (RELEASE_PUBLIC_KEYS.includes(k)) return 'release';
  for (const d of devKeys) if (d.toLowerCase() === k) return 'development';
  return 'unknown';
}

/** Human label for a kit's signer — one line, shared by the CLI scripts. */
function signerNotice(publicKey, devKeys = []) {
  const kind = signerKind(publicKey, devKeys);
  if (kind === 'release') return `Release signature (permanent key ${publicKey.slice(0, 12)}…)`;
  if (kind === 'development') return 'Development signature (LAN kits only)';
  return 'Unknown key';
}

/** Read a .pub file: first 64-hex token on a non-comment line. */
function readPublicKeyFile(file) {
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    if (HEX64.test(t)) return t;
  }
  throw new Error('bad-public-key-file');
}

module.exports = {
  PLATFORMS,
  DEV_SIGNATURE_NOTICE,
  RELEASE_PUBLIC_KEYS,
  DEV_RELEASE_PUBLIC_KEYS,
  signerKind,
  signerNotice,
  UPDATE_MANIFEST_URL,
  releaseDownloadUrl,
  evaluateOnlineManifest,
  canonicalJson,
  isSemver,
  semverNewer,
  acceptUpdate,
  manifestShapeError,
  signingBytes,
  generateKeyPair,
  publicKeyHex,
  signManifest,
  verifyManifest,
  hashFile,
  hashFileAsync,
  verifyPackageFile,
  readKeyFile,
  readPublicKeyFile,
};
