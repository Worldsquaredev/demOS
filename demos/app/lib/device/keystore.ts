/**
 * Device keystore: the single account's device key for this install.
 *
 * At rest the key file `device-key.json` holds the private key wrapped by
 * the app PIN (scrypt + xchacha20poly1305, see core/identity/keywrap),
 * optionally additionally protected by Windows DPAPI (CurrentUser).
 * Unlocking with the PIN puts the DeviceKey in memory; every record the
 * node stores is signed with it while unlocked.
 */
import { promises as fs } from 'fs';
import { randomUUID } from 'crypto';
import path from 'path';
import {
  checkBackupPassphrase,
  checkPin,
  createAccount,
  createBackup,
  deviceKeyFromPrivate,
  generateDeviceKey,
  openBackup,
  recoverAccount,
  resolveSigchain,
  revokeDevice as buildRevokeLink,
  setRecovery,
  unwrapSecret,
  wrapSecret,
} from '../../../lib/core/identity';
import type { DeviceEntry, DeviceKey, SigchainLinkData, SigchainState } from '../../../lib/core/identity';
import type { SignedObject } from '../../../lib/hybrid/storage/types';
import { clearSecretCaches } from '../../../lib/core/records/sealed';
import { dpapiProtect, dpapiUnprotect } from './dpapi';
import { listCandidates } from '../network/discovery';

export class DeviceLockedError extends Error {
  readonly code = 'device-locked';
  constructor(message = 'No device key is unlocked') {
    super(message);
    this.name = 'DeviceLockedError';
  }
}

export class UnlockError extends Error {
  readonly code: string;
  readonly lockedUntil?: number;
  constructor(code: 'wrong-pin' | 'locked' | 'corrupt', lockedUntil?: number) {
    super(code);
    this.name = 'UnlockError';
    this.code = code;
    this.lockedUntil = lockedUntil;
  }
}

export class UnlockStateSaveError extends Error {
  constructor(readonly cause: unknown) {
    super('unlock-state-save-failed');
    this.name = 'UnlockStateSaveError';
  }
}

export interface DeviceStatus {
  hasAccount: boolean;
  unlocked: boolean;
  accountId?: string;
  displayName?: string;
  deviceLabel?: string;
  backupSavedAt?: string;
  lockedUntil?: number;
}

interface Unlocked {
  device: DeviceKey;
  accountId: string;
  displayName: string;
}

const KEY_FILE = 'device-key.json';
const STATE_FILE = 'device-state.json';
const UNLOCK_FILE = 'unlock-state.json';
const FORMAT_FILE = 'data-format.json';

const MAX_FAILURES = 5;
const BASE_LOCK_MS = 30_000;
const MAX_LOCK_MS = 3_600_000;

// Next bundles each route separately — module-level state must live on
// globalThis or the unlocked key (and caches) would be invisible to the
// handlers that didn't perform the unlock.
const G = globalThis as unknown as {
  __demosKeystore?: {
    unlocked: Unlocked | null;
    sigchainCache: Map<string, SigchainState>;
    pinOnlyWarned: boolean;
    bootDir: string | null;
    bootPromise: Promise<void> | null;
  };
};
const KS = (G.__demosKeystore ??= {
  unlocked: null,
  sigchainCache: new Map<string, SigchainState>(),
  pinOnlyWarned: false,
  bootDir: null,
  bootPromise: null,
});

function dataDir(): string {
  return process.env.DEMOS_DATA_DIR || '.data';
}

const fpath = (name: string) => path.join(dataDir(), name);

async function storage() {
  return (await import('../hybrid-storage')).default;
}

async function readJson<T>(name: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(fpath(name), 'utf8')) as T;
  } catch {
    return null;
  }
}

async function writeJsonAtomic(name: string, value: unknown, mode = 0o600) {
  await fs.mkdir(dataDir(), { recursive: true });
  const target = fpath(name);
  const tmp = `${target}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(tmp, JSON.stringify(value, null, 2), { mode, flag: 'wx' });
    for (let delay = 25; ; delay *= 2) {
      try {
        await fs.rename(tmp, target);
        return;
      } catch (error) {
        const { code } = error as NodeJS.ErrnoException;
        if (process.platform !== 'win32' || delay > 400 || (code !== 'EPERM' && code !== 'EBUSY')) {
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  } catch (error) {
    await fs.unlink(tmp).catch(() => {});
    throw error;
  }
}

function platform(): 'windows' | 'android' | 'other' {
  if (process.platform === 'win32') return 'windows';
  if (process.platform === 'android') return 'android';
  return 'other';
}

function useDpapi(): boolean {
  if (process.platform === 'win32' && process.env.DEMOS_KEYSTORE !== 'pin-only') return true;
  if (!KS.pinOnlyWarned) {
    KS.pinOnlyWarned = true;
    console.warn('[keystore] Device key is protected by the app PIN only (DPAPI unavailable or disabled).');
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* Legacy archive: run once before any storage read.                   */
/* ------------------------------------------------------------------ */

async function archiveLegacyData(): Promise<void> {
  // Never touch the default .data dir under test — that's real dev data.
  if (process.env.JEST_WORKER_ID && !process.env.DEMOS_DATA_DIR) return;
  const dir = dataDir();
  let entries: string[];
  try {
    entries = await fs.readdir(dir);
  } catch {
    entries = [];
  }
  const hasFormat = entries.includes(FORMAT_FILE);
  if (!hasFormat && (entries.includes('hybrid-storage.jsonl') || entries.includes('node-identity.json'))) {
    const archiveDir = `archive-pre-did-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    const keep = new Set([FORMAT_FILE, KEY_FILE, STATE_FILE, UNLOCK_FILE]);
    await fs.mkdir(path.join(dir, archiveDir), { recursive: true });
    for (const entry of entries) {
      if (keep.has(entry) || entry.startsWith('archive-pre-did-')) continue;
      await fs.rename(path.join(dir, entry), path.join(dir, archiveDir, entry)).catch(() => {});
    }
    console.log(`[keystore] Archived pre-account data to ${archiveDir}`);
  }
  if (!hasFormat) {
    await fs.mkdir(dir, { recursive: true });
    await writeJsonAtomic(FORMAT_FILE, { v: 2 });
  }
}

/** One-time legacy-data archive per data dir; safe to call repeatedly. */
export function deviceBoot(): Promise<void> {
  const dir = dataDir();
  if (!KS.bootPromise || KS.bootDir !== dir) {
    KS.bootDir = dir;
    KS.bootPromise = archiveLegacyData();
  }
  return KS.bootPromise;
}

/* ------------------------------------------------------------------ */
/* Key file                                                            */
/* ------------------------------------------------------------------ */

interface KeyFile {
  format: 'demos-device-key';
  v: 1;
  accountId: string;
  deviceAddress: string;
  protection: 'dpapi+pin' | 'pin-only';
  blob: string;
}

async function readKeyFile(): Promise<KeyFile | null> {
  const kf = await readJson<KeyFile>(KEY_FILE);
  if (!kf || kf.format !== 'demos-device-key' || kf.v !== 1) return null;
  return kf;
}

async function writeKeyFile(kf: KeyFile) {
  await writeJsonAtomic(KEY_FILE, kf, 0o600);
}

async function sealPrivateKey(device: DeviceKey, accountId: string, pin: string): Promise<KeyFile> {
  const wrapText = await wrapSecret(device.privateKey, pin);
  const protection = useDpapi() ? 'dpapi+pin' : 'pin-only';
  const blob =
    protection === 'dpapi+pin'
      ? await dpapiProtect(Buffer.from(wrapText, 'utf8').toString('base64'))
      : Buffer.from(wrapText, 'utf8').toString('base64');
  return {
    format: 'demos-device-key',
    v: 1,
    accountId,
    deviceAddress: device.address,
    protection,
    blob,
  };
}

async function openKeyFile(kf: KeyFile, pin: string): Promise<DeviceKey> {
  const innerB64 =
    kf.protection === 'dpapi+pin' ? await dpapiUnprotect(kf.blob) : kf.blob;
  const wrapText = Buffer.from(innerB64, 'base64').toString('utf8');
  const hex = await unwrapSecret(wrapText, pin);
  const device = deviceKeyFromPrivate(`0x${hex}`);
  if (device.address !== kf.deviceAddress.toLowerCase()) {
    throw new UnlockError('corrupt');
  }
  return device;
}

interface PersistedState {
  displayName?: string;
  deviceLabel?: string;
  backupSavedAt?: string;
}

async function readState(): Promise<PersistedState> {
  return (await readJson<PersistedState>(STATE_FILE)) ?? {};
}

/* ------------------------------------------------------------------ */
/* Lockout                                                             */
/* ------------------------------------------------------------------ */

interface UnlockState {
  failures: number;
  lockedUntil?: number;
}

async function readUnlockState(): Promise<UnlockState> {
  return (await readJson<UnlockState>(UNLOCK_FILE)) ?? { failures: 0 };
}

async function saveUnlockState(state: UnlockState) {
  try {
    await writeJsonAtomic(UNLOCK_FILE, state);
  } catch (error) {
    throw new UnlockStateSaveError(error);
  }
}

async function recordFailure(): Promise<UnlockState> {
  const s = await readUnlockState();
  s.failures += 1;
  if (s.failures >= MAX_FAILURES) {
    const backoff = Math.min(BASE_LOCK_MS * 2 ** (s.failures - MAX_FAILURES), MAX_LOCK_MS);
    s.lockedUntil = Date.now() + backoff;
  }
  await saveUnlockState(s);
  return s;
}

async function resetFailures() {
  await saveUnlockState({ failures: 0 });
}

function assertNotLockedOut(s: UnlockState) {
  if (s.lockedUntil && s.lockedUntil > Date.now()) {
    throw new UnlockError('locked', s.lockedUntil);
  }
}

/* ------------------------------------------------------------------ */
/* Sigchain cache                                                      */
/* ------------------------------------------------------------------ */

export function invalidateSigchainCache(accountId?: string) {
  if (accountId) KS.sigchainCache.delete(accountId);
  else KS.sigchainCache.clear();
}

export async function loadSigchain(accountId: string): Promise<SigchainState> {
  const cached = KS.sigchainCache.get(accountId);
  if (cached) return cached;
  const store = await storage();
  const links = await store.query<SigchainLinkData>('sigchain-link', { accountId });
  const state = await resolveSigchain(links);
  // Bounded multi-account cache — FIFO eviction.
  if (KS.sigchainCache.size >= 500) {
    const oldest = KS.sigchainCache.keys().next().value;
    if (oldest !== undefined) KS.sigchainCache.delete(oldest);
  }
  KS.sigchainCache.set(accountId, state);
  return state;
}

async function storeLink(link: SignedObject<SigchainLinkData>) {
  const store = await storage();
  await store.put(link);
  invalidateSigchainCache(link.data.accountId);
}

async function chainLinks(accountId: string): Promise<SignedObject<SigchainLinkData>[]> {
  const store = await storage();
  return store.query<SigchainLinkData>('sigchain-link', { accountId });
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

export async function status(): Promise<DeviceStatus> {
  await deviceBoot();
  const kf = await readKeyFile();
  const unlock = await readUnlockState();
  const lockedUntil = unlock.lockedUntil && unlock.lockedUntil > Date.now() ? unlock.lockedUntil : undefined;
  if (!kf) {
    return { hasAccount: false, unlocked: false, lockedUntil };
  }
  const state = await readState();
  return {
    hasAccount: true,
    unlocked: KS.unlocked !== null,
    accountId: kf.accountId,
    displayName: state.displayName,
    deviceLabel: state.deviceLabel,
    backupSavedAt: state.backupSavedAt,
    lockedUntil,
  };
}

export function getUnlocked(): { device: DeviceKey; accountId: string; displayName: string } | null {
  return KS.unlocked;
}

export function lock() {
  KS.unlocked = null;
  clearSecretCaches();
  // ADR 046: a lock ends the "sync pull since unlock" session the
  // poll-secret custody rules wait on.
  const g = (globalThis as any).__demosStorage;
  if (g) g.gpollLockSeq = (g.gpollLockSeq ?? 0) + 1;
}

export async function unlock(pin: string): Promise<Unlocked> {
  await deviceBoot();
  const s = await readUnlockState();
  assertNotLockedOut(s);
  const kf = await readKeyFile();
  if (!kf) throw new UnlockError('corrupt');
  let device: DeviceKey;
  try {
    device = await openKeyFile(kf, pin);
  } catch (e) {
    if (e instanceof UnlockError) throw e;
    await recordFailure();
    throw new UnlockError('wrong-pin');
  }
  await resetFailures();
  const state = await readState();
  KS.unlocked = { device, accountId: kf.accountId, displayName: state.displayName ?? '' };
  // ADR 075/076: joins that landed while we were locked never got a
  // community-key wrap (rekey needs the account key). Reissue wraps for
  // any private community we own — best-effort, never blocks unlock.
  void (async () => {
    try {
      const { serverView } = await import('../records/server-view');
      const { reconcileCommunityKeyWraps } = await import('../records/envelopes');
      const hs = (await import('../hybrid-storage')).default;
      // While locked the overlay projected nothing, so envelope-scoped
      // records may have been share-skipped or over-retried — replay.
      (await import('../hybrid-storage')).resetPullState();
      await reconcileCommunityKeyWraps(
        serverView,
        { accountId: kf.accountId, privateKey: device.privateKey, did: device.did },
        (data) => hs.store(data),
      );
    } catch { /* rekey is best-effort */ }
  })();
  return KS.unlocked;
}

async function verifyPin(pin: string): Promise<void> {
  const s = await readUnlockState();
  assertNotLockedOut(s);
  const kf = await readKeyFile();
  if (!kf) throw new UnlockError('corrupt');
  try {
    await openKeyFile(kf, pin);
  } catch (e) {
    if (e instanceof UnlockError) throw e;
    await recordFailure();
    throw new UnlockError('wrong-pin');
  }
}

async function publishProfile(accountId: string, displayName: string) {
  const { prisma } = await import('../prisma');
  const existing = await prisma.user.findUnique({ where: { id: accountId } }).catch(() => null);
  if (existing) {
    await prisma.user.update({ where: { id: accountId }, data: { name: displayName } });
  } else {
    await prisma.user.create({ data: { id: accountId, did: accountId, name: displayName } });
  }
}

export async function createLocalAccount(opts: {
  displayName: string;
  deviceLabel: string;
  pin: string;
}): Promise<DeviceStatus> {
  await deviceBoot();
  if (!checkPin(opts.pin)) throw new UnlockError('wrong-pin');
  if (await readKeyFile()) throw new Error('account-exists');
  const { accountId, device, genesis } = await createAccount({
    label: opts.deviceLabel,
    platform: platform(),
  });
  // 5h: a blank nickname becomes the generated "User XXXXX".
  const { generatedName } = await import('../../../lib/core/identity/names');
  const displayName = opts.displayName.trim() || generatedName(accountId);
  const kf = await sealPrivateKey(device, accountId, opts.pin);
  await writeKeyFile(kf);
  await writeJsonAtomic(STATE_FILE, {
    displayName,
    deviceLabel: opts.deviceLabel,
  });
  await storeLink(genesis);
  KS.unlocked = { device, accountId, displayName };
  await publishProfile(accountId, displayName).catch((e) =>
    console.error('[keystore] profile publish failed:', e),
  );
  return status();
}

export async function restoreFromBackup(opts: {
  fileText: string;
  passphrase: string;
  pin: string;
  deviceLabel: string;
}): Promise<DeviceStatus> {
  await deviceBoot();
  if (!checkPin(opts.pin)) throw new UnlockError('wrong-pin');
  if (await readKeyFile()) throw new Error('account-exists');
  const payload = await openBackup(opts.fileText, opts.passphrase);
  const store = await storage();
  for (const link of payload.links) await store.put(link);
  invalidateSigchainCache();
  const state = await loadSigchain(payload.accountId);
  const device = generateDeviceKey();
  const entry: DeviceEntry = {
    address: device.address,
    label: opts.deviceLabel,
    platform: platform(),
    addedAt: new Date().toISOString(),
  };
  const recoveryKey = deviceKeyFromPrivate(payload.recoveryPrivateKey);
  const link = await recoverAccount(state, recoveryKey, entry);
  await storeLink(link);
  const kf = await sealPrivateKey(device, payload.accountId, opts.pin);
  await writeKeyFile(kf);
  await writeJsonAtomic(STATE_FILE, {
    displayName: payload.displayName,
    deviceLabel: opts.deviceLabel,
    backupSavedAt: new Date().toISOString(),
  });
  KS.unlocked = { device, accountId: payload.accountId, displayName: payload.displayName };
  // ADR 046: a backup that carried the poll secret restores it into this
  // device's encrypted secrets doc (openBackup drops malformed values).
  if (payload.pollSecret) {
    await import('../gpolls/secrets')
      .then((m) => m.updateGpollSecrets((cur) => ({ ...cur, secret: payload.pollSecret })))
      .catch((e) => console.warn('[keystore] poll secret restore failed:', (e as Error)?.message));
  }
  await publishProfile(payload.accountId, payload.displayName).catch((e) =>
    console.error('[keystore] profile publish failed:', e),
  );
  return status();
}

export async function exportBackup(opts: { pin: string; passphrase: string }): Promise<string> {
  await deviceBoot();
  if (!KS.unlocked) throw new DeviceLockedError();
  await verifyPin(opts.pin);
  const state = await loadSigchain(KS.unlocked!.accountId);
  const recoveryKey = generateDeviceKey();
  const link = await setRecovery(state, KS.unlocked!.device, recoveryKey.address);
  await storeLink(link);
  const links = await chainLinks(KS.unlocked!.accountId);
  const configured = process.env.DEMOS_PEER_URL?.replace(/\/+$/, '');
  const peers = [...new Set([
    ...(configured ? [configured] : []),
    ...listCandidates().sort((a, b) => b.lastSeen - a.lastSeen).map((p) => p.origin),
  ])].slice(0, 5);
  // ADR 046: the poll secret rides along inside the encrypted payload so
  // a restored device doesn't re-create (and lose) the account's key.
  const pollSecret = await import('../gpolls/secrets')
    .then((m) => m.getGpollSecrets())
    .then((s) => s.secret)
    .catch(() => undefined);
  const text = await createBackup(
    {
      accountId: KS.unlocked!.accountId,
      recoveryPrivateKey: recoveryKey.privateKey,
      links,
      displayName: KS.unlocked!.displayName,
      peers,
      pollSecret,
    },
    opts.passphrase,
  );
  const state2 = await readState();
  await writeJsonAtomic(STATE_FILE, { ...state2, backupSavedAt: new Date().toISOString() });
  return text;
}

export async function listDevices(): Promise<{ entry: DeviceEntry; addedSeq: number; revokedAtSeq?: number }[]> {
  await deviceBoot();
  if (!KS.unlocked) throw new DeviceLockedError();
  const state = await loadSigchain(KS.unlocked!.accountId);
  return Object.values(state.devices)
    .sort((a, b) => a.addedSeq - b.addedSeq)
    .map((d) => ({ entry: d.entry, addedSeq: d.addedSeq, revokedAtSeq: d.revokedAtSeq }));
}

export async function revokeDevice(opts: { address: string; pin: string }): Promise<void> {
  await deviceBoot();
  if (!KS.unlocked) throw new DeviceLockedError();
  await verifyPin(opts.pin);
  const address = opts.address.toLowerCase();
  if (address === KS.unlocked!.device.address) throw new Error('cannot-revoke-self');
  const state = await loadSigchain(KS.unlocked!.accountId);
  const link = await buildRevokeLink(state, KS.unlocked!.device, address);
  await storeLink(link);
}

export { checkBackupPassphrase };

/* ------------------------------------------------------------------ */
/* Device linking (M1d)                                                */
/* ------------------------------------------------------------------ */

/** Store a sigchain link received over the LAN link channel and refresh
 * the affected account's cached state. */
export async function storeSigchainLink(link: SignedObject<SigchainLinkData>) {
  await storeLink(link);
}

/** All accepted sigchain links for an account — the bundle content sent
 * to a linking device. */
export async function getChainLinks(accountId: string) {
  return chainLinks(accountId);
}

/** The account's profile record, so a linking device starts with the
 * display name already known. */
export async function getProfileRecord(accountId: string) {
  const store = await storage();
  const profiles = await store.query<{ id?: string }>('profile', { id: accountId });
  return profiles[0] ?? null;
}

/** Mode B finalize: a desktop that joined from a phone. Links + profile
 * are already verified against the chain by the caller. Writes the key
 * file sealed with the PIN chosen during /api/link/start, stores state,
 * and unlocks. Refuses if an account already exists. */
export async function finalizeLinkedAccount(opts: {
  devicePrivateKey: string;
  pin: string;
  deviceLabel: string;
  displayName: string;
  accountId: string;
  links: SignedObject<SigchainLinkData>[];
  profile: SignedObject<unknown> | null;
}) {
  if (await readKeyFile()) throw new Error('account-exists');
  const device = deviceKeyFromPrivate(opts.devicePrivateKey as `0x${string}`);
  const kf = await sealPrivateKey(device, opts.accountId, opts.pin);
  await writeKeyFile(kf);
  await writeJsonAtomic(STATE_FILE, {
    displayName: opts.displayName,
    deviceLabel: opts.deviceLabel,
  });
  const store = await storage();
  for (const link of opts.links) await store.put(link);
  invalidateSigchainCache(opts.accountId);
  if (opts.profile) await store.put(opts.profile);
  KS.unlocked = { device, accountId: opts.accountId, displayName: opts.displayName };
  await publishProfile(opts.accountId, opts.displayName).catch(() => {});
  return status();
}
