/** @jest-environment node */
import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex } from '@noble/hashes/utils';
import { resolve } from 'path';
import {
  acceptUpdate, manifestShapeError, semverNewer, sha256Hex, signManifest, signerKind,
  verifyManifest, verifyPackage, DEV_SIGNATURE_NOTICE, RELEASE_PUBLIC_KEYS, DEV_RELEASE_PUBLIC_KEYS,
  type ReleaseManifest, type UnsignedManifest,
} from './manifest';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const twin = require(resolve(__dirname, '..', '..', '..', 'app', 'desktop', 'release-manifest.cjs'));

const winBytes = new Uint8Array(4096).fill(7);
const apkBytes = new Uint8Array(2048).fill(9);

function unsigned(): UnsignedManifest {
  return {
    manifestVersion: 1,
    releaseId: 'test-1',
    builtAt: '2026-11-12T00:00:00Z',
    packages: [
      { platform: 'windows-x64', version: '0.2.0', file: 'demos-windows-setup.exe', sha256: sha256Hex(winBytes), size: winBytes.length },
      { platform: 'android-apk', version: '0.2.0', file: 'demos-android.apk', sha256: sha256Hex(apkBytes), size: apkBytes.length },
    ],
  };
}

const priv = bytesToHex(ed25519.utils.randomPrivateKey());
const pub = bytesToHex(ed25519.getPublicKey(priv));
const clone = (m: ReleaseManifest): ReleaseManifest => JSON.parse(JSON.stringify(m));

describe('release manifest (M7a)', () => {
  it('sign → verify roundtrip, through JSON text too', () => {
    const m = signManifest(unsigned(), priv);
    expect(m.signature.publicKey).toBe(pub);
    expect(verifyManifest(m)).toMatchObject({ ok: true, releaseId: 'test-1' });
    expect(verifyManifest(JSON.stringify(m, null, 2), [pub])).toMatchObject({ ok: true });
  });

  it('accepts a helper-only bootstrapping kit in the Node and shared validators', () => {
    const u = unsigned();
    u.packages = [{ platform: 'linux-helper', version: '0.2.0', file: 'demos-linux-helper.tar.gz', sha256: sha256Hex(winBytes), size: winBytes.length }];
    const signed = signManifest(u, priv);
    expect(verifyManifest(signed, [pub]).ok).toBe(true);
    expect(twin.verifyManifest(signed, [pub]).ok).toBe(true);
  });

  it('signature is independent of key order and whitespace (canonical JSON)', () => {
    const m = signManifest(unsigned(), priv);
    const reordered = { signature: m.signature, packages: m.packages.map((p) => ({ size: p.size, sha256: p.sha256, file: p.file, version: p.version, platform: p.platform })), builtAt: m.builtAt, releaseId: m.releaseId, manifestVersion: 1 };
    expect(verifyManifest(reordered).ok).toBe(true);
  });

  it('rejects any tampered field', () => {
    const m = signManifest(unsigned(), priv);
    const mutations: ((x: ReleaseManifest) => void)[] = [
      (x) => { x.packages[0].sha256 = sha256Hex(apkBytes); },
      (x) => { x.packages[1].size += 1; },
      (x) => { x.packages[0].version = '9.9.9'; },
      (x) => { x.packages[1].file = 'evil.apk'; },
      (x) => { x.releaseId = 'test-2'; },
      (x) => { x.builtAt = '2027-01-01T00:00:00Z'; },
      (x) => { x.packages.pop(); },
    ];
    for (const mutate of mutations) {
      const t = clone(m);
      mutate(t);
      expect(verifyManifest(t)).toEqual({ ok: false, reason: 'bad-signature' });
    }
  });

  it('rejects bad signatures, swapped keys and malformed keys', () => {
    const m = signManifest(unsigned(), priv);
    const flipped = clone(m);
    flipped.signature.sig = (flipped.signature.sig[0] === '0' ? '1' : '0') + flipped.signature.sig.slice(1);
    expect(verifyManifest(flipped).ok).toBe(false);
    const otherPub = bytesToHex(ed25519.getPublicKey(ed25519.utils.randomPrivateKey()));
    const swapped = clone(m);
    swapped.signature.publicKey = otherPub;
    expect(verifyManifest(swapped)).toEqual({ ok: false, reason: 'bad-signature' });
    const shortKey = clone(m);
    shortKey.signature.publicKey = 'abcd';
    expect(verifyManifest(shortKey)).toEqual({ ok: false, reason: 'bad-public-key' });
    const alg = clone(m) as unknown as { signature: { alg: string } };
    alg.signature.alg = 'rsa';
    expect(verifyManifest(alg)).toEqual({ ok: false, reason: 'unsupported-alg' });
    expect(() => signManifest(unsigned(), 'zz')).toThrow('bad-private-key');
    expect(verifyManifest('{not json')).toEqual({ ok: false, reason: 'invalid-json' });
  });

  it('rejects an unknown signer when trusted keys are given (empty set trusts nobody)', () => {
    const m = signManifest(unsigned(), priv);
    const other = bytesToHex(ed25519.getPublicKey(ed25519.utils.randomPrivateKey()));
    expect(verifyManifest(m, [other])).toEqual({ ok: false, reason: 'untrusted-key' });
    expect(verifyManifest(m, [])).toEqual({ ok: false, reason: 'untrusted-key' });
    expect(verifyManifest(m, [pub.toUpperCase()]).ok).toBe(true);
  });

  it('shape-checks file names, versions, duplicates and extra fields', () => {
    const base = signManifest(unsigned(), priv);
    const cases: [(x: Record<string, any>) => void, string][] = [
      [(x) => { x.packages[0].file = '../setup.exe'; }, 'bad-file'],
      [(x) => { x.packages[0].file = 'a/b.exe'; }, 'bad-file'],
      [(x) => { x.packages[0].version = '1.0.0-beta'; }, 'bad-version'],
      [(x) => { x.packages[0].version = '01.0.0'; }, 'bad-version'],
      [(x) => { x.packages[1].platform = 'windows-x64'; }, 'duplicate-package'],
      [(x) => { x.packages[0].platform = 'ios'; }, 'bad-platform'],
      [(x) => { x.packages[0].size = -1; }, 'bad-size'],
      [(x) => { x.packages[0].sha256 = 'AB'; }, 'bad-sha256'],
      [(x) => { x.extra = 1; }, 'unexpected-fields'],
      [(x) => { x.packages[0].url = 'http://x'; }, 'bad-package'],
      [(x) => { x.manifestVersion = 2; }, 'unsupported-manifest-version'],
      [(x) => { x.packages = []; }, 'bad-packages'],
    ];
    for (const [mutate, reason] of cases) {
      const t = clone(base) as unknown as Record<string, any>;
      mutate(t);
      expect(manifestShapeError(t)).toBe(reason);
    }
  });

  it('accepts an optional signed source reference and checks its shape (AGPL 6(e))', () => {
    const source = {
      url: 'https://github.com/Worldsquaredev/demOS/tree/v0.2.0',
      commit: 'a'.repeat(40),
      archiveSha256: 'b'.repeat(64),
      license: 'AGPL-3.0-or-later',
    };
    const signed = signManifest({ ...unsigned(), source }, priv);
    expect(verifyManifest(JSON.stringify(signed), [pub]).ok).toBe(true);
    // The source reference is covered by the signature.
    expect(verifyManifest({ ...clone(signed), source: { ...source, url: 'https://evil.example/x' } }).ok).toBe(false);
    // Manifests without it stay valid (every manifest published so far).
    expect(verifyManifest(signManifest(unsigned(), priv), [pub]).ok).toBe(true);
    const bad: unknown[] = [
      { ...source, url: 'http://insecure.example' },
      { ...source, commit: 'abc' },
      { ...source, archiveSha256: 'B'.repeat(64) },
      { ...source, license: '<script>' },
      { ...source, extra: 1 },
      { url: source.url },
      null,
    ];
    for (const s of bad) {
      const t = clone(signed) as unknown as Record<string, unknown>;
      t.source = s;
      expect(manifestShapeError(t)).toBe('bad-source');
      expect(twin.verifyManifest(t).reason).toBe('bad-source');
    }
    // Byte-for-byte agreement with the Node twin, source included.
    expect(twin.signManifest({ ...unsigned(), source }, priv)).toEqual(signed);
  });

  it('semverNewer is strict: downgrade and equal are refused', () => {
    expect(semverNewer('0.2.0', '0.1.9')).toBe(true);
    expect(semverNewer('1.0.0', '0.99.99')).toBe(true);
    expect(semverNewer('0.10.0', '0.9.0')).toBe(true);
    expect(semverNewer('0.1.0', '0.1.0')).toBe(false);
    expect(semverNewer('0.1.0', '0.2.0')).toBe(false);
    expect(acceptUpdate('0.1.0', '0.2.0')).toEqual({ ok: false, reason: 'not-newer' });
    expect(acceptUpdate('0.2.0', '0.2.0')).toEqual({ ok: false, reason: 'not-newer' });
    expect(acceptUpdate('0.2.1', '0.2.0')).toEqual({ ok: true });
    expect(acceptUpdate('0.3.0-rc.1', '0.2.0')).toEqual({ ok: false, reason: 'invalid-version' });
    expect(() => semverNewer('v1.0.0', '0.1.0')).toThrow('invalid-semver');
  });

  it('verifyPackage checks sha256 and size, from bytes or a digest', () => {
    const m = signManifest(unsigned(), priv);
    const [win, apk] = m.packages;
    expect(verifyPackage(win, winBytes)).toEqual({ ok: true });
    expect(verifyPackage(apk, { sha256: sha256Hex(apkBytes).toUpperCase(), size: apkBytes.length })).toEqual({ ok: true });
    const tampered = winBytes.slice();
    tampered[10] = 0;
    expect(verifyPackage(win, tampered)).toEqual({ ok: false, reason: 'sha256-mismatch' });
    expect(verifyPackage(win, winBytes.slice(1))).toEqual({ ok: false, reason: 'size-mismatch' });
  });

  it('carries the permanent release key and still labels the dev key as development', () => {
    // The permanent offline key (M7d) is compiled in — its hex is also in
    // the steward's manifest-release.pub (kept outside the repository).
    expect(RELEASE_PUBLIC_KEYS).toEqual([expect.stringMatching(/^[0-9a-f]{64}$/)]);
    // DEV_RELEASE_PUBLIC_KEYS must match the committed dev-release.pub —
    // receivers (desktop kit-fetch, mobile kit.ts) still accept it for
    // LAN share kits, labelled; online manifests reject it (online.ts).
    const pubFile: string = require('fs').readFileSync(
      resolve(__dirname, '..', '..', '..', 'app', 'desktop', 'dev-release.pub'), 'utf8');
    expect(DEV_RELEASE_PUBLIC_KEYS).toEqual([pubFile.match(/[0-9a-f]{64}/)![0]]);
    // The committed release.pub must be the compiled permanent key — W1 kit
    // staging (stage-kit.cjs) and installed receivers build trust from
    // desktop/*.pub, so drift here would silently untrust release kits.
    const releasePubFile = resolve(__dirname, '..', '..', '..', 'app', 'desktop', 'release.pub');
    const releasePubText: string = require('fs').readFileSync(releasePubFile, 'utf8');
    expect(releasePubText.match(/[0-9a-f]{64}/)![0]).toBe(RELEASE_PUBLIC_KEYS[0]);
    expect(twin.readPublicKeyFile(releasePubFile)).toBe(twin.RELEASE_PUBLIC_KEYS[0]);
    expect(signerKind(pub, [pub])).toBe('development');
    expect(signerKind(pub)).toBe('unknown');
    expect(DEV_SIGNATURE_NOTICE).toMatch(/release key pending \(M9\)/);
  });

  it('agrees byte for byte with the Node twin (desktop/release-manifest.cjs)', () => {
    const tsSigned = signManifest(unsigned(), priv);
    const nodeSigned = twin.signManifest(unsigned(), priv);
    // ed25519 is deterministic: identical keys, bytes and signatures.
    expect(nodeSigned).toEqual(tsSigned);
    expect(twin.canonicalJson(tsSigned)).toBe(twin.canonicalJson(nodeSigned));
    expect(twin.verifyManifest(JSON.stringify(tsSigned), [pub]).ok).toBe(true);
    const kp = twin.generateKeyPair();
    const fromNode = twin.signManifest(unsigned(), kp.privateKey);
    expect(verifyManifest(fromNode, [kp.publicKey]).ok).toBe(true);
    // Same verdicts on tampered and malformed input.
    const variants: unknown[] = [
      { ...clone(tsSigned), releaseId: 'x' },
      { ...clone(tsSigned), extra: true },
      { ...clone(tsSigned), packages: [{ ...tsSigned.packages[0], file: '../a' }] },
      'nope',
    ];
    for (const v of variants) {
      const a = verifyManifest(v as never);
      const b = twin.verifyManifest(v);
      expect(b.ok).toBe(a.ok);
      if (!a.ok) expect(b.reason).toBe(a.reason);
    }
    expect(twin.semverNewer('0.2.0', '0.2.0')).toBe(false);
    // acceptUpdate parity (M7c): same verdicts on both implementations.
    expect(twin.acceptUpdate('0.2.1', '0.2.0')).toEqual({ ok: true });
    expect(twin.acceptUpdate('0.2.0', '0.2.0')).toEqual({ ok: false, reason: 'not-newer' });
    expect(twin.acceptUpdate('0.3.0-rc.1', '0.2.0')).toEqual({ ok: false, reason: 'invalid-version' });
  });
});
