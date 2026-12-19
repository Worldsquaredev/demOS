/**
 * M7c on Android: checkForUpdates lists only verified+newer manifest entries;
 * applyUpdate re-verifies the APK in kit/ and hands it to the native
 * installer (FileProvider ACTION_VIEW — the system dialog is the second
 * confirmation). Native install is mocked; intent-level behavior is asserted
 * on the args the JS side passes.
 */
import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex } from '@noble/hashes/utils';
import { signManifest, sha256Hex } from '../vendor/core/release';
import { applyUpdate, checkForUpdates } from '../node/kit';

const mockFiles = new Map<string, { data: string; base64: boolean }>();
jest.mock('expo-file-system', () => ({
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
  getInfoAsync: jest.fn(async (uri: string, opts?: { size?: boolean }) => {
    const f = mockFiles.get(uri);
    if (!f) return { exists: false, uri };
    const info: { exists: boolean; uri: string; size?: number } = { exists: true, uri };
    if (opts?.size) info.size = f.base64 ? Buffer.from(f.data, 'base64').length : Buffer.from(f.data, 'utf8').length;
    return info;
  }),
}));

// kit.ts captures the native module at import time, before this file's body
// runs — record install calls on a global instead of a const.
const installCalls = (): string[] => ((globalThis as any).__installCalls ??= []);
jest.mock('expo-modules-core', () => ({
  requireOptionalNativeModule: () => ({
    installApk: (p: string) => { (globalThis as any).__installCalls.push(p); return Promise.resolve(); },
  }),
}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '0.1.0' } } }));

const priv = bytesToHex(ed25519.utils.randomPrivateKey());
const pub = bytesToHex(ed25519.getPublicKey(priv));
const apkBytes = new Uint8Array(2048).fill(7);

function manifestFor(version: string, bytes: Uint8Array = apkBytes, key = priv) {
  return signManifest({
    manifestVersion: 1, releaseId: `rel-${version}`, builtAt: '2026-11-13T00:00:00Z',
    packages: [{ platform: 'android-apk', version, file: 'demos-android.apk', sha256: sha256Hex(bytes), size: bytes.length }],
  }, key);
}

function fakePeer(routes: Record<string, { manifest?: unknown }>) {
  const fetchMock = jest.fn(async (url: string) => {
    const u = new URL(url);
    const route = routes[u.origin];
    if (u.pathname === '/api/kit/manifest' && route?.manifest) {
      return { ok: true, status: 200, text: async () => JSON.stringify(route.manifest), arrayBuffer: async () => new ArrayBuffer(0) } as Response;
    }
    if (u.pathname === '/api/kit/package' && route?.manifest) {
      return { ok: true, status: 200, arrayBuffer: async () => apkBytes.buffer.slice(0) } as Response;
    }
    return { ok: false, status: 404, text: async () => '{"error":"no-kit"}', arrayBuffer: async () => new ArrayBuffer(0) } as Response;
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

describe('mobile checkForUpdates + applyUpdate', () => {
  beforeEach(() => { mockFiles.clear(); installCalls().length = 0; });

  it('lists only verified+newer offers; older, equal and tampered are skipped', async () => {
    fakePeer({
      'http://good': { manifest: manifestFor('0.2.0') },
      'http://older': { manifest: manifestFor('0.0.9') },
      'http://equal': { manifest: manifestFor('0.1.0') },
      'http://tampered': { manifest: { ...manifestFor('0.9.0'), releaseId: 'edited' } },
    });
    const res = await checkForUpdates(
      [{ origin: 'http://good' }, { origin: 'http://older' }, { origin: 'http://equal' }, { origin: 'http://tampered' }, { origin: 'http://gone' }],
      '0.1.0', [pub],
    );
    expect(res.updates).toEqual([
      { platform: 'android-apk', version: '0.2.0', origin: 'http://good', releaseId: 'rel-0.2.0', signer: 'unknown' },
    ]);
    const reasons = res.errors!.map((e) => e.reason).sort();
    expect(reasons).toEqual(['bad-signature', 'no-kit']);
  });

  it('keeps the highest offer across peers', async () => {
    fakePeer({
      'http://a': { manifest: manifestFor('0.2.0') },
      'http://b': { manifest: manifestFor('0.3.0') },
    });
    const res = await checkForUpdates([{ origin: 'http://a' }, { origin: 'http://b' }], '0.1.0', [pub]);
    expect(res.updates.map((u) => u.version)).toEqual(['0.3.0']);
  });

  it('applyUpdate fetches, re-verifies and calls the native installer with the APK path', async () => {
    fakePeer({ 'http://peer': { manifest: manifestFor('0.2.0') } });
    const res = await applyUpdate('http://peer', '0.1.0', [pub]);
    expect(res).toMatchObject({ ok: true, version: '0.2.0' });
    expect(installCalls()).toHaveLength(1);
    const calledWith = installCalls()[0];
    expect(calledWith).toBe('file:///docs/kit/demos-android.apk');
    expect(mockFiles.has('file:///docs/kit/demos-android.apk')).toBe(true);
  });

  it('applyUpdate refuses equal-version and tampered packages without launching the installer', async () => {
    fakePeer({
      'http://peer': { manifest: manifestFor('0.1.0') },
      'http://evil': { manifest: manifestFor('0.4.0', new Uint8Array(2048).fill(9)) },
    });
    // 'evil' peer serves different bytes than its manifest declares:
    const orig = globalThis.fetch;
    globalThis.fetch = (async (url: string) => {
      const u = new URL(url);
      if (u.origin === 'http://evil' && u.pathname === '/api/kit/package') {
        return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array(2048).fill(1).buffer } as Response;
      }
      return (orig as typeof fetch)(url);
    }) as typeof fetch;
    const same = await applyUpdate('http://peer', '0.1.0', [pub]);
    expect(same).toMatchObject({ ok: false, reason: 'not-newer' });
    const evil = await applyUpdate('http://evil', '0.1.0', [pub]);
    expect(evil).toMatchObject({ ok: false, reason: 'sha256-mismatch' });
    expect(installCalls()).toHaveLength(0);
  });
});
