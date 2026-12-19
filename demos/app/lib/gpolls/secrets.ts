/**
 * ADR 046: LOCAL global-poll secrets — the account's LSAG poll secret and
 * the relay outbox of signed gpoll-answer records. Same protection as the
 * M4b voter secrets: never synced, never logged, never returned by any
 * API; the only exposure is the encrypted `pollSecret` backup field and
 * the `poll-key` wraps (ECDH-sealed to each live device).
 *
 * Storage: `gpoll-secrets.json` in DEMOS_DATA_DIR, encrypted as
 * XChaCha20-Poly1305 under key = HKDF-SHA256(device private key, no salt,
 * info "demos-gpoll-secrets-v1") — decrypts only while this device is
 * unlocked; a locked device skips the custody tick instead of touching it.
 */
import path from 'node:path';
import fs from 'node:fs/promises';
import { xchacha20poly1305 } from '@noble/ciphers/chacha';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha256';
import { randomBytes, utf8ToBytes } from '@noble/hashes/utils';
import { getUnlocked } from '../device/keystore';
import { SecretsUnreadable } from '../voting/secrets';

const INFO = utf8ToBytes('demos-gpoll-secrets-v1');
const FILE = 'gpoll-secrets.json';

/** A signed gpoll-answer waiting to come back through the relay — the
 *  record is never stored locally until it returns via sync. */
export interface GpollOutboxEntry {
  cid: string;
  record: unknown;
  firstSentAt?: number;
  lastSentAt?: number;
  /** Last send ATTEMPT (success or refusal) — throttles retries so a
   *  rejected POST waits the full interval like a delivered one;
   *  retrying every tick would keep the sender's own relay rate-limit
   *  bucket permanently full. */
  lastTriedAt?: number;
  attempts: number;
  /** Last engine validation of this entry (ms) — a live record is
   *  re-checked at most once per retry window so an un-sendable entry
   *  doesn't pay a signature verify every tick. */
  lastCheckedAt?: number;
}

export interface GpollSecrets {
  /** 64-hex LSAG secret x — never leaves the device except inside the
   *  `poll-key` wraps and the encrypted backup field. */
  secret?: string;
  /** The head cid + live-device pub list covered by the `poll-key`
   *  version THIS device last published. Wraps carry no device
   *  attribution — this is the only way to notice a same-count device
   *  swap (a revocation plus an addition) needing a re-wrap. */
  publishedCid?: string;
  publishedFor?: string[];
  /** The held head's pubKey isn't ours and no wrap unwraps — the race
   *  was lost and recovery failed. Answering stops until a head we can
   *  adopt lands. */
  conflict?: boolean;
  outbox?: GpollOutboxEntry[];
}

function signerPriv(): string | null {
  const ts = (globalThis as any).__demosStorage?.testSigner;
  return process.env.JEST_WORKER_ID && ts?.privateKey
    ? ts.privateKey
    : getUnlocked()?.device.privateKey ?? null;
}

const file = () => {
  // Same Jest namespacing as vote-secrets: each test signer is a
  // different device with its own doc.
  const base = path.join(process.env.DEMOS_DATA_DIR || '.data', FILE);
  if (!process.env.JEST_WORKER_ID) return base;
  const priv = signerPriv();
  const tag = priv ? hexOf(sha256(hexKey(priv))).slice(0, 16) : 'locked';
  return base.replace(/\.json$/, `-${tag}.json`);
};

function docKey(): Uint8Array | null {
  const ts = (globalThis as any).__demosStorage?.testSigner;
  const priv = process.env.JEST_WORKER_ID && ts?.privateKey
    ? ts.privateKey
    : getUnlocked()?.device.privateKey;
  if (!priv) return null;
  return hkdf(sha256, hexKey(priv), undefined, INFO, 32);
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

/** Whole decrypted doc; {} when absent or locked. Throws
 *  SecretsUnreadable on a present-but-broken file — never swallowed. */
async function readDoc(): Promise<GpollSecrets> {
  const key = docKey();
  if (!key) return {};
  let raw: { nonce: string; ct: string };
  try {
    raw = JSON.parse(await fs.readFile(file(), 'utf8'));
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === 'ENOENT') return {};
    console.warn('[gpoll-secrets] file unreadable — leaving untouched');
    throw new SecretsUnreadable();
  }
  try {
    const pt = xchacha20poly1305(key, hexKey(raw.nonce), new Uint8Array(0))
      .decrypt(hexKey(raw.ct));
    return JSON.parse(new TextDecoder().decode(pt)) as GpollSecrets;
  } catch {
    console.warn('[gpoll-secrets] decrypt/parse failed — leaving untouched');
    throw new SecretsUnreadable();
  }
}

let writeQueue: Promise<void> = Promise.resolve();

async function writeDoc(doc: GpollSecrets): Promise<void> {
  const key = docKey();
  if (!key) throw new Error('device-locked');
  // Resolve the key + path ONCE: a signer switch mid-flight must not land
  // this ciphertext in the other signer's file (that read would fail
  // decrypt as secrets-unreadable).
  const f = file();
  const nonce = randomBytes(24);
  const ct = xchacha20poly1305(key, nonce, new Uint8Array(0))
    .encrypt(utf8ToBytes(JSON.stringify(doc)));
  const dir = path.dirname(f);
  await fs.mkdir(dir, { recursive: true });
  const tmp = `${f}.${process.pid}-${Math.random().toString(36).slice(2)}.tmp`;
  const job = writeQueue.then(async () => {
    await fs.writeFile(tmp, JSON.stringify({ nonce: hexOf(nonce), ct: hexOf(ct) }), { mode: 0o600 });
    for (let attempt = 0; ; attempt++) {
      try {
        await fs.rename(tmp, f);
        return;
      } catch (e) {
        if (attempt >= 4) throw e;
        await new Promise((r) => setTimeout(r, 10 * (attempt + 1)));
      }
    }
  });
  writeQueue = job.catch(() => {});
  await job;
}

const mutexes = new Map<string, Promise<unknown>>();
function mutex<T>(f: string, job: () => Promise<T>): Promise<T> {
  const prev = mutexes.get(f) ?? Promise.resolve();
  const next = prev.then(job, job);
  mutexes.set(f, next.catch(() => {}));
  return next;
}

/** True while the secrets key can be derived (unlocked device or test signer). */
export function gpollSecretsUnlocked(): boolean {
  return docKey() !== null;
}

/** Null-equivalent when locked: the decrypted doc, or {}. */
export async function getGpollSecrets(): Promise<GpollSecrets> {
  return readDoc();
}

/** Test-only: the file the current signer's doc lives in. */
export function gpollSecretsFile(): string { return file(); }

/** Atomic read→patch→write on the doc (per-file mutex). */
export async function updateGpollSecrets(
  patch: (cur: GpollSecrets) => GpollSecrets,
): Promise<GpollSecrets> {
  return mutex(file(), async () => {
    const doc = await readDoc();
    const next = patch(doc);
    await writeDoc(next);
    return next;
  });
}

/* ----------------- "successful sync pull since unlock" ----------------- */
/* The custody rules gate key creation/re-publication on having seen the
 * network once since unlock. Counting pulls on the shared __demosStorage
 * global avoids a module cycle (hybrid-storage must not import this
 * file) and keeps the counter consistent across Next's per-route bundles. */

type Gs = { gpollPullCount?: number; gpollLockSeq?: number };
const gs = (): Gs =>
  (((globalThis as any).__demosStorage ??= {}) as unknown as Gs);

/** hybrid-storage calls this on every successful peer pull. */
export function noteSuccessfulPull(): void {
  gs().gpollPullCount = (gs().gpollPullCount ?? 0) + 1;
}

/** keystore.lock() calls this so a re-unlock re-baselines the sync wait. */
export function noteDeviceLocked(): void {
  gs().gpollLockSeq = (gs().gpollLockSeq ?? 0) + 1;
}

/* A session = this account on this device since the last lock. The first
 * tick of a session snapshots the pull counter; creation waits for a
 * pull AFTER that snapshot. */
let session: { key: string; pullsAtStart: number } | null = null;

/** Session boundary check + baseline. `key` = accountId|deviceAddress. */
function sessionStart(key: string): number {
  const k = `${key}|${gs().gpollLockSeq ?? 0}`;
  if (session?.key !== k) session = { key: k, pullsAtStart: gs().gpollPullCount ?? 0 };
  return session.pullsAtStart;
}

/** True once at least one successful pull happened inside this session. */
export function syncedSinceUnlock(key: string): boolean {
  return (gs().gpollPullCount ?? 0) > sessionStart(key);
}

/** Test hook: forget the session baseline (a new "unlock"). */
export function resetGpollSessionForTests(): void { session = null; }
