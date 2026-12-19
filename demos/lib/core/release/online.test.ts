/** @jest-environment node */
import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex } from '@noble/hashes/utils';
import { resolve } from 'path';
import {
  sha256Hex, signManifest, verifyManifest, RELEASE_PUBLIC_KEYS, DEV_RELEASE_PUBLIC_KEYS,
  type ReleaseManifest, type UnsignedManifest,
} from './manifest';
import { evaluateOnlineManifest, releaseDownloadUrl, UPDATE_MANIFEST_URL } from './online';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const twin = require(resolve(__dirname, '..', '..', '..', 'app', 'desktop', 'release-manifest.cjs'));

const winBytes = new Uint8Array(4096).fill(7);
const apkBytes = new Uint8Array(2048).fill(9);

function unsigned(releaseId = 'v0.2.0'): UnsignedManifest {
  return {
    manifestVersion: 1,
    releaseId,
    builtAt: '2026-12-05T00:00:00Z',
    packages: [
      { platform: 'windows-x64', version: '0.2.0', file: 'demOS-windows-x64-setup.exe', sha256: sha256Hex(winBytes), size: winBytes.length },
      { platform: 'android-apk', version: '0.2.0', file: 'demOS-android.apk', sha256: sha256Hex(apkBytes), size: apkBytes.length },
    ],
  };
}

const priv = bytesToHex(ed25519.utils.randomPrivateKey());
const pub = bytesToHex(ed25519.getPublicKey(priv));
const devPriv = bytesToHex(ed25519.utils.randomPrivateKey());
const devPub = bytesToHex(ed25519.getPublicKey(devPriv));

const signed = (m: UnsignedManifest = unsigned(), key = priv) => signManifest(m, key);

describe('online update evaluation (M7d)', () => {
  it('release-signed strictly newer → available with pinned URL', () => {
    const r = evaluateOnlineManifest(signed(), 'windows-x64', '0.1.0', [pub]);
    expect(r).toMatchObject({ available: true, version: '0.2.0', releaseId: 'v0.2.0', size: winBytes.length, sha256: sha256Hex(winBytes) });
    expect(r.available && r.url).toBe(
      'https://github.com/Worldsquaredev/demOS-releases/releases/download/v0.2.0/demOS-windows-x64-setup.exe');
  });

  it('equal or older versions are not available', () => {
    expect(evaluateOnlineManifest(signed(), 'windows-x64', '0.2.0', [pub])).toMatchObject({ available: false });
    expect(evaluateOnlineManifest(signed(), 'windows-x64', '0.3.0', [pub])).toMatchObject({ available: false });
  });

  it('rejects manifests signed by a non-release key', () => {
    const devSigned = signed(unsigned(), devPriv);
    expect(evaluateOnlineManifest(devSigned, 'windows-x64', '0.1.0', [pub])).toMatchObject({ available: false, reason: 'untrusted-key' });
  });

  it('rejects a tampered manifest', () => {
    const m = signed();
    m.packages[0].size += 1;
    expect(evaluateOnlineManifest(m, 'windows-x64', '0.1.0', [pub])).toMatchObject({ available: false, reason: 'bad-signature' });
  });

  it('missing platform entry → not available', () => {
    const m = unsigned();
    m.packages = m.packages.filter((p) => p.platform === 'android-apk');
    expect(evaluateOnlineManifest(signed(m), 'windows-x64', '0.1.0', [pub])).toMatchObject({ available: false, reason: 'no-entry' });
  });

  it('rejects a releaseId that is not a release tag', () => {
    for (const bad of ['dev-2026', '0.2.0', 'v0.2', 'v0.2.0x', 'V0.2.0']) {
      expect(evaluateOnlineManifest(signed(unsigned(bad)), 'windows-x64', '0.1.0', [pub])).toMatchObject({ available: false, reason: 'bad-release-id' });
    }
  });

  it('accepts prerelease tags in releaseId', () => {
    const r = evaluateOnlineManifest(signed(unsigned('v0.2.0-beta.1')), 'windows-x64', '0.1.0', [pub]);
    expect(r).toMatchObject({ available: true, releaseId: 'v0.2.0-beta.1' });
    expect(r.available && r.url).toContain('/v0.2.0-beta.1/');
  });

  it('defaults to the compiled release key set', () => {
    expect(RELEASE_PUBLIC_KEYS.length).toBeGreaterThan(0);
    expect(verifyManifest(signed(unsigned(), devPriv), RELEASE_PUBLIC_KEYS)).toMatchObject({ ok: false, reason: 'untrusted-key' });
  });

  it('the download URL is pinned to the manifest release, never "latest"', () => {
    const m = signed(unsigned('v1.0.0'));
    expect(releaseDownloadUrl(m, m.packages[0])).not.toContain('/latest/');
    expect(releaseDownloadUrl(m, m.packages[0])).toContain('/v1.0.0/');
    expect(UPDATE_MANIFEST_URL).toContain('/latest/download/demOS-manifest.json');
  });

  it('the Node twin agrees on every fixture and carries the same release keys', () => {
    expect(twin.RELEASE_PUBLIC_KEYS).toEqual([...RELEASE_PUBLIC_KEYS]);
    expect(twin.UPDATE_MANIFEST_URL).toBe(UPDATE_MANIFEST_URL);
    const fixtures: [ReleaseManifest | string, 'windows-x64' | 'android-apk', string][] = [
      [signed(), 'windows-x64', '0.1.0'],
      [signed(), 'windows-x64', '0.2.0'],
      [signed(), 'android-apk', '0.1.0'],
      [signed(unsigned('v0.2.0-beta.1')), 'android-apk', '0.1.0'],
      [signed(unsigned(), devPriv), 'windows-x64', '0.1.0'],
      [JSON.stringify(signed()), 'windows-x64', '0.1.0'],
      ['not json', 'windows-x64', '0.1.0'],
    ];
    for (const [m, platform, current] of fixtures) {
      const ts = evaluateOnlineManifest(m, platform, current, [pub]);
      const js = twin.evaluateOnlineManifest(m, platform, current, [pub]);
      expect(js).toEqual(ts);
    }
    expect(twin.releaseDownloadUrl(signed(), unsigned().packages[0])).toBe(
      releaseDownloadUrl(signed(), unsigned().packages[0]));
  });
});
