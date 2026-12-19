/**
 * M4b-6: mobile port of demos/app/lib/records/write.ts essentials —
 * writeRecord (stamp → sign → engine-validate → seal-if-private →
 * persist → community-log append) plus the DAG community-log appends
 * the voting duty needs. Same entry format as the app: author-bound
 * id, prevEntryCids sorted ≤16, seq = 1 + max(parent seqs), genesis
 * owner-only, LWW log-checkpoint per `communityId|authorId`.
 */
import type { SignedObject } from '../vendor/hybrid/storage/types';
import type { ReplicaView } from '../vendor/core/records/types';
import { bytesToHex, randomBytes } from '@noble/hashes/utils';
import {
  communityIdOf, logHeads, logEntries, headsHash,
} from '../vendor/core/records/logchain';
import { isRetiredGeoId } from '../vendor/core/records/removed';
import { validateRecord, KNOWN_TYPES } from '../vendor/core/records/engine';
import { getUnlocked } from './account';
import {
  signLocal, persistSigned, _storage,
} from './node';
import { nodeView } from './node-view';
import {
  sealCommunityOf, sealSigned, issueCommunityKey, invalidateEnvelopeCache,
  withLocalWriteProjection,
  type SealSigner,
} from './envelopes';

/** Engine rejection mapped by callers (same role as the app's
 *  RecordRejected). `reason` is the engine's reason string. */
export class RecordRejected extends Error {
  readonly reason: string;
  constructor(reason: string) { super(reason); this.name = 'RecordRejected'; this.reason = reason; }
}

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

const OWNED_DOCS = new Set([
  'community', 'proposal', 'poll', 'election',
  'document', 'event', 'institution', 'submission',
]);

const view = (): ReplicaView => nodeView();

function signer() {
  const u = getUnlocked();
  if (!u) return null;
  return {
    accountId: u.accountId,
    privateKey: u.device.privateKey,
    did: u.device.did,
    publicKey: u.device.address,
  };
}

/** Sign → engine-validate → (seal into private-envelope when scoped to
 *  a private community) → persist + push. Returns the stored signed
 *  object; for sealed writes the cid/signature are the envelope's while
 *  `data` stays the inner record (caller-facing shape, as the app). */
async function storeSigned<T extends Record<string, any>>(
  payload: T,
  s: SealSigner,
  previousCid?: string,
): Promise<SignedObject<T>> {
  // Caller-supplied payloads may lack authorId (issueCommunityKey's
  // community-key data); the app's hybridStorage.store stamps it the
  // same way — always the current signer.
  (payload as { authorId?: string }).authorId ??= s.accountId;
  const signed = await signLocal(payload, undefined, previousCid, s);
  if (KNOWN_TYPES.has((payload as { type?: string }).type ?? '')) {
    const verdict = await withLocalWriteProjection(() => validateRecord(signed, view(), { local: true }));
    if (!verdict.ok) throw new RecordRejected(verdict.reason ?? 'rejected');
  }
  if (await sealCommunityOf(view(), signed.data)) {
    // The envelope goes through the same path — it is PLAINTEXT_INFRA
    // so this never recurses.
    const envData = await sealSigned(
      _storage, view(), signed,
      { accountId: s.accountId, privateKey: s.privateKey, did: s.did },
      (d) => storeSigned(d, s),
    );
    const envSigned = await storeSigned(envData, s);
    return { ...envSigned, data: signed.data } as SignedObject<T>;
  }
  await persistSigned(signed);
  return signed;
}

/**
 * Stamps authorId (the unlocked account), chainSeq (via signLocal),
 * createdAt/updatedAt, ownerId on owned-doc creations; engine-
 * validates; seals private-community records; persists; appends the
 * community-log entry. Throws RecordRejected when the engine says no.
 */
export async function writeRecord<T extends Record<string, any>>(
  data: T, opts: WriteOpts = {},
): Promise<SignedObject<T>> {
  const s = opts.signer
    ? { ...opts.signer, did: opts.signer.did ?? `did:ethr:${opts.signer.publicKey}` }
    : signer();
  if (!s) throw new RecordRejected('device-locked');
  const now = new Date().toISOString();
  const payload: Record<string, any> = { ...data, authorId: s.accountId };
  payload.createdAt ??= opts.createdAt ?? now;
  if (opts.previousCid) payload.updatedAt = now;
  else {
    payload.updatedAt ??= now;
    if (OWNED_DOCS.has(payload.type)) payload.ownerId = s.accountId;
  }
  const signed = await storeSigned(payload as T, s, opts.previousCid);
  if (!opts.signer) {
    // A record takes effect at its community-log position — best-effort:
    // the record stands even when no log can be extended yet.
    try {
      await appendCommunityLog(signed, s.accountId);
    } catch (e) {
      console.warn('[writeRecord] community log append failed:', (e as Error)?.message);
    }
    // Owner-side key maintenance after a local write (private community
    // creation / membership change), same as the app.
    try {
      await maybeRekeyAfterWrite(signed, s);
    } catch (e) {
      console.warn('[writeRecord] community rekey failed:', (e as Error)?.message);
    }
  }
  return signed;
}

/**
 * Owner-side key maintenance after a local write: private community
 * creation issues the first key; a membership change re-wraps —
 * 'joined' keeps the epoch (new member reads history too, D39),
 * 'left' bumps the epoch with a fresh content key.
 */
export async function maybeRekeyAfterWrite(
  signed: SignedObject<any>,
  s: SealSigner,
): Promise<void> {
  const d = signed.data ?? {};
  const store = (data: Record<string, any>) => storeSigned(data, s);
  if (d.type === 'community' && d.visibility === 'private' && !signed.previousCid) {
    await issueCommunityKey(_storage, view(), d.id, s, store);
    invalidateEnvelopeCache();
    return;
  }
  if (d.type === 'membership' && (d.status === 'joined' || d.status === 'left')) {
    const comm = await view().head('community', d.communityId);
    if (comm?.data?.visibility !== 'private' || comm.data.ownerId !== s.accountId) return;
    await issueCommunityKey(
      _storage, view(), d.communityId, s, store, { bumpEpoch: d.status === 'left' });
    invalidateEnvelopeCache();
  }
}

/** Types that never enter a community log — M4b: the voter's own
 *  anon-ballot/anon-reveal are never auto-logged (a log entry is
 *  account-signed and would link ballot to voter). */
const UNLOGGED_TYPES = new Set([
  'community-log-entry', 'log-checkpoint', 'sigchain-link', 'node-note',
  'anon-ballot', 'anon-reveal',
]);

/** Attest the community's current log HEADS with a versioned
 *  log-checkpoint (`${communityId}|${accountId}`) — a fresh version
 *  only when the head set changed (LWW via previousCid). */
export async function emitCheckpoint(
  communityId: string, accountId: string,
): Promise<void> {
  const s = signer();
  if (!s || s.accountId !== accountId) return;
  const heads = await logHeads(view(), communityId);
  if (!heads.length) return;
  const headCids = [...new Set(heads.map((h) => h.cid))].sort();
  const id = `${communityId}|${accountId}`;
  const current = await view().head('log-checkpoint', id);
  // Headless-but-versioned means the head is pending validation —
  // a fresh root here forks a second genesis (id-exists churn).
  if (!current && (await view().versions('log-checkpoint', id)).length) return;
  if (current &&
      JSON.stringify((current.data.headCids ?? [])) === JSON.stringify(headCids)) return;
  await storeSigned({
    type: 'log-checkpoint', id, communityId, headCids,
    headsHash: await headsHash(communityId, headCids),
    authorId: accountId, createdAt: new Date().toISOString(),
  }, s, current?.cid);
}

/** Current heads as a new entry's parents: deepest first, cid tiebreak,
 *  capped at 16, stored sorted+unique (validator requires that form). */
async function logParents(communityId: string): Promise<{ seq: number; prevEntryCids: string[] }> {
  const heads = await logHeads(view(), communityId);
  const cap = [...heads]
    .sort((a, b) => (b.data.seq ?? 0) - (a.data.seq ?? 0) || (a.cid < b.cid ? -1 : a.cid > b.cid ? 1 : 0))
    .slice(0, 16);
  return {
    seq: heads.length ? 1 + Math.max(...heads.map((h) => h.data.seq ?? 0)) : 0,
    prevEntryCids: [...new Set(cap.map((h) => h.cid))].sort(),
  };
}

const entryId = (communityId: string, authorId: string) =>
  `${communityId}|${authorId}|${bytesToHex(randomBytes(8))}`;

/** Append `signed`'s cid to its community log as a new DAG entry. */
export async function appendCommunityLog(
  signed: SignedObject<any>, authorAccountId: string,
): Promise<void> {
  const s = signer();
  if (!s || s.accountId !== authorAccountId) return;
  const t = signed.data?.type;
  if (!t || UNLOGGED_TYPES.has(t)) return;
  const communityId = await communityIdOf(view(), signed.data);
  if (!communityId || isRetiredGeoId(communityId)) return;
  const { seq, prevEntryCids } = await logParents(communityId);
  if (seq === 0 && communityId !== 'global') {
    // Global is virtual — any member may open its log (ADR 040).
    const comm = await view().head('community', communityId);
    if (comm?.data.ownerId !== authorAccountId) return;
  }
  await storeSigned({
    type: 'community-log-entry', id: entryId(communityId, authorAccountId),
    communityId, seq, prevEntryCids, recordsCids: [signed.cid],
    authorId: authorAccountId, createdAt: new Date().toISOString(),
  }, s);
  await emitCheckpoint(communityId, authorAccountId);
}

/**
 * Append ONE community-log entry covering up to 50 cids — the voting
 * duty logs OTHER nodes' held anon-ballot/anon-reveal cids in batches
 * (the voter's own node never logs its own). Same parent/owner rules
 * as appendCommunityLog; loggedness re-checked so concurrent ticks
 * can't double-log.
 */
export async function appendCommunityLogBatch(
  communityId: string, cids: string[], authorAccountId: string,
): Promise<void> {
  const s = signer();
  if (!s || s.accountId !== authorAccountId) return;
  if (!communityId || !cids.length) return;
  if (isRetiredGeoId(communityId)) return;
  const { seq, prevEntryCids } = await logParents(communityId);
  if (seq === 0 && communityId !== 'global') {
    const comm = await view().head('community', communityId);
    if (comm?.data.ownerId !== authorAccountId) return;
  }
  const entries = await logEntries(view(), communityId);
  const logged = new Set(entries.flatMap((e) => e.data?.recordsCids ?? []));
  const fresh = cids.filter((c) => !logged.has(c)).slice(0, 50);
  if (!fresh.length) return;
  await storeSigned({
    type: 'community-log-entry', id: entryId(communityId, authorAccountId),
    communityId, seq, prevEntryCids, recordsCids: fresh,
    authorId: authorAccountId, createdAt: new Date().toISOString(),
  }, s);
  await emitCheckpoint(communityId, authorAccountId);
}
