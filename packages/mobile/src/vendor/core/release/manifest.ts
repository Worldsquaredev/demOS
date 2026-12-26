/**
 * Release manifest (M7a, ADR 027/028): the signed description of a share
 * kit — which packages it carries, their versions, SHA-256 and size.
 * Shared between the desktop server and Android (vendored via
 * sync-vendor.cjs) — pure TS, no Node or DOM APIs.
 *
 * Signature: ed25519 over the canonical JSON (sorted keys, no whitespace)
 * of the manifest minus `signature`. Keys and signatures are lowercase hex.
 *
 * Trust: `RELEASE_PUBLIC_KEYS` holds the owner's permanent offline release
 * key (M7d). The development-only key is still accepted for LAN share kits
 * (labelled with `DEV_SIGNATURE_NOTICE`) but never for online update
 * manifests. A Node twin of the sign/verify/canonical rules
 * lives in demos/app/desktop/release-manifest.cjs; manifest.test.ts checks
 * that the two agree byte for byte.
 */
import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils';
import { canonicalJson } from '../identity/link';

export type Platform = 'windows-x64' | 'android-apk' | 'linux-helper';
export const PLATFORMS: readonly Platform[] = ['windows-x64', 'android-apk', 'linux-helper'];

export type PackageEntry = {
  platform: Platform;
  version: string;
  file: string;
  sha256: string;
  size: number;
};

export type ManifestSignature = { alg: 'ed25519'; publicKey: string; sig: string };

/**
 * Where the exact source of the packages is (AGPL-3.0 section 6(e)). Covered
 * by the signature. Optional: clients from 0.1.7 accept it, but 0.1.6 and
 * older reject any extra field, so release manifests must not carry it until
 * 0.1.7 is the oldest version in use (docs/legal/DEPENDENCY_LICENSE_AUDIT.md).
 */
export type SourceReference = {
  url: string;
  commit: string;
  archiveSha256: string;
  license: string;
};

export type UnsignedManifest = {
  manifestVersion: 1;
  releaseId: string;
  builtAt: string;
  packages: PackageEntry[];
  source?: SourceReference;
};

export type ReleaseManifest = UnsignedManifest & { signature: ManifestSignature };

/**
 * Permanent release keys (hex ed25519 public keys): the owner's offline
 * keypair (M7d) that signs demOS-manifest.json on GitHub Releases and may
 * also sign LAN share kits. The private half lives outside the repo, in
 * the steward's custody (GOVERNANCE.md). Never accept a
 * development key where online manifests are verified — see online.ts.
 */
export const RELEASE_PUBLIC_KEYS: readonly string[] = [
  '2b50671b28b1f73d7428bfa3937538d1ec7877b4ee44dfd196a19925c39e75d4',
];

/**
 * Development-only signing keys accepted by kit receivers until M9 —
 * the public half of `demos/app/desktop/dev-release.pub` (private half is
 * git-ignored). Always label kits signed by these with DEV_SIGNATURE_NOTICE.
 */
export const DEV_RELEASE_PUBLIC_KEYS: readonly string[] = [
  '75a3c98c25f05c104a27ba4e874b7afeaff3cbaaf62c0e08f91581753b32799c',
];

export const DEV_SIGNATURE_NOTICE = 'Development signature, release key pending (M9)';

export type SignerKind = 'release' | 'development' | 'unknown';

/** Classify a manifest signer. `devKeys` are the development keys the
 * caller has chosen to accept (e.g. the committed dev-release.pub). */
export function signerKind(publicKey: string, devKeys: Iterable<string> = []): SignerKind {
  const k = publicKey.toLowerCase();
  if (RELEASE_PUBLIC_KEYS.includes(k)) return 'release';
  for (const d of devKeys) if (d.toLowerCase() === k) return 'development';
  return 'unknown';
}

const HEX64 = /^[0-9a-f]{64}$/;
const HEX128 = /^[0-9a-f]{128}$/;
// Strict MAJOR.MINOR.PATCH, no leading zeros, no pre-release/build tags.
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
// A bare file name: no separators, no traversal, no leading dot.
const FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const HEX40 = /^[0-9a-f]{40}$/;
const HTTPS_URL = /^https:\/\/[^\s"<>\\]{1,500}$/;
const SPDX_EXPR = /^[A-Za-z0-9.+\- ()]{1,100}$/;
const MANIFEST_KEYS = ['manifestVersion', 'releaseId', 'builtAt', 'packages', 'signature'];

function sameKeys(o: Record<string, unknown>, keys: string[]): boolean {
  const got = Object.keys(o).sort();
  const want = [...keys].sort();
  return got.length === want.length && got.every((k, i) => k === want[i]);
}

export function isSemver(v: unknown): v is string {
  return typeof v === 'string' && SEMVER.test(v);
}

/** Strict: true only when `a` is greater than `b`. Equal is not newer. */
export function semverNewer(a: string, b: string): boolean {
  if (!isSemver(a) || !isSemver(b)) throw new Error('invalid-semver');
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i];
  }
  return false;
}

/** Downgrade / same-version guard for an offered update. */
export function acceptUpdate(
  offered: string,
  current: string,
): { ok: true } | { ok: false; reason: 'invalid-version' | 'not-newer' } {
  if (!isSemver(offered) || !isSemver(current)) return { ok: false, reason: 'invalid-version' };
  return semverNewer(offered, current) ? { ok: true } : { ok: false, reason: 'not-newer' };
}

/** Shape-check a parsed value; returns a reason string or null. */
export function manifestShapeError(m: unknown): string | null {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return 'not-an-object';
  const o = m as Record<string, unknown>;
  if (!sameKeys(o, 'source' in o ? [...MANIFEST_KEYS, 'source'] : MANIFEST_KEYS)) return 'unexpected-fields';
  if ('source' in o && sourceShapeError(o.source)) return 'bad-source';
  if (o.manifestVersion !== 1) return 'unsupported-manifest-version';
  if (typeof o.releaseId !== 'string' || !/^[A-Za-z0-9._-]{1,64}$/.test(o.releaseId)) return 'bad-release-id';
  if (typeof o.builtAt !== 'string' || !ISO.test(o.builtAt) || Number.isNaN(Date.parse(o.builtAt))) return 'bad-built-at';
  if (!Array.isArray(o.packages) || o.packages.length === 0 || o.packages.length > PLATFORMS.length) return 'bad-packages';
  const seenPlatform = new Set<string>();
  const seenFile = new Set<string>();
  for (const p of o.packages) {
    const err = packageShapeError(p);
    if (err) return err;
    const e = p as PackageEntry;
    if (seenPlatform.has(e.platform) || seenFile.has(e.file)) return 'duplicate-package';
    seenPlatform.add(e.platform);
    seenFile.add(e.file);
  }
  const s = o.signature as Record<string, unknown> | undefined;
  if (!s || typeof s !== 'object' || Array.isArray(s) || !sameKeys(s, ['alg', 'publicKey', 'sig'])) return 'bad-signature-field';
  if (s.alg !== 'ed25519') return 'unsupported-alg';
  if (typeof s.publicKey !== 'string' || !HEX64.test(s.publicKey)) return 'bad-public-key';
  if (typeof s.sig !== 'string' || !HEX128.test(s.sig)) return 'bad-sig';
  return null;
}

function sourceShapeError(v: unknown): string | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return 'bad-source';
  const s = v as Record<string, unknown>;
  if (!sameKeys(s, ['url', 'commit', 'archiveSha256', 'license'])) return 'bad-source';
  if (typeof s.url !== 'string' || !HTTPS_URL.test(s.url)) return 'bad-source';
  if (typeof s.commit !== 'string' || !HEX40.test(s.commit)) return 'bad-source';
  if (typeof s.archiveSha256 !== 'string' || !HEX64.test(s.archiveSha256)) return 'bad-source';
  if (typeof s.license !== 'string' || !SPDX_EXPR.test(s.license)) return 'bad-source';
  return null;
}

function packageShapeError(p: unknown): string | null {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'bad-package';
  const e = p as Record<string, unknown>;
  if (!sameKeys(e, ['platform', 'version', 'file', 'sha256', 'size'])) return 'bad-package';
  if (!PLATFORMS.includes(e.platform as Platform)) return 'bad-platform';
  if (!isSemver(e.version)) return 'bad-version';
  if (typeof e.file !== 'string' || !FILE.test(e.file) || e.file.includes('..')) return 'bad-file';
  if (typeof e.sha256 !== 'string' || !HEX64.test(e.sha256)) return 'bad-sha256';
  if (typeof e.size !== 'number' || !Number.isSafeInteger(e.size) || e.size < 0) return 'bad-size';
  return null;
}

/** The exact bytes the signature covers. */
export function manifestSigningBytes(m: UnsignedManifest | ReleaseManifest): Uint8Array {
  const { signature: _drop, ...rest } = m as ReleaseManifest;
  return utf8ToBytes(canonicalJson(rest));
}

/** Sign an unsigned manifest with a 32-byte hex ed25519 private key. */
export function signManifest(m: UnsignedManifest, privateKeyHex: string): ReleaseManifest {
  if (!HEX64.test(privateKeyHex)) throw new Error('bad-private-key');
  const priv = hexToBytes(privateKeyHex);
  const publicKey = bytesToHex(ed25519.getPublicKey(priv));
  const sig = bytesToHex(ed25519.sign(manifestSigningBytes(m), priv));
  const signed: ReleaseManifest = { ...m, signature: { alg: 'ed25519', publicKey, sig } };
  const err = manifestShapeError(signed);
  if (err) throw new Error(err);
  return signed;
}

export type VerifyResult =
  | { ok: true; releaseId: string; manifest: ReleaseManifest }
  | { ok: false; reason: string };

/**
 * Parse, shape-check and verify the signature. With `trustedKeys`, the
 * signer must also be in that set (an empty set trusts nobody).
 */
export function verifyManifest(json: string | unknown, trustedKeys?: Iterable<string>): VerifyResult {
  let m: unknown = json;
  if (typeof json === 'string') {
    try { m = JSON.parse(json); } catch { return { ok: false, reason: 'invalid-json' }; }
  }
  const shape = manifestShapeError(m);
  if (shape) return { ok: false, reason: shape };
  const manifest = m as ReleaseManifest;
  let valid = false;
  try {
    valid = ed25519.verify(
      hexToBytes(manifest.signature.sig),
      manifestSigningBytes(manifest),
      hexToBytes(manifest.signature.publicKey),
    );
  } catch {
    valid = false;
  }
  if (!valid) return { ok: false, reason: 'bad-signature' };
  if (trustedKeys !== undefined) {
    const set = new Set([...trustedKeys].map((k) => k.toLowerCase()));
    if (!set.has(manifest.signature.publicKey)) return { ok: false, reason: 'untrusted-key' };
  }
  return { ok: true, releaseId: manifest.releaseId, manifest };
}

export function sha256Hex(bytes: Uint8Array): string {
  return bytesToHex(sha256(bytes));
}

/** Check package bytes (or a precomputed digest + size) against an entry. */
export function verifyPackage(
  entry: PackageEntry,
  input: Uint8Array | { sha256: string; size: number },
): { ok: true } | { ok: false; reason: 'size-mismatch' | 'sha256-mismatch' } {
  const size = input instanceof Uint8Array ? input.length : input.size;
  if (size !== entry.size) return { ok: false, reason: 'size-mismatch' };
  const digest = input instanceof Uint8Array ? sha256Hex(input) : input.sha256.toLowerCase();
  if (digest !== entry.sha256) return { ok: false, reason: 'sha256-mismatch' };
  return { ok: true };
}

export function findPackage(m: ReleaseManifest, platform: Platform): PackageEntry | undefined {
  return m.packages.find((p) => p.platform === platform);
}
