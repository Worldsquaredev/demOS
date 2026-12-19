/**
 * M4b (ADR 037): LOCAL anonymous-vote secrets — blind factors, ballot
 * private keys, panel BLS keys and the voter's own choice. This file is
 * never synced, never logged and never returned over the wire; the only
 * exposure is the caller's own choice/receipt via the own-vote GET.
 *
 * ADR 076 split — two encrypted docs:
 *   v1 `vote-secrets.json` — device-keyed (HKDF-SHA256(device private
 *     key, info "demos-vote-secrets-v1")): `choice`, `keyByCid` and
 *     `keysByRev` only — what your vote IS stays behind the device PIN.
 *   v2 `vote-secrets-duty.json` — duty-keyed (same KDF from the duty
 *     private key, info "demos-vote-secrets-v2"): panel secrets, ballot
 *     keys, token requests/issues, outbox, flags, timings and the
 *     precomputed sealed ballot — everything a LOCKED device needs to
 *     keep doing panel/voting duty. It never holds the choice or a
 *     reveal key.
 * The first unlocked access migrates a legacy all-in-one v1 doc into
 * the split, idempotently and without loss. Neither doc is ever
 * written when it could not first be read.
 */
import path from 'node:path';
import fs from 'node:fs/promises';
import { xchacha20poly1305 } from '@noble/ciphers/chacha';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha256';
import { randomBytes, utf8ToBytes } from '@noble/hashes/utils';
import { getUnlocked } from '../device/keystore';
import { getDutyKey } from '../device/duty-key';

const INFO = utf8ToBytes('demos-vote-secrets-v1');
const INFO_V2 = utf8ToBytes('demos-vote-secrets-v2');
const FILE = 'vote-secrets.json';
const FILE_V2 = 'vote-secrets-duty.json';

export interface VoteRequest {
  panelId: string;
  /** Blinding scalar, hex — needed to unblind the issue when it arrives. */
  r: string;
  blinded: string;
  requestedAt: number;
  /** False while the token-request record hasn't reached the store —
   *  secrets persist BEFORE publish so a crash never strands an
   *  unrecoverable blinded request. */
  published?: boolean;
}
export interface IssuedShare { panelId: string; sig: string }

/** M4b-4: a signed anon record waiting to come back through the relay.
 *  The record is never in the local store until it returns via sync —
 *  it lives only inside this encrypted secrets doc meanwhile. */
export interface OutboxEntry {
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

/** Fields of VoterSecrets that live ONLY in the account-keyed (v1)
 *  doc — everything else is duty material. */
// `choiceRev` stays in the duty doc: the locked tick needs it to match
// `sealed.forChoiceRev`. The mid-tick `pending` guard compares the
// CURRENT merged doc inside the mutex, so a stale in-flight write
// cannot roll it back.
const ACCOUNT_VOTER_FIELDS = ['choice', 'keyByCid', 'keysByRev'] as const;

/** The voter's side of one anonymous vote. */
export interface VoterSecrets {
  role?: 'voter';
  ballotPrivKey: string;
  ballotKey: string;
  requests: VoteRequest[];
  issued: IssuedShare[];
  /** v1 only: the user's actual choice. */
  choice?: { selections?: string[]; ranking?: string[]; note?: string };
  /** Bumped on every POST/DELETE — a duty tick only clears `pending`
   *  when the doc still carries the choiceRev it submitted against. */
  choiceRev?: number;
  pending: boolean;
  /** Earliest time the ballot may be submitted (uniform random delay,
   *  persisted so restarts keep the same schedule). */
  submitAfter?: number;
  /** Earliest time the post-close reveal may go out. */
  revealAfter?: number;
  /** Withdrawal scheduled the same way (vote change → version). */
  withdraw?: boolean;
  /** Once >= t valid issues are held: the signers + aggregate token that
   *  every version of this ballot carries (engine keeps them immutable). */
  token?: { signers: string[]; aggSig: string };
  ballotCids: string[];
  /** v1 only: reveal keys by ballot cid. */
  keyByCid: Record<string, string>;
  /** v1 only: reveal keys by choiceRev — the key a precomputed `sealed`
   *  ciphertext was made with, before the ballot cid is known (the
   *  ballot may be signed while locked; the key never enters v2). */
  keysByRev?: Record<number, string>;
  /** v2: the sealed ballot fields precomputed at POST time (or on the
   *  first unlocked tick once the panel is known) — a locked tick can
   *  sign the anon-ballot without ever seeing the choice. */
  sealed?: {
    fields: {
      holders: string[];
      keyHash: string;
      nonce: string;
      ciphertext: string;
      shares: { holder: string; x: number; wraps: unknown[] }[];
    };
    forChoiceRev: number;
  };
  /** v2: ballot cids signed while locked, mapped to the choiceRev whose
   *  keyByRev entry holds the reveal key — consumed on unlock. */
  sealedSends?: { cid: string; rev: number }[];
  revealedCid?: string;
  /** M4b-4: signed anon-ballot/anon-reveal records travelling the 2-hop
   *  relay. Removed once the record is held locally (it came back
   *  through normal sync). */
  outbox?: OutboxEntry[];
  /** 5b/E sealed finality: the vote closed before the ballot arrived —
   *  it can never count (late ballots are refused). */
  notCounted?: boolean;
  /** This device's published token-requests no longer pair with its
   *  secrets — the voting key was lost and no token can complete. */
  keyLost?: boolean;
  /** Transient tick flag: outbox/ballot cids a re-vote replaced before
   *  they ever travelled. Never persisted — the merge reads it off the
   *  working snapshot and filters the stored doc. */
  droppedCids?: string[];
}

/** The panel member's side of one anonymous vote. */
export interface PanelSecrets {
  role?: 'panel';
  blsSk: string;
  blsPk: string;
  pop: string;
}

export interface VoteSecrets {
  voter?: VoterSecrets;
  panel?: PanelSecrets;
  /** 5b/F: this member was already reminded about this vote's close. */
  remindedAt?: number;
}

type Store = Record<string, VoteSecrets>;

/** Strip a voter doc down to account-keyed (v1) fields. */
function accountSlice(v?: VoterSecrets): Partial<VoterSecrets> | undefined {
  if (!v) return undefined;
  const out: Partial<VoterSecrets> = {};
  for (const f of ACCOUNT_VOTER_FIELDS) {
    if (v[f] !== undefined) (out as any)[f] = v[f];
  }
  return Object.keys(out).length ? out : undefined;
}

/** Strip a voter doc down to duty (v2) fields — drops the v1 ones.
 *  Undefined when nothing but v1 fields remain, so callers can tell a
 *  slim doc from one still carrying duty state. */
function dutySlice(v?: VoterSecrets): VoterSecrets | undefined {
  if (!v) return undefined;
  const out = { ...v };
  for (const f of ACCOUNT_VOTER_FIELDS) delete (out as any)[f];
  return Object.keys(out).length ? (out as VoterSecrets) : undefined;
}

function signerPriv(): string | null {
  const ts = (globalThis as any).__demosStorage?.testSigner;
  return process.env.JEST_WORKER_ID && ts?.privateKey
    ? ts.privateKey
    : getUnlocked()?.device.privateKey ?? null;
}

const file = (which: 'v1' | 'v2') => {
  // One device = one file. Under Jest each test signer IS a different
  // device, so the doc is namespaced per signer — otherwise one
  // account's write would clobber another's (undecryptable → empty).
  const base = path.join(process.env.DEMOS_DATA_DIR || '.data',
    which === 'v1' ? FILE : FILE_V2);
  if (!process.env.JEST_WORKER_ID) return base;
  // The v2 doc is keyed (and thus named) by the duty key — the same file
  // must serve locked and unlocked sessions. v1 is named by the device
  // key (locked sessions never touch it anyway).
  const priv = which === 'v2'
    ? dutyPrivForTag() ?? signerPriv()
    : signerPriv() ?? dutyPrivForTag();
  const tag = priv ? hexOf(sha256(hexKey(priv))).slice(0, 16) : 'locked';
  return base.replace(/\.json$/, `-${tag}.json`);
};

let dutyTagPriv: string | null = null;
function dutyPrivForTag(): string | null {
  return dutyTagPriv;
}

/** The doc key for v1 (device key, unlocked only) or v2 (duty key,
 *  readable locked). Null when the key can't be derived — callers
 *  must NOT write over an unreadable doc. */
async function docKey(which: 'v1' | 'v2'): Promise<Uint8Array | null> {
  const ts = (globalThis as any).__demosStorage?.testSigner;
  if (which === 'v1') {
    const priv = process.env.JEST_WORKER_ID && ts?.privateKey
      ? ts.privateKey
      : getUnlocked()?.device.privateKey;
    if (!priv) return null;
    return hkdf(sha256, hexKey(priv), undefined, INFO, 32);
  }
  const duty = await getDutyKey();
  if (!duty) return null;
  dutyTagPriv = duty.privateKey;
  return hkdf(sha256, hexKey(duty.privateKey), undefined, INFO_V2, 32);
}

function hexKey(k: string): Uint8Array {
  const hex = k.startsWith('0x') ? k.slice(2) : k;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** The secrets file exists but cannot be decrypted/parsed — callers
 *  must NOT write over it (that would destroy every blinded request,
 *  ballot key and panel key inside). */
export class SecretsUnreadable extends Error {
  constructor() { super('secrets-unreadable'); }
}

/** Whole decrypted map; {} only when the file is absent. Throws
 *  SecretsUnreadable on a present-but-broken file — never swallowed.
 *  The key is mandatory: a locked device has no view of the store, and
 *  no caller may mistake that for an empty one. */
async function readAll(file: string, key: Uint8Array): Promise<Store> {
  let raw: { nonce: string; ct: string };
  try {
    raw = JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === 'ENOENT') return {};
    console.warn('[vote-secrets] file unreadable — leaving untouched');
    throw new SecretsUnreadable();
  }
  try {
    const pt = xchacha20poly1305(key, hexKey(raw.nonce), new Uint8Array(0))
      .decrypt(hexKey(raw.ct));
    // TextDecoder: app/node_modules pins an older @noble/hashes without
    // bytesToUtf8 (demos/lib resolves the newer one); this file is
    // server-side only.
    return JSON.parse(new TextDecoder().decode(pt)) as Store;
  } catch {
    console.warn('[vote-secrets] decrypt/parse failed — leaving untouched');
    throw new SecretsUnreadable();
  }
}

let writeQueue: Promise<void> = Promise.resolve();

async function writeAll(file: string, map: Store, key: Uint8Array): Promise<void> {
  const nonce = randomBytes(24);
  const ct = xchacha20poly1305(key, nonce, new Uint8Array(0))
    .encrypt(utf8ToBytes(JSON.stringify(map)));
  const dir = path.dirname(file);
  await fs.mkdir(dir, { recursive: true });
  // Serialized + unique tmp name: the route kicks a non-blocking duty
  // tick, so two writers can overlap.
  const tmp = `${file}.${process.pid}-${Math.random().toString(36).slice(2)}.tmp`;
  const job = writeQueue.then(async () => {
    await fs.writeFile(tmp, JSON.stringify({ nonce: hexOf(nonce), ct: hexOf(ct) }), { mode: 0o600 });
    // Windows AV/search indexing can briefly hold the just-written tmp
    // file — retry the rename before giving up.
    for (let attempt = 0; ; attempt++) {
      try {
        await fs.rename(tmp, file);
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

function hexOf(b: Uint8Array): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

const key = (kind: 'poll' | 'election', id: string) => `${kind}:${id}`;

/** True while the ACCOUNT (v1) secrets key can be derived — unlocked. */
export function secretsUnlocked(): boolean {
  const ts = (globalThis as any).__demosStorage?.testSigner;
  const priv = process.env.JEST_WORKER_ID && ts?.privateKey
    ? ts.privateKey
    : getUnlocked()?.device.privateKey;
  return !!priv;
}

/** Merge a v1 + v2 doc entry into one VoteSecrets view. */
function mergeEntry(id: string, v1: Store, v2: Store): VoteSecrets | null {
  const a = v1[id]; const b = v2[id];
  if (!a && !b) return null;
  const merged: VoteSecrets = { ...b, ...a };
  if (a?.voter || b?.voter) {
    merged.voter = { ...(b?.voter ?? {}), ...(a?.voter ?? {}) } as VoterSecrets;
  }
  return merged;
}

/** Idempotent split migration: a legacy v1 doc carrying duty fields is
 *  copied into v2 and slimmed to its v1 fields. Safe to call on every
 *  unlocked access; no-ops once both docs are in shape. */
async function migrateIfNeeded(
  k1: Uint8Array, k2: Uint8Array,
): Promise<void> {
  const v1 = await readAll(file('v1'), k1);
  const slim: Store = {};
  const duty: Store = {};
  let needs = false;
  for (const [id, entry] of Object.entries(v1)) {
    const accountVoter = accountSlice(entry.voter);
    const dutyVoter = dutySlice(entry.voter);
    const hasDuty = !!dutyVoter || !!entry.panel;
    const hasAccount = !!accountVoter;
    if (hasDuty) needs = true;
    if (hasAccount || hasDuty) {
      slim[id] = { remindedAt: entry.remindedAt };
      if (accountVoter) slim[id].voter = accountVoter as VoterSecrets;
      duty[id] = {};
      if (dutyVoter) duty[id].voter = dutyVoter;
      if (entry.panel) duty[id].panel = entry.panel;
      if (entry.remindedAt !== undefined) duty[id].remindedAt = entry.remindedAt;
    }
  }
  if (!needs) return;
  // Write v2 first: a crash before the slim leaves the fields in BOTH
  // docs — the next pass just retries the slim. The v2 half serializes
  // with locked-duty writers on the v2 mutex (callers already hold the
  // v1 mutex — the lock order is always v1 → v2).
  await mutex(file('v2'), async () => {
    const v2 = await readAll(file('v2'), k2);
    for (const [id, entry] of Object.entries(duty)) {
      const cur = v2[id] ?? {};
      v2[id] = {
        voter: cur.voter ?? entry.voter,
        panel: cur.panel ?? entry.panel,
        remindedAt: cur.remindedAt ?? entry.remindedAt,
      };
    }
    await writeAll(file('v2'), v2, k2);
  });
  await writeAll(file('v1'), slim, k1);
}

/** The merged view (unlocked only) — null when locked. */
export async function getVoteSecrets(
  kind: 'poll' | 'election', id: string,
): Promise<VoteSecrets | null> {
  const k1 = await docKey('v1');
  if (!k1) return null;
  const k2 = await docKey('v2');
  // Migration writes BOTH files — it must serialize with the updates it
  // could otherwise clobber (a stale slim landing after a committed
  // patch reverts the account doc).
  if (k2) await mutex(file('v1'), () => migrateIfNeeded(k1, k2));
  const v1 = await readAll(file('v1'), k1);
  const v2 = k2 ? await readAll(file('v2'), k2) : {};
  return mergeEntry(key(kind, id), v1, v2);
}

/** Per-file mutex: the whole read→patch→write is atomic, so a POSTed
 *  vote change can never be overwritten by a stale in-flight snapshot. */
const mutexes = new Map<string, Promise<unknown>>();
function mutex<T>(f: string, job: () => Promise<T>): Promise<T> {
  const prev = mutexes.get(f) ?? Promise.resolve();
  const next = prev.then(job, job);
  mutexes.set(f, next.catch(() => {}));
  return next;
}

/** Test-only: the file the current signer's v1 doc lives in. */
export function secretsFilePath(): string { return file('v1'); }
/** Test-only: the file the current signer's v2 (duty) doc lives in. */
export function dutySecretsFilePath(): string { return file('v2'); }

/**
 * Merge `patch` into the vote's secrets (created when absent) —
 * unlocked only. The patch sees the merged doc; the result is split
 * back across the two files (v1 fields only ever land in v1).
 */
export async function updateVoteSecrets(
  kind: 'poll' | 'election', id: string,
  patch: (cur: VoteSecrets) => VoteSecrets,
): Promise<VoteSecrets> {
  return mutex(file('v1'), async () => {
    const k1 = await docKey('v1');
    if (!k1) throw new Error('device-locked');
    const k2 = await docKey('v2');
    if (k2) await migrateIfNeeded(k1, k2);
    const v1 = await readAll(file('v1'), k1);
    const v2 = k2 ? await readAll(file('v2'), k2) : {};
    const k = key(kind, id);
    const merged = mergeEntry(k, v1, v2) ?? {};
    const next = patch(merged);
    // Split the result: duty fields → v2 (when a duty key exists;
    // without one the v2 doc cannot be written — keep them in v1 so
    // nothing is lost on pre-0.1.6 paths), account fields → v1.
    const dutyVoter = k2 ? dutySlice(next.voter) : next.voter;
    const accountVoter = accountSlice(next.voter);
    const v2next: VoteSecrets = {};
    if (dutyVoter) v2next.voter = dutyVoter;
    if (next.panel) v2next.panel = next.panel;
    if (next.remindedAt !== undefined) v2next.remindedAt = next.remindedAt;
    const v1next: VoteSecrets = {};
    if (accountVoter) v1next.voter = accountVoter as VoterSecrets;
    if (next.remindedAt !== undefined) v1next.remindedAt = next.remindedAt;
    if (k2) {
      v2[k] = v2next;
      await writeAll(file('v2'), v2, k2);
      v1[k] = v1next;
      await writeAll(file('v1'), v1, k1);
    } else {
      v1[k] = next;
      await writeAll(file('v1'), v1, k1);
    }
    return next;
  });
}

/* ------------------------- duty (locked) docs ------------------------- */

/** True while the duty (v2) doc's key can be derived — i.e. a duty key
 *  exists on this device. */
export async function dutySecretsAvailable(): Promise<boolean> {
  return (await docKey('v2')) !== null;
}

/** The duty-keyed view — works while locked. Holds everything except
 *  the account-keyed fields (choice/keyByCid/keysByRev). */
export async function getDutySecrets(
  kind: 'poll' | 'election', id: string,
): Promise<VoteSecrets | null> {
  const k2 = await docKey('v2');
  if (!k2) return null;
  const all = await readAll(file('v2'), k2);
  return all[key(kind, id)] ?? null;
}

/** Patch the duty doc — works while locked; can never touch v1 fields
 *  (they are stripped before writing). */
export async function updateDutySecrets(
  kind: 'poll' | 'election', id: string,
  patch: (cur: VoteSecrets) => VoteSecrets,
): Promise<VoteSecrets> {
  return mutex(file('v2'), async () => {
    const k2 = await docKey('v2');
    if (!k2) throw new Error('duty-key-unavailable');
    const all = await readAll(file('v2'), k2);
    const k = key(kind, id);
    const next = patch(all[k] ?? {});
    // Defense in depth: account-keyed fields never persist to v2.
    const slim: VoteSecrets = { ...next, voter: dutySlice(next.voter) as VoterSecrets | undefined };
    all[k] = slim;
    await writeAll(file('v2'), all, k2);
    return slim;
  });
}

/** The account-keyed view — unlocked only (like getVoteSecrets but
 *  without the duty fields merged in). */
export async function getAccountSecrets(
  kind: 'poll' | 'election', id: string,
): Promise<VoteSecrets | null> {
  const k1 = await docKey('v1');
  if (!k1) return null;
  const all = await readAll(file('v1'), k1);
  return all[key(kind, id)] ?? null;
}

/** Patch the account-keyed doc — unlocked only. Duty fields are
 *  stripped before writing. */
export async function updateAccountSecrets(
  kind: 'poll' | 'election', id: string,
  patch: (cur: VoteSecrets) => VoteSecrets,
): Promise<VoteSecrets> {
  return mutex(file('v1'), async () => {
    const k1 = await docKey('v1');
    if (!k1) throw new Error('device-locked');
    const all = await readAll(file('v1'), k1);
    const k = key(kind, id);
    const next = patch(all[k] ?? {});
    const slim: VoteSecrets = { voter: accountSlice(next.voter) as VoterSecrets | undefined };
    if (!slim.voter) delete slim.voter;
    all[k] = slim;
    await writeAll(file('v1'), all, k1);
    return slim;
  });
}
