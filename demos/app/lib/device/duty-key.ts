/**
 * ADR 076: the per-device DUTY key. A second secp256k1 keypair the node
 * can use while the device is locked — it may only author duty records
 * (DUTY_TYPES in the shared engine): panel keys, token issues, tally
 * seals/shares, decision closes and governance stage polls. It cannot
 * vote, post, propose, read private content or change the account.
 *
 * Storage: `<DEMOS_DATA_DIR>/duty-key.json`. On Windows the private key
 * is protected with DPAPI (CurrentUser scope) — readable while the OS
 * user is signed in, without the demOS PIN. Elsewhere (and under Jest)
 * the file is plaintext with `unprotected: true`. The file is created
 * on the first unlocked session after 0.1.6 (see ensureDutyKey) — a
 * locked device with no file has no duty identity and behaves exactly
 * as a locked 0.1.5 device.
 */
import path from 'node:path';
import fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { secp256k1 } from '@noble/curves/secp256k1';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { sha256 } from '@noble/hashes/sha256';
import { hkdf } from '@noble/hashes/hkdf';
import { utf8ToBytes } from '@noble/hashes/utils';
import { generateDeviceKey, deviceKeyFromPrivate } from '../../../lib/core/identity/keys';
import { getUnlocked } from './keystore';

const FILE = 'duty-key.json';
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
  /** true on platforms without DPAPI (and under Jest). */
  unprotected?: boolean;
}

interface DutyKeyFile {
  v: 1;
  accountId: string;
  deviceAddress: string;
  /** base64 — DPAPI blob on Windows, raw private-key base64 otherwise */
  key: string;
  unprotected?: boolean;
}

/* ----------------------------- platform ----------------------------- */

const isTest = () => process.env.JEST_WORKER_ID !== undefined;

/** DPAPI via PowerShell, once per process — the result is cached in
 *  memory, so a locked session does not shell out per read. */
function dpapi(direction: 'Protect' | 'Unprotect', b64: string): string {
  const script = [
    `Add-Type -AssemblyName System.Security`,
    `[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${direction}([Convert]::FromBase64String('${b64}'), $null, 'CurrentUser'))`,
  ].join('\r\n');
  const out = execFileSync(
    'powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '-'],
    { input: script, encoding: 'utf8', timeout: 15_000 },
  ).trim();
  if (!out) throw new Error(`DPAPI ${direction} produced no output`);
  return out;
}

function useDpapi(): boolean {
  return process.platform === 'win32' && !isTest();
}

/* ------------------------------- file ------------------------------- */

function file(): string {
  const base = path.join(process.env.DEMOS_DATA_DIR || '.data', FILE);
  if (!isTest()) return base;
  // Jest: each impersonated device is a different device — namespace the
  // file per signer so one account's duty key can't serve another's.
  const ts = (globalThis as any).__demosStorage?.testSigner;
  const priv = ts?.privateKey ?? getUnlocked()?.device.privateKey;
  const tag = priv ? hexOf(sha256(hexKey(priv))).slice(0, 16) : 'locked';
  return base.replace(/\.json$/, `-${tag}.json`);
}

function hexKey(k: string): Uint8Array {
  const hex = k.startsWith('0x') ? k.slice(2) : k;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function hexOf(b: Uint8Array): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

function toDutyKey(f: DutyKeyFile, privateKey: string): DutyKey {
  const device = deviceKeyFromPrivate(privateKey);
  return {
    accountId: f.accountId,
    deviceAddress: f.deviceAddress,
    privateKey: device.privateKey,
    address: device.address,
    pubKey: bytesToHex(secp256k1.getPublicKey(hexToBytes(device.privateKey.slice(2)), false)),
    did: device.did,
    unprotected: f.unprotected === true,
  };
}

let cache: { file: string; key: DutyKey | null } | null = null;

/** The stored duty key, decrypting once per process. Null when absent
 *  or undecryptable — callers treat that as "no duty identity". */
export async function loadDutyKey(): Promise<DutyKey | null> {
  if (cache?.file === file()) return cache.key;
  let f: DutyKeyFile;
  try {
    f = JSON.parse(await fs.readFile(file(), 'utf8'));
  } catch {
    cache = { file: file(), key: null };
    return null;
  }
  if (f?.v !== 1 || typeof f.key !== 'string') return null;
  try {
    const b64 = f.unprotected === true ? f.key : dpapi('Unprotect', f.key);
    const privateKey = `0x${Buffer.from(b64, 'base64').toString('utf8').replace(/^0x/, '')}`;
    const key = toDutyKey(f, privateKey);
    cache = { file: file(), key };
    return key;
  } catch {
    return null;
  }
}

async function writeDutyKey(key: DutyKey): Promise<void> {
  const raw = Buffer.from(key.privateKey.replace(/^0x/, ''), 'utf8').toString('base64');
  const protectedFile = useDpapi();
  const f: DutyKeyFile = {
    v: 1,
    accountId: key.accountId,
    deviceAddress: key.deviceAddress,
    key: protectedFile ? dpapi('Protect', raw) : raw,
    ...(protectedFile ? {} : { unprotected: true }),
  };
  const p = file();
  await fs.mkdir(path.dirname(p), { recursive: true });
  const tmp = `${p}.${process.pid}-${Math.random().toString(36).slice(2)}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(f), { mode: 0o600 });
  await fs.rename(tmp, p);
  cache = { file: p, key };
}

/** Test hook: an explicit duty key for the current test signer. */
let testDutyKey: DutyKey | null = null;
export function _setDutyKeyForTests(key: DutyKey | null): void {
  if (isTest()) testDutyKey = key;
}

/** Synchronous view of the duty key — the already-loaded cache (and
 *  the deterministic Jest derivation). Callers needing a guarantee the
 *  file was read await getDutyKey() first, which warms this cache. */
export function getDutyKeySync(): DutyKey | null {
  if (isTest()) {
    if (testDutyKey) return testDutyKey;
    const ts = (globalThis as any).__demosStorage?.testSigner;
    const priv = ts?.privateKey ?? getUnlocked()?.device.privateKey;
    if (!priv) return null;
    const device = deviceKeyFromPrivate(priv);
    const accountId = ts?.accountId ?? getUnlocked()?.accountId;
    if (!accountId) return null;
    const dk = deviceKeyFromPrivate(
      `0x${hexOf(hkdf(sha256, hexKey(priv), undefined, JEST_INFO, 32))}`);
    return {
      accountId, deviceAddress: device.address,
      privateKey: dk.privateKey, address: dk.address,
      pubKey: bytesToHex(secp256k1.getPublicKey(hexToBytes(dk.privateKey.slice(2)), false)),
      did: dk.did, unprotected: true,
    };
  }
  return cache?.file === file() ? cache.key : null;
}

/**
 * The device's duty keypair when it exists. Under Jest the key is
 * derived deterministically from the impersonated device key (or the
 * explicit test override) so suites need no file plumbing; production
 * reads (and lazily creates while unlocked) the DPAPI/plaintext file.
 */
export async function getDutyKey(): Promise<DutyKey | null> {
  if (isTest()) return getDutyKeySync() ?? loadDutyKey();
  return loadDutyKey();
}

/**
 * First unlocked session after 0.1.6 (and after account create/link):
 * create + persist the duty key if missing. Returns the key, or null
 * while locked (a locked session can only READ an existing file).
 */
export async function ensureDutyKey(): Promise<DutyKey | null> {
  if (isTest()) return getDutyKey();
  const existing = await loadDutyKey();
  if (existing) return existing;
  const u = getUnlocked();
  if (!u) return null;
  const dk = generateDeviceKey();
  const key: DutyKey = {
    accountId: u.accountId,
    deviceAddress: u.device.address,
    privateKey: dk.privateKey,
    address: dk.address,
    pubKey: bytesToHex(secp256k1.getPublicKey(hexToBytes(dk.privateKey.slice(2)), false)),
    did: dk.did,
    unprotected: !useDpapi(),
  };
  await writeDutyKey(key);
  return key;
}

/** True while a duty key is available (created while unlocked, readable
 *  now). */
export async function hasDutyKey(): Promise<boolean> {
  return (await getDutyKey()) !== null;
}

let published = false;

/** First unlocked session after 0.1.6 (and account create/link): create
 *  the duty key if missing, then publish/replace the `duty-key` record —
 *  a device-signed, public record that binds `dutyAddress` to this
 *  device so every replica can authorize duty-signed records. Once per
 *  process; failures reset the flag so the next tick retries. */
export async function ensureDutyKeyPublished(): Promise<void> {
  if (published) return;
  published = true;
  try {
    const dk = await ensureDutyKey();
    if (!dk) { published = false; return; }
    const { serverView } = await import('../records/server-view');
    const { writeRecord } = await import('../records/write');
    const id = `duty-key|${dk.deviceAddress}`;
    const head = await serverView.head('duty-key', id).catch(() => undefined);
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
