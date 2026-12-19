/**
 * The Android daily update scheduler: 09:00 slot, transport/download
 * retries, the staged "ready" APK, one notification per version, and
 * cleanup once the running version catches up. Network, filesystem and
 * the native module are all mocked.
 */
import * as FileSystem from 'expo-file-system';
import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex } from '@noble/hashes/utils';
import { signManifest, sha256Hex, UPDATE_MANIFEST_URL } from '../vendor/core/release';
import { _setUseMobileDataCache } from '../node/deadlines';
import { applyOnlineUpdate, maybeAutoUpdate } from '../node/online-update';
import { getUpdateAutoState, setAutoUpdateCheck, setLastOnlineCheck, setUpdateAutoState } from '../node/api/mutes';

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

const installCalls = (): string[] => ((globalThis as any).__installCalls ??= []);
const notices = (): string[] => ((globalThis as any).__notices ??= []);
jest.mock('expo-modules-core', () => ({
  requireOptionalNativeModule: () => ({
    installApk: (p: string) => { (globalThis as any).__installCalls.push(p); return Promise.resolve(); },
    isOnCellular: () => (globalThis as any).__cellular === true,
    showUpdateNotification: (v: string) => { (globalThis as any).__notices.push(v); return Promise.resolve(true); },
    cancelUpdateNotification: () => { (globalThis as any).__notices.push('CANCELLED'); return Promise.resolve(); },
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
import AsyncStorage from '@react-native-async-storage/async-storage';

const priv = bytesToHex(ed25519.utils.randomPrivateKey());
const pub = bytesToHex(ed25519.getPublicKey(priv));
const KEYS = [pub];
const apkBytes = new Uint8Array(2048).fill(9);
const badBytes = new Uint8Array(2048).fill(7);

function manifestFor(version: string, bytes: Uint8Array = apkBytes, key = priv, releaseId = 'v9.9.9') {
  return signManifest({
    manifestVersion: 1, releaseId, builtAt: '2026-03-10T00:00:00Z',
    packages: [{ platform: 'android-apk', version, file: 'demOS-android.apk', sha256: sha256Hex(bytes), size: bytes.length }],
  }, key);
}

let netMode: 'ok' | 'down' | 'bad' = 'ok';
function fakeNet() {
  globalThis.fetch = jest.fn(async (url: string) => {
    if (url === UPDATE_MANIFEST_URL) {
      if (netMode === 'down') throw new Error('offline');
      return {
        ok: true, status: 200,
        text: async () => JSON.stringify(manifestFor('9.9.9', apkBytes)),
        arrayBuffer: async () => new ArrayBuffer(0),
      } as Response;
    }
    const pkg = netMode === 'bad' ? badBytes : apkBytes;
    return { ok: true, status: 200, text: async () => '', arrayBuffer: async () => pkg.buffer.slice(0) as ArrayBuffer } as Response;
  }) as unknown as typeof fetch;
}

const SLOT_DAY = new Date(2026, 2, 10, 10, 0, 0); // 2026-03-10 10:00 local
const next = (d: Date, ms: number) => new Date(d.getTime() + ms);

beforeEach(async () => {
  mockFiles.clear();
  installCalls().length = 0;
  notices().length = 0;
  (globalThis as any).__cellular = false;
  _setUseMobileDataCache(true);
  await AsyncStorage.clear();
  netMode = 'ok';
  fakeNet();
});

describe('maybeAutoUpdate', () => {
  it('due => check => download => ready => exactly one notification', async () => {
    await maybeAutoUpdate(SLOT_DAY, KEYS);
    const st = await getUpdateAutoState();
    expect(st.lastAutoCheckAt).toBe(SLOT_DAY.toISOString());
    expect(st.ready?.version).toBe('9.9.9');
    expect(mockFiles.has(st.ready!.file)).toBe(true);
    expect(notices()).toEqual(['9.9.9']);
    // second tick same slot: no re-check, no re-notify
    const calls = (globalThis.fetch as jest.Mock).mock.calls.length;
    await maybeAutoUpdate(next(SLOT_DAY, 60_000), KEYS);
    expect((globalThis.fetch as jest.Mock).mock.calls.length).toBe(calls);
    expect(notices()).toEqual(['9.9.9']);
  });

  it('a tick with a matching staged file does not re-hash the APK', async () => {
    await maybeAutoUpdate(SLOT_DAY, KEYS);
    const file = (await getUpdateAutoState()).ready!.file;
    const kit = require('../node/kit');
    const hashSpy = jest.spyOn(kit, 'hashFile');
    const info = FileSystem.getInfoAsync as jest.Mock;
    info.mockClear();
    await maybeAutoUpdate(next(SLOT_DAY, 60_000), KEYS);
    expect(hashSpy).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledWith(file, { size: true });
    hashSpy.mockRestore();
  });

  it('not due after a successful check until the next 09:00', async () => {
    await maybeAutoUpdate(SLOT_DAY, KEYS);
    const calls = (globalThis.fetch as jest.Mock).mock.calls.length;
    await maybeAutoUpdate(next(SLOT_DAY, 60 * 60 * 1000), KEYS);
    expect((globalThis.fetch as jest.Mock).mock.calls.length).toBe(calls);
  });

  it('unreachable: retries after 30 min and does not consume the slot', async () => {
    netMode = 'down';
    await maybeAutoUpdate(SLOT_DAY, KEYS);
    let st = await getUpdateAutoState();
    expect(st.lastAutoCheckAt).toBeUndefined();
    expect(st.nextAttemptAt).toBe(next(SLOT_DAY, 30 * 60 * 1000).toISOString());
    await maybeAutoUpdate(next(SLOT_DAY, 10 * 60 * 1000), KEYS); // still backing off
    expect((await getUpdateAutoState()).lastAutoCheckAt).toBeUndefined();
    netMode = 'ok';
    await maybeAutoUpdate(next(SLOT_DAY, 31 * 60 * 1000), KEYS);
    st = await getUpdateAutoState();
    expect(st.ready?.version).toBe('9.9.9');
  });

  it('on mobile data the check runs but the download waits for Wi-Fi, then starts there', async () => {
    (globalThis as any).__cellular = true; // "Use mobile data" on (default), downloads not allowed
    await maybeAutoUpdate(SLOT_DAY, KEYS);
    let st = await getUpdateAutoState();
    expect(st.lastAutoCheckAt).toBe(SLOT_DAY.toISOString());
    expect(st.waitingForWifi).toBe('9.9.9');
    expect(st.ready).toBeUndefined();
    expect(notices()).toEqual([]);
    const pkgFetches = () => (globalThis.fetch as jest.Mock).mock.calls.filter(([u]) => u !== UPDATE_MANIFEST_URL).length;
    expect(pkgFetches()).toBe(0);
    await maybeAutoUpdate(next(SLOT_DAY, 60_000), KEYS); // still on mobile data
    expect(pkgFetches()).toBe(0);
    (globalThis as any).__cellular = false; // back on Wi-Fi
    await maybeAutoUpdate(next(SLOT_DAY, 120_000), KEYS);
    st = await getUpdateAutoState();
    expect(st.ready?.version).toBe('9.9.9');
    expect(st.waitingForWifi).toBeUndefined();
    expect(notices()).toEqual(['9.9.9']);
  });

  it('allowing update downloads on mobile data downloads there', async () => {
    (globalThis as any).__cellular = true;
    const { setUpdateOnMobileData } = require('../node/api/mutes');
    await setUpdateOnMobileData(true);
    await maybeAutoUpdate(SLOT_DAY, KEYS);
    expect((await getUpdateAutoState()).ready?.version).toBe('9.9.9');
  });

  it('mobile data blocked: no fetch, nothing consumed', async () => {
    (globalThis as any).__cellular = true;
    _setUseMobileDataCache(false);
    await maybeAutoUpdate(SLOT_DAY, KEYS);
    expect((globalThis.fetch as jest.Mock)).not.toHaveBeenCalled();
    const st = await getUpdateAutoState();
    expect(st.lastAutoCheckAt).toBeUndefined();
  });

  it('hash mismatch: file deleted, downloadFailedAt set, retried after 1 h', async () => {
    netMode = 'bad';
    await maybeAutoUpdate(SLOT_DAY, KEYS);
    let st = await getUpdateAutoState();
    expect(st.ready).toBeUndefined();
    expect(st.downloadFailedAt).toBe(SLOT_DAY.toISOString());
    expect([...mockFiles.keys()].filter((k) => k.includes('online-'))).toHaveLength(0);
    const calls = (globalThis.fetch as jest.Mock).mock.calls.length;
    await maybeAutoUpdate(next(SLOT_DAY, 30 * 60 * 1000), KEYS); // inside the 1 h backoff
    expect((globalThis.fetch as jest.Mock).mock.calls.length).toBe(calls);
    await maybeAutoUpdate(next(SLOT_DAY, 61 * 60 * 1000), KEYS);
    expect((globalThis.fetch as jest.Mock).mock.calls.length).toBeGreaterThan(calls);
  });

  it('auto off: nothing runs', async () => {
    await setAutoUpdateCheck(false);
    await maybeAutoUpdate(SLOT_DAY, KEYS);
    expect((globalThis.fetch as jest.Mock)).not.toHaveBeenCalled();
  });
});

describe('applyOnlineUpdate', () => {
  it('uses the staged file — re-hashed before installApk', async () => {
    await maybeAutoUpdate(SLOT_DAY, KEYS);
    const st = await getUpdateAutoState();
    const offer = { version: '9.9.9', releaseId: 'v9.9.9', size: apkBytes.length, url: 'https://x/demOS-android.apk', sha256: sha256Hex(apkBytes) };
    const r = await applyOnlineUpdate(offer);
    expect(r).toEqual({ ok: true, version: '9.9.9' });
    expect(installCalls()).toEqual([st.ready!.file]);
  });

  it('refuses a tampered staged file and downloads instead', async () => {
    await maybeAutoUpdate(SLOT_DAY, KEYS);
    const st = await getUpdateAutoState();
    mockFiles.set(st.ready!.file, { data: Buffer.from(badBytes).toString('base64'), base64: true });
    const offer = { version: '9.9.9', releaseId: 'v9.9.9', size: apkBytes.length, url: 'https://x/demOS-android.apk', sha256: sha256Hex(apkBytes) };
    const downloads = () => (globalThis.fetch as jest.Mock).mock.calls.filter(([u]) => u === offer.url).length;
    expect(downloads()).toBe(0);
    const r = await applyOnlineUpdate(offer);
    expect(r.ok).toBe(true);
    expect(downloads()).toBe(1); // the tampered file was refused and fetched fresh
    expect(mockFiles.get(installCalls()[0])).toBeTruthy();
  });
});

describe('cleanup after the update lands', () => {
  it('ready version == current: file deleted + notification cancelled', async () => {
    await maybeAutoUpdate(SLOT_DAY, KEYS);
    const st = await getUpdateAutoState();
    const file = st.ready!.file;
    // Pretend the running build is now 9.9.9.
    const Constants = require('expo-constants');
    Constants.default.expoConfig.version = '9.9.9';
    await maybeAutoUpdate(next(SLOT_DAY, 60_000), KEYS);
    const st2 = await getUpdateAutoState();
    expect(st2.ready).toBeUndefined();
    expect(mockFiles.has(file)).toBe(false);
    expect(notices()).toContain('CANCELLED');
    Constants.default.expoConfig.version = '0.1.1';
  });
});
