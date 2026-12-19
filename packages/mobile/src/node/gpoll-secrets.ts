/**
 * ADR 046 (H3): mobile port of demos/app/lib/gpolls/secrets.ts — LOCAL
 * global-poll secrets: the account's LSAG poll secret and the relay
 * outbox of signed gpoll-answer records. Same protection as the M4b
 * voter secrets: never synced, never logged, never returned by any
 * API; the only exposure is the encrypted `pollSecret` backup field
 * and the `poll-key` wraps (ECDH-sealed to each live device).
 *
 * Storage: one AsyncStorage doc `demos.gpoll-secrets`, encrypted as
 * XChaCha20-Poly1305 under key = HKDF-SHA256(device private key, no
 * salt, info "demos-gpoll-secrets-v1") — identical construction to
 * node/secrets.ts, so the doc decrypts only while this device is
 * unlocked; a locked device skips the custody tick instead of
 * touching it.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { xchacha20poly1305 } from '@noble/ciphers/chacha';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha256';
import { randomBytes, utf8ToBytes } from '@noble/hashes/utils';
import { getUnlocked, onLock } from './account';
import { SecretsUnreadable } from './secrets';

const INFO = utf8Bytes('demos-gpoll-secrets-v1');
const KEY_BASE = 'demos.gpoll-secrets';

function utf8Bytes(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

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
  return getUnlocked()?.device.privateKey ?? null;
}

const docId = () => {
  // One install = one account/device, so production uses a single doc.
  // Under Jest each impersonated signer IS a different device — the doc
  // is namespaced per signer or one account's write would clobber
  // another's (same namespacing as node/secrets.ts).
  if (!process.env.JEST_WORKER_ID) return KEY_BASE;
  const priv = signerPriv();
  const tag = priv ? hexOf(sha256(hexKey(priv))).slice(0, 16) : 'locked';
  return `${KEY_BASE}-${tag}`;
};

function docKey(): Uint8Array | null {
  const priv = signerPriv();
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
 *  SecretsUnreadable on a present-but-broken doc — never swallowed. */
async function readDoc(): Promise<GpollSecrets> {
  const key = docKey();
  if (!key) return {};
  let raw: { nonce: string; ct: string };
  try {
    const item = await AsyncStorage.getItem(docId());
    if (item === null) return {};
    raw = JSON.parse(item);
  } catch {
    console.warn('[gpoll-secrets] doc unreadable — leaving untouched');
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
  // Resolve key + doc id ONCE: a signer switch mid-flight must not land
  // this ciphertext in the other signer's doc (the read would fail
  // decrypt as secrets-unreadable).
  const key = docKey();
  const id = docId();
  if (!key) throw new Error('device-locked');
  const nonce = randomBytes(24);
  const ct = xchacha20poly1305(key, nonce, new Uint8Array(0))
    .encrypt(utf8Bytes(JSON.stringify(doc)));
  // Serialized: an answer can overlap a custody tick.
  const job = writeQueue.then(() =>
    AsyncStorage.setItem(id, JSON.stringify({ nonce: hexOf(nonce), ct: hexOf(ct) })));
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

/** True while the secrets key can be derived (unlocked device). */
export function gpollSecretsUnlocked(): boolean {
  return docKey() !== null;
}

/** The decrypted doc, or {} when absent/locked. */
export async function getGpollSecrets(): Promise<GpollSecrets> {
  return readDoc();
}

/** Test-only: the AsyncStorage key the current signer's doc lives under. */
export function gpollSecretsDocId(): string { return docId(); }

/** Atomic read→patch→write on the doc (per-doc mutex). */
export async function updateGpollSecrets(
  patch: (cur: GpollSecrets) => GpollSecrets,
): Promise<GpollSecrets> {
  return mutex(docId(), async () => {
    const doc = await readDoc();
    const next = patch(doc);
    await writeDoc(next);
    return next;
  });
}

/* ----------------- "successful sync pull since unlock" -----------------
 * The custody rules gate key creation/re-publication on having seen the
 * network once since unlock. node.ts's pullPeer calls
 * noteSuccessfulPull() on every successful peer pull; account.lock()
 * re-baselines the session via onLock (registered below — importing this
 * module from account.ts would be a cycle). */

let pullCount = 0;
let lockSeq = 0;

/** node.ts calls this on every successful peer pull. */
export function noteSuccessfulPull(): void {
  pullCount += 1;
}

onLock(() => { lockSeq += 1; });

/* A session = this account on this device since the last lock. The first
 * tick of a session snapshots the pull counter; creation waits for a
 * pull AFTER that snapshot. */
let session: { key: string; pullsAtStart: number } | null = null;

function sessionStart(key: string): number {
  const k = `${key}|${lockSeq}`;
  if (session?.key !== k) session = { key: k, pullsAtStart: pullCount };
  return session.pullsAtStart;
}

/** True once at least one successful pull happened inside this session. */
export function syncedSinceUnlock(key: string): boolean {
  return pullCount > sessionStart(key);
}

/** Test hook: forget the session baseline (a new "unlock"). */
export function resetGpollSessionForTests(): void { session = null; }
