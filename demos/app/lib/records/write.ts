/**
 * writeRecord — the M2 way to write a record: stamp, sign, ENGINE-
 * validate, then persist. hybridStorage.store() runs the same gate
 * internally for ENGINE_ENFORCED_TYPES, so direct store() callers are
 * covered too; this helper adds the ADR-033 stamping conventions.
 */
import type { SignedObject } from '../../../lib/hybrid/storage/types';
import { getUnlocked, createLocalAccount, unlock } from '../device/keystore';
import hybridStorage, { maybeResetPullState } from '../hybrid-storage';
import { RecordRejected, ensureTestAccount, OWNED_DOCS } from './enforced';
import { serverView } from './server-view';
import { communityIdOf, logHeads, logEntries, headsHash } from '../../../lib/core/records/logchain';
import { randomBytes } from 'crypto';
import { isRetiredGeoId } from '../../../lib/core/records/removed';
import {
  issueCommunityKey, invalidateEnvelopeCache,
} from './envelopes';

export { RecordRejected };

export interface WriteOpts {
  previousCid?: string;
  /** ISO createdAt override (tests / deterministic seeds). */
  createdAt?: string;
  /** ADR 076: sign with an explicit non-device key (the duty key) —
   *  only reachable for DUTY_TYPES records; the engine enforces the
   *  scope. Side-effect writes (community-log append, rekey) stay
   *  device-signed, so they are skipped for explicit signers. */
  signer?: { accountId: string; privateKey: string; publicKey: string; did?: string };
}

/**
 * Stamps authorId (the unlocked account), chainSeq (via store()),
 * createdAt/updatedAt, and ownerId on owned-doc creations; validates;
 * persists. Throws RecordRejected when the engine says no — routes map
 * it to 400/403/409 with the reason.
 */
async function ensureSigner() {
  // Test hook: an explicit test signer override (set by asAccount)
  // wins over the keystore — suites switch acting accounts per call.
  const ts = (globalThis as any).__demosStorage?.testSigner;
  if (process.env.JEST_WORKER_ID && ts?.accountId) {
    return { accountId: ts.accountId, device: { privateKey: ts.privateKey, did: ts.did } } as any;
  }
  const u = getUnlocked();
  if (u) return u;
  await ensureTestAccount();
  return getUnlocked();
}

export async function writeRecord<T extends Record<string, any>>(
  data: T, opts: WriteOpts = {},
): Promise<SignedObject<T>> {
  const signer = opts.signer;
  // An explicit signer (duty key, test override) needs no unlocked
  // device — and must not trigger ensureTestAccount's unlock, which
  // would hijack activeSigner for the rest of the process.
  const u = signer ? null : await ensureSigner();
  if (!u && !signer) throw new RecordRejected('device-locked');
  const accountId = signer?.accountId ?? u!.accountId;
  const now = new Date().toISOString();
  const payload: Record<string, any> = { ...data, authorId: accountId };
  payload.createdAt ??= opts.createdAt ?? now;
  if (opts.previousCid) payload.updatedAt = now;
  else {
    payload.updatedAt ??= now;
    // The creation owner is definitionally the signer — spec: ownerId =
    // authorId of the creation version.
    if (OWNED_DOCS.has(payload.type)) payload.ownerId = accountId;
  }
  try {
    const signed = await hybridStorage.store<T>(
      payload as T, undefined, undefined, undefined, opts.previousCid,
      signer ? {
        privateKey: signer.privateKey, publicKey: signer.publicKey,
        did: signer.did ?? `did:ethr:${signer.publicKey}`,
        accountId: signer.accountId,
      } : undefined,
    );
    if (!signer) {
      // M3a: a record takes effect at its community-log position. Append
      // the next entry (and witness it) — best-effort: the record stands
      // even when no log can be extended yet (e.g. seq 0 not ours).
      try {
        await appendCommunityLog(signed, accountId);
      } catch (e) {
        console.warn('[writeRecord] community log append failed:', (e as Error)?.message);
      }
      // M3c rekey hooks — owner-only writes (the engine enforces owner
      // signatures on community-key; non-owner calls no-op inside).
      try {
        await maybeRekeyAfterWrite(signed, accountId, u!.device.privateKey, u!.device.did);
      } catch (e) {
        console.warn('[writeRecord] community rekey failed:', (e as Error)?.message);
      }
    }
    return signed;
  } catch (e) {
    if (e instanceof RecordRejected) throw e;
    throw e;
  }
}

/**
 * Owner-side key maintenance after a local write: private community
 * creation issues the first key; a membership change re-wraps — 'joined'
 * keeps the epoch (new member reads history too, D39-accepted), 'left'
 * bumps the epoch with a fresh content key for the remaining members.
 * Membership changes learned via sync are covered by maybeRekeyAfterIngest
 * in hybrid-storage.
 */
export async function maybeRekeyAfterWrite(
  signed: SignedObject<any>,
  accountId: string,
  privateKey: string,
  did: string,
): Promise<void> {
  const d = signed.data ?? {};
  const signer = { accountId, privateKey, did };
  const store = (data: Record<string, any>) => hybridStorage.store(data);
  if (d.type === 'community' && d.visibility === 'private' && !signed.previousCid) {
    await issueCommunityKey(serverView, d.id, signer, store);
    invalidateEnvelopeCache(d.id);
    return;
  }
  if (d.type === 'membership' && (d.status === 'joined' || d.status === 'left')) {
    // F2: a join for this account restarts pull cursors so records
    // skipped while outside the community are re-fetched.
    maybeResetPullState(signed);
    const comm = await serverView.head('community', d.communityId);
    if (comm?.data?.visibility !== 'private' || comm.data.ownerId !== accountId) return;
    await issueCommunityKey(serverView, d.communityId, signer, store, { bumpEpoch: d.status === 'left' });
    invalidateEnvelopeCache(d.communityId);
  }
}

/** Types that never enter a community log (chain infra, node-local).
 *  M4b: anon-ballot/anon-reveal are never auto-logged by the voter — a
 *  log entry is account-signed and would link ballot to voter.
 *  TODO(M4b-3): batched logging of anon records by OTHER nodes. */
const UNLOGGED_TYPES = new Set([
  'community-log-entry', 'log-checkpoint', 'sigchain-link', 'node-note',
  'anon-ballot', 'anon-reveal',
]);

/**
 * ADR 038: attest the community's current log HEADS with a versioned
 * log-checkpoint (`${communityId}|${accountId}`). A fresh version only
 * issues when the head set changed; the previousCid chain makes the
 * newest attestation win (LWW).
 */
export async function emitCheckpoint(
  communityId: string, accountId: string,
): Promise<void> {
  const heads = await logHeads(serverView, communityId);
  if (!heads.length) return;
  const headCids = [...new Set(heads.map((h) => h.cid))].sort();
  const id = `${communityId}|${accountId}`;
  const current = await serverView.head('log-checkpoint', id);
  // No head while versions exist means the chain's head is still
  // pending validation — writing a fresh root here forks a second
  // genesis and strands the replica under id-exists. Wait for the
  // pending head to resolve instead.
  if (!current && (await serverView.versions('log-checkpoint', id)).length) return;
  if (current &&
      JSON.stringify((current.data.headCids ?? [])) === JSON.stringify(headCids)) return;
  await hybridStorage.store({
    type: 'log-checkpoint', id, communityId, headCids,
    headsHash: await headsHash(communityId, headCids),
    authorId: accountId, createdAt: new Date().toISOString(),
  }, undefined, undefined, undefined, current?.cid);
}

/** Current heads as a new entry's parents: deepest first, cid tiebreak,
 *  capped at 16, stored sorted+unique (validator requires that form). */
async function logParents(communityId: string): Promise<{ seq: number; prevEntryCids: string[] }> {
  const heads = await logHeads(serverView, communityId);
  const cap = [...heads]
    .sort((a, b) => (b.data.seq ?? 0) - (a.data.seq ?? 0) || (a.cid < b.cid ? -1 : a.cid > b.cid ? 1 : 0))
    .slice(0, 16);
  return {
    seq: heads.length ? 1 + Math.max(...heads.map((h) => h.data.seq ?? 0)) : 0,
    prevEntryCids: [...new Set(cap.map((h) => h.cid))].sort(),
  };
}

const entryId = (communityId: string, authorId: string) =>
  `${communityId}|${authorId}|${randomBytes(8).toString('hex')}`;

/**
 * Append `signed`'s cid to its community log as a new DAG entry. Skips
 * non-community records and communities without a log we may open (the
 * owner writes genesis; everyone else links the current heads).
 */
export async function appendCommunityLog(
  signed: SignedObject<any>, authorAccountId: string,
): Promise<void> {
  if (!authorAccountId) return;
  const t = signed.data?.type;
  if (!t || UNLOGGED_TYPES.has(t)) return;
  const communityId = await communityIdOf(serverView, signed.data);
  if (!communityId || isRetiredGeoId(communityId)) return;
  const { seq, prevEntryCids } = await logParents(communityId);
  if (seq === 0 && communityId !== 'global') {
    // Global's log may be opened by any member — it is virtual, so
    // there is no owner to defer to (ADR 040).
    const comm = await serverView.head('community', communityId);
    if (comm?.data.ownerId !== authorAccountId) return;
  }
  await hybridStorage.store({
    type: 'community-log-entry', id: entryId(communityId, authorAccountId),
    communityId, seq, prevEntryCids, recordsCids: [signed.cid],
    authorId: authorAccountId, createdAt: new Date().toISOString(),
  });
  await emitCheckpoint(communityId, authorAccountId);
}

/**
 * M4b: append ONE community-log entry covering up to `cids` — used by the
 * voting duty loop to log OTHER nodes' anon-ballot/anon-reveal cids in
 * batches (the voter's own node never logs its own). Same parent/owner
 * rules as appendCommunityLog; loggedness is re-checked here so
 * concurrent ticks can't double-log.
 */
export async function appendCommunityLogBatch(
  communityId: string, cids: string[], authorAccountId: string,
): Promise<void> {
  if (!authorAccountId || !communityId || !cids.length) return;
  if (isRetiredGeoId(communityId)) return;
  const { seq, prevEntryCids } = await logParents(communityId);
  if (seq === 0 && communityId !== 'global') {
    const comm = await serverView.head('community', communityId);
    if (comm?.data.ownerId !== authorAccountId) return;
  }
  const entries = await logEntries(serverView, communityId);
  const logged = new Set(entries.flatMap((e) => e.data?.recordsCids ?? []));
  const fresh = cids.filter((c) => !logged.has(c)).slice(0, 50);
  if (!fresh.length) return;
  await hybridStorage.store({
    type: 'community-log-entry', id: entryId(communityId, authorAccountId),
    communityId, seq, prevEntryCids, recordsCids: fresh,
    authorId: authorAccountId, createdAt: new Date().toISOString(),
  });
  await emitCheckpoint(communityId, authorAccountId);
}
