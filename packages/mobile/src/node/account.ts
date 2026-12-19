/**
 * Mobile device account — same model as the desktop keystore
 * (demos/app/lib/device/keystore.ts): one did:demos account per install,
 * a device key gated by Android Keystore (biometric/device credential)
 * or an app PIN with the same 5-failure doubling lockout.
 *
 * Secret storage: expo-secure-store `demos.device.v2.key`.
 * Non-secret state: AsyncStorage `demos.account.v2` and `demos.unlock.v1`.
 * The old v1 keys (demos.node.v1.identity, demos.node.v1.* records) are
 * deliberately left untouched and unused.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import * as LocalAuthentication from 'expo-local-authentication';
import {
  checkPin,
  createAccount as coreCreateAccount,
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
} from '../vendor/core/identity';
import type { DeviceEntry, DeviceKey, SigchainLinkData, SigchainState } from '../vendor/core/identity';
import type { SignedObject } from '../vendor/hybrid/storage/types';

const SECRET_KEY = 'demos.device.v2.key';
const ACCOUNT_KEY = 'demos.account.v2';
const UNLOCK_KEY = 'demos.unlock.v1';

const MAX_FAILURES = 5;
const BASE_LOCK_MS = 30_000;
const MAX_LOCK_MS = 3_600_000;

export type Protection = 'device-credential' | 'pin';

export interface AccountInfo {
  accountId: string;
  displayName: string;
  deviceLabel: string;
  protection: Protection;
  backupSavedAt?: string;
}

export interface AccountStatus {
  hasAccount: boolean;
  unlocked: boolean;
  accountId?: string;
  displayName?: string;
  deviceLabel?: string;
  protection?: Protection;
  backupSavedAt?: string;
  lockedUntil?: number;
}

export class UnlockError extends Error {
  readonly code: 'wrong-pin' | 'locked' | 'corrupt' | 'cancelled' | 'key-invalidated';
  readonly lockedUntil?: number;
  constructor(code: UnlockError['code'], lockedUntil?: number) {
    super(code);
    this.name = 'UnlockError';
    this.code = code;
    this.lockedUntil = lockedUntil;
  }
}

export interface Unlocked {
  device: DeviceKey;
  accountId: string;
  displayName: string;
}

// The app is single-process, so module-level state is safe here (unlike
// the Next server, which needed globalThis for per-route bundles).
let unlocked: Unlocked | null = null;
const sigchainCache = new Map<string, SigchainState>();

// Injected by node.ts to avoid a circular import.
let _store: {
  put(o: SignedObject<SigchainLinkData>): Promise<unknown>;
  store(o: Record<string, unknown>): Promise<SignedObject<unknown>>;
  query<T>(type: string, filters?: Record<string, unknown>): Promise<SignedObject<T>[]>;
};
export function _bindStorage(impl: typeof _store) {
  _store = impl;
}

// Lets node.ts queue stored links for push without account.ts importing it.
let linkStoredHook: ((link: SignedObject<SigchainLinkData>) => Promise<void> | void) | null = null;
export function onSigchainLinkStored(fn: typeof linkStoredHook) {
  linkStoredHook = fn;
}

// node.ts registers the sources that let backups carry sync origins and
// restores adopt them — same no-import pattern as the sigchain hook.
let backupPeerProvider: (() => { peer: string | null; candidates: { origin: string; lastSeen: number }[] }) | null = null;
export function setBackupPeerProvider(fn: typeof backupPeerProvider) {
  backupPeerProvider = fn;
}
let restorePeerAdopter: ((origins: string[]) => Promise<unknown>) | null = null;
export function setRestorePeerAdopter(fn: (origins: string[]) => Promise<unknown>) {
  restorePeerAdopter = fn;
}

export async function biometricAvailable(): Promise<boolean> {
  try {
    return (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
  } catch {
    return false;
  }
}

async function readJson<T>(key: string): Promise<T | null> {
  const raw = await AsyncStorage.getItem(key);
  return raw ? (JSON.parse(raw) as T) : null;
}

async function readAccount(): Promise<AccountInfo | null> {
  return readJson<AccountInfo>(ACCOUNT_KEY);
}

interface UnlockState {
  failures: number;
  lockedUntil?: number;
}

async function readUnlock(): Promise<UnlockState> {
  return (await readJson<UnlockState>(UNLOCK_KEY)) ?? { failures: 0 };
}

async function recordFailure(): Promise<UnlockState> {
  const s = await readUnlock();
  s.failures += 1;
  if (s.failures >= MAX_FAILURES) {
    s.lockedUntil = Date.now() + Math.min(BASE_LOCK_MS * 2 ** (s.failures - MAX_FAILURES), MAX_LOCK_MS);
  }
  await AsyncStorage.setItem(UNLOCK_KEY, JSON.stringify(s));
  return s;
}

async function resetFailures() {
  await AsyncStorage.setItem(UNLOCK_KEY, JSON.stringify({ failures: 0 }));
}

function assertNotLockedOut(s: UnlockState) {
  if (s.lockedUntil && s.lockedUntil > Date.now()) throw new UnlockError('locked', s.lockedUntil);
}

/* ------------------------------ secrets ------------------------------ */

async function sealPrivateKey(device: DeviceKey, protection: Protection, pin?: string): Promise<void> {
  if (protection === 'device-credential') {
    await SecureStore.setItemAsync(SECRET_KEY, device.privateKey, { requireAuthentication: true });
    return;
  }
  if (!pin || !checkPin(pin)) throw new UnlockError('wrong-pin');
  const wrapped = await wrapSecret(device.privateKey, pin);
  await SecureStore.setItemAsync(SECRET_KEY, wrapped);
}

async function openSecret(account: AccountInfo, pin?: string): Promise<DeviceKey> {
  let raw: string | null;
  if (account.protection === 'device-credential') {
    try {
      // One prompt: SecureStore gates the read itself.
      raw = await SecureStore.getItemAsync(SECRET_KEY, {
        requireAuthentication: true,
        authenticationPrompt: 'Unlock demOS',
      });
    } catch (e) {
      const msg = String(e);
      if (/cancel/i.test(msg)) throw new UnlockError('cancelled');
      // Android invalidated the Keystore key (new fingerprint enrolled or
      // screen lock removed) — the key is unrecoverable by design.
      throw new UnlockError('key-invalidated');
    }
  } else {
    raw = await SecureStore.getItemAsync(SECRET_KEY);
  }
  if (!raw) throw new UnlockError('corrupt');
  let hex: string;
  if (account.protection === 'device-credential') {
    hex = raw.startsWith('0x') ? raw : `0x${raw}`;
  } else {
    if (!pin) throw new UnlockError('wrong-pin');
    hex = `0x${await unwrapSecret(raw, pin)}`;
  }
  const device = deviceKeyFromPrivate(hex);
  return device;
}

/* ------------------------------ public API ------------------------------ */

export async function getAccountStatus(): Promise<AccountStatus> {
  const account = await readAccount();
  const u = await readUnlock();
  const lockedUntil = u.lockedUntil && u.lockedUntil > Date.now() ? u.lockedUntil : undefined;
  if (!account) return { hasAccount: false, unlocked: false, lockedUntil };
  return {
    hasAccount: true,
    unlocked: unlocked !== null,
    accountId: account.accountId,
    displayName: account.displayName,
    deviceLabel: account.deviceLabel,
    protection: account.protection,
    backupSavedAt: account.backupSavedAt,
    lockedUntil,
  };
}

export function getUnlocked(): Unlocked | null {
  return unlocked;
}

export async function cacheDisplayName(name: string): Promise<void> {
  const u = unlocked;
  if (!u) throw new Error('device-locked');
  const account = await readAccount();
  if (account?.accountId === u.accountId) {
    await AsyncStorage.setItem(ACCOUNT_KEY, JSON.stringify({ ...account, displayName: name }));
  }
  if (unlocked === u) unlocked = { ...u, displayName: name };
}

/** Test-only: impersonate an unlocked device (JEST_WORKER_ID required)
 *  — the SecureStore/biometric path can't run under Jest. */
export function _setUnlockedForTests(u: Unlocked | null): void {
  if (process.env.JEST_WORKER_ID) unlocked = u;
}

// Registered by modules that must re-baseline per-unlock-session state
// (gpoll-secrets' successful-pull gate) — same no-import pattern as the
// sigchain/backup hooks above.
const lockHooks: (() => void)[] = [];
export function onLock(fn: () => void) {
  lockHooks.push(fn);
}

export function lock() {
  unlocked = null;
  for (const fn of lockHooks) fn();
}

/** Unrecoverable device-key loss (keystore invalidation, corrupt or missing
 *  wrapped secret): the UI should route to backup/link recovery, not "Wrong PIN". */
export function isUnrecoverableUnlockError(e: unknown): boolean {
  return e instanceof UnlockError && (e.code === 'key-invalidated' || e.code === 'corrupt');
}

export async function unlock(pin?: string): Promise<Unlocked> {
  const s = await readUnlock();
  assertNotLockedOut(s);
  const account = await readAccount();
  if (!account) throw new UnlockError('corrupt');
  try {
    const device = await openSecret(account, pin);
    await resetFailures();
    unlocked = { device, accountId: account.accountId, displayName: account.displayName };
    // ADR 075/076: joins that landed while we were locked never got a
    // community-key wrap (rekey needs the account key). Reissue wraps
    // for any private community we own — best-effort.
    void (async () => {
      try {
        const { _storage, engineView, resetPullState } = await import('./node');
        const { reconcileCommunityKeyWraps } = await import('./envelopes');
        const { writeRecord } = await import('./write');
        // While locked the envelope overlay projected nothing, so
        // envelope-scoped records may have been skipped — replay.
        resetPullState();
        await reconcileCommunityKeyWraps(
          _storage, engineView(),
          { accountId: account.accountId, privateKey: device.privateKey, did: device.did },
          (data) => writeRecord(data as never),
        );
      } catch { /* rekey is best-effort */ }
    })();
    return unlocked;
  } catch (e) {
    if (e instanceof UnlockError) throw e;
    await recordFailure();
    throw new UnlockError('wrong-pin');
  }
}

export function invalidateSigchainCache(accountId?: string) {
  if (accountId) sigchainCache.delete(accountId);
  else sigchainCache.clear();
}

export async function loadSigchain(accountId: string): Promise<SigchainState> {
  const cached = sigchainCache.get(accountId);
  if (cached) return cached;
  const links = await _store.query<SigchainLinkData>('sigchain-link', { accountId });
  const state = await resolveSigchain(links as SignedObject<SigchainLinkData>[]);
  if (sigchainCache.size >= 500) {
    const oldest = sigchainCache.keys().next().value;
    if (oldest !== undefined) sigchainCache.delete(oldest);
  }
  sigchainCache.set(accountId, state);
  return state;
}

async function storeLink(link: SignedObject<SigchainLinkData>) {
  await _store.put(link);
  invalidateSigchainCache(link.data.accountId);
  await linkStoredHook?.(link);
}

async function publishProfile(accountId: string, displayName: string) {
  const now = Date.now();
  await _store.store({
    type: 'profile',
    id: accountId,
    authorId: accountId,
    did: accountId,
    name: displayName,
    createdAt: now,
    updatedAt: now,
  });
}

export async function createAccount(opts: {
  displayName: string;
  deviceLabel: string;
  pin?: string;
}): Promise<AccountStatus> {
  if (await readAccount()) throw new Error('account-exists');
  const protection: Protection = (await biometricAvailable()) ? 'device-credential' : 'pin';
  const { accountId, device, genesis } = await coreCreateAccount({
    label: opts.deviceLabel,
    platform: 'android',
  });
  await sealPrivateKey(device, protection, opts.pin);
  // 5h: a blank nickname becomes the generated "User XXXXX" — it is the
  // account's own generated name, so the profile validator allows it.
  const { generatedName } =
    require('../vendor/core/identity/names') as typeof import('../vendor/core/identity/names');
  const displayName = opts.displayName.trim() || generatedName(accountId);
  const info: AccountInfo = {
    accountId,
    displayName,
    deviceLabel: opts.deviceLabel,
    protection,
  };
  await AsyncStorage.setItem(ACCOUNT_KEY, JSON.stringify(info));
  await storeLink(genesis);
  unlocked = { device, accountId, displayName };
  await publishProfile(accountId, displayName);
  return getAccountStatus();
}

export async function restoreFromBackup(opts: {
  fileText: string;
  passphrase: string;
  deviceLabel: string;
  pin?: string;
}): Promise<AccountStatus> {
  if (await readAccount()) throw new Error('account-exists');
  const payload = await openBackup(opts.fileText, opts.passphrase);
  for (const link of payload.links) await _store.put(link as SignedObject<SigchainLinkData>);
  invalidateSigchainCache(payload.accountId);
  const state = await loadSigchain(payload.accountId);
  const device = generateDeviceKey();
  const entry: DeviceEntry = {
    address: device.address,
    label: opts.deviceLabel,
    platform: 'android',
    addedAt: new Date().toISOString(),
  };
  const recoveryKey = deviceKeyFromPrivate(payload.recoveryPrivateKey);
  const link = await recoverAccount(state, recoveryKey, entry);
  await storeLink(link);
  const protection: Protection = (await biometricAvailable()) ? 'device-credential' : 'pin';
  await sealPrivateKey(device, protection, opts.pin);
  const info: AccountInfo = {
    accountId: payload.accountId,
    displayName: payload.displayName,
    deviceLabel: opts.deviceLabel,
    protection,
    backupSavedAt: new Date().toISOString(),
  };
  await AsyncStorage.setItem(ACCOUNT_KEY, JSON.stringify(info));
  unlocked = { device, accountId: payload.accountId, displayName: payload.displayName };
  // ADR 046: the encrypted backup field carries the poll secret — store
  // it in the new device's gpoll secrets doc (needs `unlocked` set first).
  if (typeof payload.pollSecret === 'string') {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { updateGpollSecrets } = require('./gpoll-secrets') as typeof import('./gpoll-secrets');
      const pollSecret = payload.pollSecret;
      await updateGpollSecrets((cur) => ({ ...cur, secret: pollSecret }));
    } catch { /* best-effort — the custody tick can still create/adopt */ }
  }
  // A restore carries no link hosts — the backup's peer hints are the
  // only way this device finds the network. Best-effort like linking.
  if (payload.peers?.length) {
    try {
      if (restorePeerAdopter) await restorePeerAdopter(payload.peers);
    } catch { /* peer adoption is best-effort */ }
  }
  return getAccountStatus();
}

export async function exportBackup(passphrase: string): Promise<string> {
  if (!unlocked) throw new UnlockError('corrupt');
  const state = await loadSigchain(unlocked.accountId);
  const recoveryKey = generateDeviceKey();
  const link = await setRecovery(state, unlocked.device, recoveryKey.address);
  await storeLink(link);
  const links = await _store.query<SigchainLinkData>('sigchain-link', { accountId: unlocked.accountId });
  const provided = backupPeerProvider?.();
  const peers = provided
    ? [...new Set([
        ...(provided.peer ? [provided.peer] : []),
        ...[...provided.candidates].sort((a, b) => b.lastSeen - a.lastSeen).map((c) => c.origin),
      ])].slice(0, 5)
    : undefined;
  // ADR 046: thread the local poll secret into the encrypted backup.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { getGpollSecrets } = require('./gpoll-secrets') as typeof import('./gpoll-secrets');
  const pollSecrets = await getGpollSecrets().catch((): import('./gpoll-secrets').GpollSecrets | null => null);
  const pollSecret = pollSecrets?.secret;
  const text = await createBackup(
    {
      accountId: unlocked.accountId,
      recoveryPrivateKey: recoveryKey.privateKey,
      links: links as SignedObject<SigchainLinkData>[],
      displayName: unlocked.displayName,
      peers,
      ...(pollSecret ? { pollSecret } : {}),
    },
    passphrase,
  );
  return text;
}

/** Call only once the person confirms the exported file is stored somewhere safe. */
export async function markBackupSaved(): Promise<void> {
  const info = await readAccount();
  if (!info) throw new UnlockError('corrupt');
  info.backupSavedAt = new Date().toISOString();
  await AsyncStorage.setItem(ACCOUNT_KEY, JSON.stringify(info));
}

export async function listDevices() {
  if (!unlocked) throw new UnlockError('corrupt');
  const state = await loadSigchain(unlocked.accountId);
  return Object.values(state.devices)
    .sort((a, b) => a.addedSeq - b.addedSeq)
    .map((d) => ({ entry: d.entry, addedSeq: d.addedSeq, revokedAtSeq: d.revokedAtSeq }));
}

export async function revokeDevice(address: string): Promise<void> {
  if (!unlocked) throw new UnlockError('corrupt');
  const addr = address.toLowerCase();
  if (addr === unlocked.device.address) throw new Error('cannot-revoke-self');
  const state = await loadSigchain(unlocked.accountId);
  const link = await buildRevokeLink(state, unlocked.device, addr);
  await storeLink(link);
}

/* ------------------------------------------------------------------ */
/* Device linking (M1d)                                                */
/* ------------------------------------------------------------------ */

export async function storeSigchainLink(link: SignedObject<SigchainLinkData>) {
  await storeLink(link);
}

export async function getChainLinks(accountId: string) {
  return _store.query<SigchainLinkData>('sigchain-link', { accountId });
}

export async function getProfileRecord(accountId: string) {
  const profiles = await _store.query<{ id?: string }>('profile', { id: accountId });
  return profiles[0] ?? null;
}

/** Mode A finalize on the phone: links + profile already verified by
 * link.ts; stores them, seals the new device key, writes account state
 * and unlocks. */
export async function finalizeLinkedJoin(opts: {
  device: DeviceKey;
  deviceLabel: string;
  displayName: string;
  accountId: string;
  links: SignedObject<SigchainLinkData>[];
  profile: SignedObject<unknown> | null;
  protection: Protection;
  pin?: string;
}) {
  if (await readAccount()) throw new Error('account-exists');
  await sealPrivateKey(opts.device, opts.protection, opts.pin);
  const info: AccountInfo = {
    accountId: opts.accountId,
    displayName: opts.displayName,
    deviceLabel: opts.deviceLabel,
    protection: opts.protection,
  };
  await AsyncStorage.setItem(ACCOUNT_KEY, JSON.stringify(info));
  for (const link of opts.links) await _store.put(link);
  invalidateSigchainCache(opts.accountId);
  if (opts.profile) await _store.put(opts.profile as never);
  unlocked = { device: opts.device, accountId: opts.accountId, displayName: opts.displayName };
}
