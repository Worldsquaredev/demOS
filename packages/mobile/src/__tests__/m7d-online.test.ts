/**
 * M7d online updates on Android: checkOnlineUpdate polls the fixed GitHub
 * Releases manifest through the app's network layer — the "Use mobile data"
 * gate applies; applyOnlineUpdate downloads with expo-file-system, verifies
 * size + SHA-256, deletes on mismatch, and hands the verified APK to the
 * native installer. The eval rules themselves (release-key only, pinned
 * URL, strictly newer) live in core online.test.ts — here we assert the
 * mobile plumbing: gating, 404, download+verify+install.
 */
import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex } from '@noble/hashes/utils';
import { signManifest, sha256Hex, UPDATE_MANIFEST_URL } from '../vendor/core/release';
import { _setUseMobileDataCache } from '../node/deadlines';
import { getLastOnlineCheck, setLastOnlineCheck } from '../node/api/mutes';
import * as FileSystem from 'expo-file-system';
import { applyOnlineUpdate, checkOnlineUpdate, downloadVerifiedApk, onlineInstallStatus } from '../node/online-update';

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
  deleteAsync: jest.fn(async (uri: string) => { mockFiles.delete(uri); }),
  moveAsync: jest.fn(async ({ from, to }: { from: string; to: string }) => {
    const f = mockFiles.get(from);
    if (!f) throw new Error(`no file ${from}`);
    mockFiles.delete(from); mockFiles.set(to, f);
  }),
  getInfoAsync: jest.fn(async (uri: string, opts?: { size?: boolean }) => {
    const f = mockFiles.get(uri);
    if (!f) return { exists: false, uri };
    const info: { exists: boolean; uri: string; size?: number } = { exists: true, uri };
    if (opts?.size) info.size = f.base64 ? Buffer.from(f.data, 'base64').length : Buffer.from(f.data, 'utf8').length;
    return info;
  }),
}));

// Captured at import time by online-update.ts — record installs + expose a
// cellular flag the "Use mobile data" gate reads.
const installCalls = (): string[] => ((globalThis as any).__installCalls ??= []);
jest.mock('expo-modules-core', () => ({
  requireOptionalNativeModule: () => ({
    installApk: (p: string) => { (globalThis as any).__installCalls.push(p); return Promise.resolve(); },
    isOnCellular: () => (globalThis as any).__cellular === true,
  }),
}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '0.1.1' } } }));
jest.mock('@react-native-async-storage/async-storage', () => {
  const data = new Map<string, string>();
  return { __esModule: true, default: {
    getItem: async (key: string) => data.get(key) ?? null,
    setItem: async (key: string, value: string) => { data.set(key, value); },
    removeItem: async (key: string) => { data.delete(key); },
    clear: async () => data.clear(),
  } };
});

const priv = bytesToHex(ed25519.utils.randomPrivateKey());
const pub = bytesToHex(ed25519.getPublicKey(priv));
const apkBytes = new Uint8Array(2048).fill(9);

function manifestFor(version: string, bytes: Uint8Array = apkBytes, key = priv, releaseId = 'v0.1.2') {
  return signManifest({
    manifestVersion: 1, releaseId, builtAt: '2026-11-14T00:00:00Z',
    packages: [{ platform: 'android-apk', version, file: 'demOS-android.apk', sha256: sha256Hex(bytes), size: bytes.length }],
  }, key);
}

/** Route fetches: manifest URL → signed JSON, package URL → APK bytes. */
function fakeNet(manifestBody: string | null, pkg: Uint8Array = apkBytes) {
  const fetchMock = jest.fn(async (url: string) => {
    if (url === UPDATE_MANIFEST_URL && manifestBody !== null) {
      return {
        ok: true, status: 200,
        text: async () => manifestBody,
        arrayBuffer: async () => new ArrayBuffer(0),
      } as Response;
    }
    if (url === UPDATE_MANIFEST_URL) {
      return { ok: false, status: 404, text: async () => 'not found', arrayBuffer: async () => new ArrayBuffer(0) } as Response;
    }
    if (url.includes('/download/')) {
      const buf = pkg.buffer.slice(0) as ArrayBuffer;
      return { ok: true, status: 200, text: async () => '', arrayBuffer: async () => buf } as Response;
    }
    return { ok: false, status: 404, text: async () => 'not found', arrayBuffer: async () => new ArrayBuffer(0) } as Response;
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

describe('mobile checkOnlineUpdate', () => {
  beforeEach(() => {
    mockFiles.clear();
    installCalls().length = 0;
    (globalThis as any).__cellular = false;
    _setUseMobileDataCache(true);
  });

  it('reports a release-signed newer version with the pinned URL', async () => {
    fakeNet(JSON.stringify(manifestFor('0.1.2')));
    const r = await checkOnlineUpdate('0.1.1', [pub]);
    expect(r).toEqual({
      ok: true,
      update: expect.objectContaining({
        available: true, version: '0.1.2', releaseId: 'v0.1.2',
        size: apkBytes.length, sha256: sha256Hex(apkBytes),
        url: 'https://github.com/Worldsquaredev/demOS-releases/releases/download/v0.1.2/demOS-android.apk',
      }),
    });
  });

  it('reports unavailable for an equal version', async () => {
    fakeNet(JSON.stringify(manifestFor('0.1.1')));
    const r = await checkOnlineUpdate('0.1.1', [pub]);
    expect(r).toEqual({ ok: true, update: expect.objectContaining({ available: false }) });
  });

  it('rejects a manifest the release keyring cannot verify', async () => {
    const otherPriv = bytesToHex(ed25519.utils.randomPrivateKey());
    fakeNet(JSON.stringify(manifestFor('9.9.9', apkBytes, otherPriv, 'v9.9.9')));
    // Production path (no seam): unknown signers never produce an offer.
    const prod = await checkOnlineUpdate('0.1.1');
    expect((prod as { update: { available: boolean } }).update.available).toBe(false);
    // Seam sanity: when the caller trusts that key, the same manifest offers.
    const seamed = await checkOnlineUpdate('0.1.1', [bytesToHex(ed25519.getPublicKey(otherPriv))]);
    expect((seamed as { update: { available: boolean } }).update.available).toBe(true);
  });

  it('maps a 404 to {available:false, reason:no-manifest}', async () => {
    fakeNet(null);
    const r = await checkOnlineUpdate('0.1.1', [pub]);
    expect(r).toEqual({ ok: true, update: { available: false, reason: 'no-manifest' } });
  });

  it('skips without a request when mobile data is off and the phone is on cellular', async () => {
    const fetchMock = fakeNet(JSON.stringify(manifestFor('0.1.2')));
    _setUseMobileDataCache(false);
    (globalThis as any).__cellular = true;
    const r = await checkOnlineUpdate('0.1.1', [pub]);
    expect(r).toEqual({ ok: false, skipped: 'mobile-data-off' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('mobile saved online offer', () => {
  const saved = {
    available: {
      version: '0.1.6', releaseId: 'v0.1.6', size: 2048, sha256: 'a'.repeat(64),
      url: 'https://github.com/Worldsquaredev/demOS-releases/releases/download/v0.1.6/demOS-android.apk',
    },
    checkedAt: '2026-12-10T18:00:00Z',
  };

  it.each(['0.1.6', '0.1.7', null])('hides the cached offer at running version %s', async (current) => {
    await setLastOnlineCheck(saved);
    expect(await getLastOnlineCheck(current)).toEqual({ ...saved, available: null });
  });

  it('preserves a newer cached offer for Home and Settings', async () => {
    await setLastOnlineCheck(saved);
    await getLastOnlineCheck('0.1.6');
    expect(await getLastOnlineCheck('0.1.5')).toEqual(saved);
  });
});

describe('mobile applyOnlineUpdate', () => {
  beforeEach(() => {
    mockFiles.clear();
    installCalls().length = 0;
  });

  const offer = {
    available: true as const, version: '0.1.2', releaseId: 'v0.1.2',
    size: apkBytes.length, sha256: sha256Hex(apkBytes),
    url: 'https://github.com/Worldsquaredev/demOS-releases/releases/download/v0.1.2/demOS-android.apk',
  };

  it('downloads, verifies and hands the APK to the native installer', async () => {
    fakeNet('unused');
    const r = await applyOnlineUpdate(offer);
    expect(r).toEqual({ ok: true, version: '0.1.2' });
    expect(installCalls()).toEqual(['file:///cache/online-demOS-android.apk']);
  });

  it('deletes and refuses on a digest mismatch', async () => {
    fakeNet('unused', new Uint8Array(2048).fill(3));
    const r = await applyOnlineUpdate(offer);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('sha256-mismatch');
    expect(mockFiles.has('file:///cache/online-demOS-android.apk')).toBe(false);
    expect(installCalls()).toEqual([]);
  });

  // Found on the owner's phone (0.1.4): the Install button forgot it was
  // busy when Home was left and reopened, a second press started a second
  // download of the same file and the update ended in "no-file".
  it('a second Install press joins the running one: one download, one installer', async () => {
    fakeNet('unused');
    (FileSystem.downloadAsync as jest.Mock).mockClear();
    const first = applyOnlineUpdate(offer);
    const second = applyOnlineUpdate(offer);
    expect(onlineInstallStatus().installing).toBe('0.1.2');
    expect(await first).toEqual({ ok: true, version: '0.1.2' });
    expect(await second).toEqual({ ok: true, version: '0.1.2' });
    expect(FileSystem.downloadAsync).toHaveBeenCalledTimes(1);
    expect(installCalls()).toEqual(['file:///cache/online-demOS-android.apk']);
    expect(onlineInstallStatus()).toEqual({ installing: null, failed: null });
  });

  it('keeps the failure for a screen that was reopened, and clears it on the next try', async () => {
    fakeNet('unused', new Uint8Array(2048).fill(3));
    await applyOnlineUpdate(offer);
    expect(onlineInstallStatus()).toEqual({ installing: null, failed: { version: '0.1.2', reason: 'sha256-mismatch' } });
    fakeNet('unused');
    const retry = applyOnlineUpdate(offer);
    expect(onlineInstallStatus()).toEqual({ installing: '0.1.2', failed: null });
    expect((await retry).ok).toBe(true);
  });

  it('shares one download between the scheduler and an Install press', async () => {
    fakeNet('unused');
    (FileSystem.downloadAsync as jest.Mock).mockClear();
    const [a, b] = await Promise.all([downloadVerifiedApk(offer), downloadVerifiedApk(offer)]);
    expect(a).toEqual({ ok: true, file: 'file:///cache/online-demOS-android.apk' });
    expect(b).toEqual(a);
    expect(FileSystem.downloadAsync).toHaveBeenCalledTimes(1);
  });
});
