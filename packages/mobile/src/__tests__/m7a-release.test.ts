/**
 * M7a on Android: the vendored release-manifest core verifies kits exactly
 * like the desktop (ed25519 via noble, pure JS — no WebCrypto under Hermes),
 * refuses downgrades, and the Notices screen text is the generated file.
 */
import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex } from '@noble/hashes/utils';
import {
  acceptUpdate, sha256Hex, signManifest, verifyManifest, verifyPackage, DEV_SIGNATURE_NOTICE,
} from '../vendor/core/release';
import { NOTICE_TEXT } from '../notices.generated';

describe('M7a vendored release manifest', () => {
  const priv = bytesToHex(ed25519.utils.randomPrivateKey());
  const pub = bytesToHex(ed25519.getPublicKey(priv));
  const installer = new Uint8Array(1000).fill(5);
  const manifest = signManifest({
    manifestVersion: 1,
    releaseId: 'apk-kit-1',
    builtAt: '2026-11-12T00:00:00Z',
    packages: [{ platform: 'windows-x64', version: '0.2.0', file: 'demos-windows-setup.exe', sha256: sha256Hex(installer), size: installer.length }],
  }, priv);

  it('verifies a signed APK-side kit and rejects tamper / unknown signer', () => {
    expect(verifyManifest(JSON.stringify(manifest), [pub]).ok).toBe(true);
    expect(verifyManifest({ ...manifest, releaseId: 'other' }).ok).toBe(false);
    const other = bytesToHex(ed25519.getPublicKey(ed25519.utils.randomPrivateKey()));
    expect(verifyManifest(manifest, [other])).toEqual({ ok: false, reason: 'untrusted-key' });
    expect(verifyPackage(manifest.packages[0], installer)).toEqual({ ok: true });
    expect(verifyPackage(manifest.packages[0], installer.slice(1)).ok).toBe(false);
  });

  it('refuses downgrades and same-version offers', () => {
    expect(acceptUpdate('0.1.0', '0.2.0').ok).toBe(false);
    expect(acceptUpdate('0.2.0', '0.2.0').ok).toBe(false);
    expect(acceptUpdate('0.2.1', '0.2.0').ok).toBe(true);
    expect(DEV_SIGNATURE_NOTICE).toMatch(/M9/);
  });

  it('bundles the generated third-party notices', () => {
    expect(NOTICE_TEXT).toMatch(/third-party notices/);
    expect(NOTICE_TEXT).toMatch(/react-native@/);
    // The license text and the source location travel with the app (AGPL 4, 6(e)).
    expect(NOTICE_TEXT).toMatch(/GNU AFFERO GENERAL PUBLIC LICENSE/);
    expect(NOTICE_TEXT).toMatch(/github\.com\/Worldsquaredev\/demOS/);
  });
});
