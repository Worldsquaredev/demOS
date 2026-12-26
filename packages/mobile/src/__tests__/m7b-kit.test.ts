/**
 * M7b on Android: fetchKit verifies the signed manifest + package digests
 * and keeps only what verifies; the in-memory expo-file-system mock stands
 * in for the device files dir. Native serving/share functions are absent
 * under Jest and must degrade honestly.
 */
import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex } from '@noble/hashes/utils';
import { DEV_RELEASE_PUBLIC_KEYS, RELEASE_PUBLIC_KEYS, signManifest, sha256Hex } from '../vendor/core/release';
import { defaultTrustedKitKeys, fetchKit, HELPER_KIT_FILE, kitServingAvailable, kitServeStatus, localKitSummary, shareHelperBundle } from '../node/kit';

// In-memory file store keyed by uri; binary values are base64 strings.
const mockFiles = new Map<string, { data: string; base64: boolean }>();
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///docs/',
  cacheDirectory: 'file:///cache/',
  EncodingType: { Base64: 'base64', UTF8: 'utf8' },
  makeDirectoryAsync: jest.fn(async () => {}),
  downloadAsync: jest.fn(async (url: string, dest: string) => {
    const res = await fetch(url);
    if (!res.ok) return { status: res.status, uri: dest };
    const buf = new Uint8Array(await res.arrayBuffer());
    mockFiles.set(dest, { data: Buffer.from(buf).toString('base64'), base64: true });
    return { status: 200, uri: dest };
  }),
  readAsStringAsync: jest.fn(async (uri: string, opts?: { encoding?: string; position?: number; length?: number }) => {
    const f = mockFiles.get(uri);
    if (!f) throw new Error(`no file ${uri}`);
    const raw = f.base64 ? Buffer.from(f.data, 'base64') : Buffer.from(f.data, 'utf8');
    if (opts?.position !== undefined && opts?.length !== undefined) {
      const slice = raw.subarray(opts.position, opts.position + opts.length);
      return opts.encoding === 'base64' ? slice.toString('base64') : slice.toString('utf8');
    }
    if (opts?.encoding === 'base64') return f.base64 ? f.data : raw.toString('base64');
    return f.base64 ? raw.toString('utf8') : f.data;
  }),
  writeAsStringAsync: jest.fn(async (uri: string, data: string) => { mockFiles.set(uri, { data, base64: false }); }),
  moveAsync: jest.fn(async ({ from, to }: { from: string; to: string }) => {
    const f = mockFiles.get(from);
    if (!f) throw new Error(`no file ${from}`);
    mockFiles.delete(from); mockFiles.set(to, f);
  }),
  deleteAsync: jest.fn(async (uri: string) => { mockFiles.delete(uri); }),
  getInfoAsync: jest.fn(async (uri: string) => {
    const f = mockFiles.get(uri);
    if (!f) return { exists: false, uri };
    const size = f.base64 ? Buffer.from(f.data, 'base64').length : Buffer.from(f.data, 'utf8').length;
    return { exists: true, uri, size };
  }),
}));
jest.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }));

const priv = bytesToHex(ed25519.utils.randomPrivateKey());
const pub = bytesToHex(ed25519.getPublicKey(priv));
const apkBytes = new Uint8Array(4096).fill(11);

// The real development signing key is git-ignored; when it exists on this
// machine we exercise the 'development' signer label end to end.
function devKey(): string | null {
  try {
    const fs = require('fs') as typeof import('fs');
    const path = require('path') as typeof import('path');
    const file = path.resolve(__dirname, '../../../demos/app/desktop/dev-release.key');
    if (!fs.existsSync(file)) return null;
    return (JSON.parse(fs.readFileSync(file, 'utf8')) as { privateKey: string }).privateKey;
  } catch { return null; }
}

function manifestFor(
  packages: { platform: 'windows-x64' | 'android-apk'; bytes: Uint8Array; version: string }[],
  key = priv,
) {
  return signManifest({
    manifestVersion: 1, releaseId: 'mobile-kit-1', builtAt: '2026-11-13T00:00:00Z',
    packages: packages.map((p) => ({
      platform: p.platform, version: p.version,
      file: p.platform === 'android-apk' ? 'demos-android.apk' : 'demos-windows-setup.exe',
      sha256: sha256Hex(p.bytes), size: p.bytes.length,
    })),
  }, key);
}

function fakePeer(manifest: unknown, bodies: Record<string, Uint8Array>, rejectFullQuery = false) {
  const fetchMock = jest.fn(async (url: string) => {
    const u = new URL(url);
    if (u.pathname === '/api/kit/manifest' && manifest && (!rejectFullQuery || !u.search)) {
      return { ok: true, status: 200, text: async () => JSON.stringify(manifest), arrayBuffer: async () => new ArrayBuffer(0) } as Response;
    }
    if (u.pathname === '/api/kit/package') {
      const platform = u.searchParams.get('platform')!;
      const body = bodies[platform];
      if (body) return { ok: true, status: 200, arrayBuffer: async () => body.buffer.slice(0) } as Response;
    }
    return { ok: false, status: 404, text: async () => '{"error":"no-kit"}', arrayBuffer: async () => new ArrayBuffer(0) } as Response;
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

describe('mobile fetchKit', () => {
  beforeEach(() => mockFiles.clear());

  it('retries the plain manifest path on a 0.1.8 Android peer', async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const manifest = manifestFor([{ platform: 'windows-x64', bytes, version: '0.2.0' }]);
    const peer = fakePeer(manifest, { 'windows-x64': bytes }, true);
    const result = await fetchKit('http://127.0.0.1:43182', ['windows-x64'], [pub]);
    expect(result.ok).toBe(true);
    expect(peer.mock.calls.slice(0, 2).map(([url]) => new URL(url).search))
      .toEqual(['?full=1', '']);
  });

  it('verifies + stores a package and the manifest', async () => {
    fakePeer(manifestFor([{ platform: 'android-apk', bytes: apkBytes, version: '0.2.0' }]), { 'android-apk': apkBytes });
    const res = await fetchKit('http://192.168.1.9:43182', ['android-apk'], [pub]);
    expect(res.ok).toBe(true);
    expect(mockFiles.has('file:///docs/kit/demos-android.apk')).toBe(true);
    expect(mockFiles.has('file:///docs/kit/manifest.json')).toBe(true);
    const summary = await localKitSummary();
    expect(summary).toEqual([{ file: 'demos-android.apk', version: '0.2.0', signer: 'unknown' }]);
  });

  it('labels kits signed by the real development key (when present)', async () => {
    const key = devKey();
    if (!key) return; // dev-release.key is git-ignored; skip off the signing machine
    fakePeer(manifestFor([{ platform: 'android-apk', bytes: apkBytes, version: '0.2.0' }], key), { 'android-apk': apkBytes });
    const res = await fetchKit('http://192.168.1.9:43182', ['android-apk']);
    expect(res.ok).toBe(true);
    expect(res.signer).toBe('development');
    expect(res.notice).toMatch(/M9/);
  });

  it('rejects tampered bytes and deletes the download', async () => {
    fakePeer(manifestFor([{ platform: 'android-apk', bytes: apkBytes, version: '0.2.0' }]), { 'android-apk': new Uint8Array(4096).fill(99) });
    const res = await fetchKit('http://192.168.1.9:43182', ['android-apk'], [pub]);
    expect(res.ok).toBe(false);
    expect(res.packages[0].reason).toBe('sha256-mismatch');
    expect([...mockFiles.keys()].filter((k) => k.includes('demos-android'))).toEqual([]);
    expect([...mockFiles.keys()].filter((k) => k.endsWith('.tmp'))).toEqual([]);
  });

  it('concurrent calls share one in-flight fetch (no temp-file collision)', async () => {
    fakePeer(manifestFor([{ platform: 'android-apk', bytes: apkBytes, version: '0.2.0' }]), { 'android-apk': apkBytes });
    const p1 = fetchKit('http://192.168.1.9:43182', ['android-apk'], [pub]);
    const p2 = fetchKit('http://192.168.1.9:43182', ['android-apk'], [pub]);
    expect(p2).toBe(p1);
    const res = await p1;
    expect(res.ok).toBe(true);
    expect(mockFiles.has('file:///docs/kit/demos-android.apk')).toBe(true);
    expect([...mockFiles.keys()].filter((k) => k.includes('.fetch-'))).toEqual([]);
    // After the first run settles a new call fetches again.
    const res2 = await fetchKit('http://192.168.1.9:43182', ['android-apk'], [pub]);
    expect(res2.ok).toBe(true);
  });

  it('a failed package leg deletes only its own temp file', async () => {
    fakePeer(manifestFor([{ platform: 'android-apk', bytes: apkBytes, version: '0.2.0' }]), { 'android-apk': new Uint8Array(4096).fill(7) });
    const res = await fetchKit('http://192.168.1.9:43182', ['android-apk'], [pub]);
    expect(res.ok).toBe(false);
    expect(res.packages[0].reason).toBe('sha256-mismatch');
    expect([...mockFiles.keys()].filter((k) => k.includes('.fetch-') || k.endsWith('.tmp'))).toEqual([]);
  });

  it('refuses an untrusted signer without downloading packages', async () => {
    const other = signManifest({
      manifestVersion: 1, releaseId: 'x', builtAt: '2026-11-13T00:00:00Z',
      packages: [{ platform: 'android-apk', version: '1.0.0', file: 'demos-android.apk', sha256: sha256Hex(apkBytes), size: apkBytes.length }],
    }, bytesToHex(ed25519.utils.randomPrivateKey()));
    const fetchMock = fakePeer(other, { 'android-apk': apkBytes });
    const res = await fetchKit('http://192.168.1.9:43182', undefined, [pub]);
    expect(res).toMatchObject({ ok: false, reason: 'untrusted-key' });
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes('/package'))).toHaveLength(0);
  });

  it('trusts the committed development key and rejects bad origins', async () => {
    expect(DEV_RELEASE_PUBLIC_KEYS[0]).toMatch(/^[0-9a-f]{64}$/);
    fakePeer(null, {});
    await expect(fetchKit('javascript:alert(1)')).rejects.toThrow('bad-origin');
    const res = await fetchKit('http://192.168.1.9:43182');
    expect(res).toMatchObject({ ok: false, reason: 'no-kit' });
  });

  it('release builds trust only the release key; development builds add the dev key (SECURITY.md)', () => {
    expect(defaultTrustedKitKeys(false)).toEqual([...RELEASE_PUBLIC_KEYS]);
    expect(defaultTrustedKitKeys(false)).not.toContain(DEV_RELEASE_PUBLIC_KEYS[0]);
    expect(defaultTrustedKitKeys(true)).toEqual([...RELEASE_PUBLIC_KEYS, ...DEV_RELEASE_PUBLIC_KEYS]);
  });

  it('hashes a multi-chunk package without holding it whole', async () => {
    const big = new Uint8Array(3_500_017); // ~3.5 MB, not a multiple of the 1,048,575-byte hash chunk
    for (let i = 0; i < big.length; i += 1) big[i] = i % 251;
    fakePeer(manifestFor([{ platform: 'windows-x64', bytes: big, version: '0.1.0' }]), { 'windows-x64': big });
    const res = await fetchKit('http://192.168.1.9:43182', ['windows-x64'], [pub]);
    expect(res.ok).toBe(true);
    expect(res.packages[0]).toMatchObject({ platform: 'windows-x64', ok: true, version: '0.1.0' });
    expect(mockFiles.has('file:///docs/kit/demos-windows-setup.exe')).toBe(true);
    const reads = (require('expo-file-system/legacy').readAsStringAsync as jest.Mock).mock.calls
      .filter(([, o]) => (o as { position?: number })?.position !== undefined);
    expect(reads.length).toBeGreaterThan(1);
    expect(reads[0][1].position).toBe(0);
  });

  it('reports native serving as unavailable under Jest', async () => {
    expect(kitServingAvailable).toBe(false);
    const status = await kitServeStatus();
    expect(status.running).toBe(false);
    expect(status.port).toBe(43182);
    await expect(shareHelperBundle()).rejects.toThrow('Sharing the helper needs an Android build');
  });

  it('only keeps the helper after verifying a matching signed entry', async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const entry = { platform: 'linux-helper' as const, version: '0.2.0', file: HELPER_KIT_FILE, sha256: sha256Hex(bytes), size: bytes.length };
    const manifest = signManifest({ manifestVersion: 1, releaseId: 'helper-fixture', builtAt: '2026-11-13T00:00:00Z', packages: [entry] }, priv);
    const fetch = () => fetchKit('http://127.0.0.1:43282', ['linux-helper'], [pub]);
    fakePeer(null, {});
    expect(await fetch()).toMatchObject({ ok: false, reason: 'no-kit' });
    fakePeer(manifest, { 'linux-helper': new Uint8Array([2, 2, 3]) });
    expect(await fetch()).toMatchObject({ ok: false, reason: 'sha256-mismatch' });
    expect(await localKitSummary()).toEqual([]);
    fakePeer(manifest, { 'linux-helper': bytes });
    expect(await fetch()).toMatchObject({ ok: true, packages: [{ platform: 'linux-helper', ok: true, version: entry.version }] });
    expect(await localKitSummary()).toEqual([{ file: HELPER_KIT_FILE, version: entry.version, signer: 'unknown' }]);
  });
});
