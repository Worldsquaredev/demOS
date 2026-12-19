/**
 * ADR 076 mobile port of demos/app/lib/device/duty-key.ts: the
 * per-device DUTY key — a second secp256k1 keypair usable while the
 * device is locked. It may only author DUTY_TYPES records (the shared
 * engine enforces the scope): panel keys, token issues, tally
 * seals/shares, decision closes and governance stage polls. It cannot
 * vote, post, propose, read private groups or change the account.
 *
 * Storage: expo-secure-store `demos.duty-key` (a JSON blob — the store
 * holds strings, unlike the desktop file). Readable without the app
 * unlock: no requireAuthentication on this key — the device key keeps
 * its biometric/PIN gate, the duty key is deliberately the always-
 * available half. Under Jest the key derives deterministically from the
 * unlocked device key (SecureStore can't run there).
 */
import * as SecureStore from 'expo-secure-store';
import { secp256k1 } from '@noble/curves/secp256k1';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { sha256 } from '@noble/hashes/sha256';
import { hkdf } from '@noble/hashes/hkdf';
import { utf8ToBytes } from '@noble/hashes/utils';
import {
  generateDeviceKey, deviceKeyFromPrivate,
} from '../vendor/core/identity/keys';
import { getUnlocked } from './account';

const STORE_KEY = 'demos.duty-key';
const JEST_INFO = utf8ToBytes('demos-duty-key-jest-v1');

export interface DutyKey {
  accountId: string;
  deviceAddress: string;
  privateKey: string;
  /** lowercase 0x address — the signing `publicKey` on duty records */
  address: string;
  /** uncompressed SEC1 hex — published on the duty-key record */
  pubKey: string;
  did: string;
}

const isTest = () => process.env.JEST_WORKER_ID !== undefined;

function hexKey(k: string): Uint8Array {
  const hex = k.startsWith('0x') ? k.slice(2) : k;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function hexOf(b: Uint8Array): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

function toDutyKey(accountId: string, deviceAddress: string, privateKey: string): DutyKey {
  const device = deviceKeyFromPrivate(privateKey);
  return {
    accountId, deviceAddress,
    privateKey: device.privateKey, address: device.address,
    pubKey: bytesToHex(secp256k1.getPublicKey(hexToBytes(device.privateKey.slice(2)), false)),
    did: device.did,
  };
}

/** Test hook: an explicit duty key for the current impersonated device. */
let testDutyKey: DutyKey | null = null;
export function _setDutyKeyForTests(key: DutyKey | null): void {
  if (isTest()) testDutyKey = key;
}

/** Jest: one deterministic duty key per unlocked device — a locked
 *  device (no unlocked key) has none unless the test set it. */
function jestDutyKey(): DutyKey | null {
  if (testDutyKey) return testDutyKey;
  const u = getUnlocked();
  if (!u) return null;
  const dk = deviceKeyFromPrivate(
    `0x${hexOf(hkdf(sha256, hexKey(u.device.privateKey), undefined, JEST_INFO, 32))}`);
  return {
    accountId: u.accountId, deviceAddress: u.device.address,
    privateKey: dk.privateKey, address: dk.address,
    pubKey: bytesToHex(secp256k1.getPublicKey(hexToBytes(dk.privateKey.slice(2)), false)),
    did: dk.did,
  };
}

let cache: DutyKey | null | undefined;

/** Synchronous view of the duty key — the already-loaded cache (and
 *  the deterministic Jest derivation). Callers needing a guarantee the
 *  store was read await getDutyKey() first, which warms this cache. */
export function getDutyKeySync(): DutyKey | null {
  if (isTest()) return jestDutyKey();
  return cache ?? null;
}

/** The stored duty key — null when absent. Readable while the app is
 *  locked (SecureStore has no auth prompt on this key). */
export async function getDutyKey(): Promise<DutyKey | null> {
  if (isTest()) return jestDutyKey();
  if (cache !== undefined) return cache;
  try {
    const raw = await SecureStore.getItemAsync(STORE_KEY);
    if (!raw) { cache = null; return null; }
    const f = JSON.parse(raw) as { accountId: string; deviceAddress: string; privateKey: string };
    if (typeof f?.privateKey !== 'string') { cache = null; return null; }
    cache = toDutyKey(f.accountId, f.deviceAddress, f.privateKey);
    return cache;
  } catch {
    cache = null;
    return null;
  }
}

/**
 * First unlocked session after 0.1.6 (and account create/link): create
 * + persist the duty key if missing. Null while locked — a locked app
 * can only read an existing key.
 */
export async function ensureDutyKey(): Promise<DutyKey | null> {
  if (isTest()) return jestDutyKey();
  const existing = await getDutyKey();
  if (existing) return existing;
  const u = getUnlocked();
  if (!u) return null;
  const dk = generateDeviceKey();
  const key = toDutyKey(u.accountId, u.device.address, dk.privateKey);
  await SecureStore.setItemAsync(STORE_KEY, JSON.stringify({
    accountId: key.accountId, deviceAddress: key.deviceAddress,
    privateKey: key.privateKey,
  }));
  cache = key;
  return key;
}

let published = false;

/** First unlocked session: create the duty key if missing, then
 *  publish/replace the device-signed `duty-key` record binding
 *  `dutyAddress` to this device. Once per process; failures re-arm. */
export async function ensureDutyKeyPublished(): Promise<void> {
  if (published) return;
  published = true;
  try {
    const dk = await ensureDutyKey();
    if (!dk) { published = false; return; }
    // Static imports: called only here at runtime, so the
    // duty-key → write → node → duty-key cycle resolves by then.
    const { nodeView } = require('./node-view') as typeof import('./node-view');
    const { writeRecord } = require('./write') as typeof import('./write');
    const id = `duty-key|${dk.deviceAddress}`;
    const head = await nodeView().head('duty-key', id).catch(() => undefined);
    if (head?.data?.dutyAddress === dk.address) return;
    await writeRecord({
      type: 'duty-key', id,
      deviceAddress: dk.deviceAddress,
      dutyAddress: dk.address,
      dutyPubKey: dk.pubKey,
    }, head ? { previousCid: head.cid } : {});
  } catch (e) {
    published = false;
    console.warn('[duty-key] publish failed:', (e as Error)?.message);
  }
}

/** Test hook: re-arm the once-per-process publish. */
export function _resetDutyKeyPublishedForTests(): void {
  if (isTest()) published = false;
}
