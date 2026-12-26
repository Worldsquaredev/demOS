/**
 * M3c private-community sealing — app layer over core/records/sealed.
 *
 * Write path (write.ts): a record scoped to a private community is sealed
 * into a `private-envelope` before store() — the plaintext never touches
 * the durable store; the envelope's ciphertext carries
 * {d, p, v, ts} under the community's current-epoch content key.
 *
 * Read path (hybrid-storage query overlay): when the unlocked account
 * holds a wrap in the community's `community-key` records, held envelopes
 * are decrypted on demand into *projections* — pseudo-versions that carry
 * the envelope's cid/signature but the inner data, so engine views,
 * communityIdOf parent resolution and route reads all see the plaintext
 * graph again. Non-members (and locked devices) get no projections and
 * only ever see ciphertext — D39: envelopes may travel anywhere.
 *
 * Disclosed by design (D39): group existence, member accountIds (wraps),
 * envelope count/size/timing, and the log chain that references them.
 * A leaked/removed member key decrypts every epoch it was wrapped into.
 */
import type { SignedObject } from '../../../lib/hybrid/storage/types';
import type { ReplicaView } from '../../../lib/core/records/types';
import {
  generateContentKey, openPayload, sealPayload, unwrapContentKey,
  wrapContentKey, recoverSignerPubKey, pubKeyToAddress,
} from '../../../lib/core/records/sealed';
import type { KeyWrap, SealedPayload } from '../../../lib/core/records/sealed';
import { communityIdOf } from '../../../lib/core/records/logchain';
import { randomBytes } from 'crypto';
import { membersOf } from '../../../lib/core/records/views';
import { isRetiredGeoId } from '../../../lib/core/records/removed';
import { getUnlocked } from '../device/keystore';
import { serverView, invalidateViewCaches, storeRevision } from './server-view';
import { RecordRejected, ENGINE_ENFORCED_TYPES } from './enforced';
import { CryptoUtilsViem } from '../../../lib/hybrid/crypto';
import { validateRecord } from '../../../lib/core/records/engine';
import { genesisReplacements, isDutyPayload } from '../../../lib/core/records/validators';
import { openRevealKey, setRevealKeyResolver } from '../../../lib/core/voting/anon';

/** Record types that stay plaintext even inside private communities:
 *  identity/membership/log infra whose cleartext is required for
 *  validation (or already disclosed via the wraps list). */
export const PLAINTEXT_INFRA = new Set([
  'community', 'membership', 'invite',
  'community-key', 'private-envelope',
  'community-log-entry', 'log-checkpoint',
  'sigchain-link', 'node-note', 'profile',
  // M4b: ballot-key-signed records can NEVER be sealed — an envelope is
  // account-signed and would deanonymize the ballot (ADR 037).
  'anon-ballot', 'anon-reveal',
]);

export interface SealSigner {
  accountId: string;
  privateKey: string;
  did?: string;
}

function activeSealSigner(): SealSigner | null {
  // Test override wins under Jest (suites switch acting accounts per
  // call — same precedence as write.ts ensureSigner).
  const ts = (globalThis as any).__demosStorage?.testSigner;
  if (process.env.JEST_WORKER_ID && ts?.accountId && ts?.privateKey) {
    return { accountId: ts.accountId, privateKey: ts.privateKey, did: ts.did };
  }
  const u = getUnlocked();
  if (u) return { accountId: u.accountId, privateKey: u.device.privateKey, did: u.device.did };
  return null;
}

/* --------------------------- key management -------------------------- */

/** Held community-key records for a community, seq ascending. */
export async function communityKeys(
  view: ReplicaView, communityId: string,
): Promise<SignedObject<any>[]> {
  const heads = await view.heads('community-key', (d) => d.communityId === communityId);
  return heads.sort((a, b) => (a.data.seq ?? 0) - (b.data.seq ?? 0));
}

export async function communityKeyHead(
  view: ReplicaView, communityId: string,
): Promise<SignedObject<any> | undefined> {
  const keys = await communityKeys(view, communityId);
  return keys[keys.length - 1];
}

// Decrypted content keys, keyed `${communityId}|${epoch}` — bounded.
const keyCache = new Map<string, string>();
// Decrypted envelope projections, keyed `${accountId}|${envelopeCid}` —
// a projection must never be visible to an account that couldn't
// decrypt the envelope itself. A cached null is a REJECTED verdict;
// retry verdicts are never cached (they re-evaluate on the next read).
const projCache = new Map<string, SignedObject<any> | null>();
// Envelopes whose inner record is being engine-validated right now —
// nested projections of the same envelope return null so a validation
// query can never recurse back into projectEnvelope for it.
export const validating = new Set<string>();
// Envelopes whose last projection attempt returned a retry verdict,
// with the projection revision + time at which it ran. Retry verdicts
// are never cached (a parent may land later), but re-running a full
// inner validation on EVERY view query while nothing changed is the
// churn that killed the lab nodes — re-attempt once the store or
// projections moved on, or after 60s so wall-clock-dependent verdicts
// still resolve. The throttle keys on projRevision, not the view
// epoch: a PENDING verdict itself invalidates the view, so keying on
// viewEpoch let each pending envelope bump the epoch and re-arm every
// other pending envelope — every view query then re-validated all of
// them, forever.
const pendingAttempt = new Map<string, { rev: number; at: number; streak: number }>();
// Bumps only when a projection lands or is evicted — i.e. when the set
// of projected inners actually changed, which is the only event that can
// flip another envelope's retry verdict.
let projRevision = 0;
// Retry bounds: a landed projection bumps projRevision, which re-arms
// EVERY pending envelope's throttle — and each retry can land another
// projection, so an N-envelope backlog degenerates into O(N^2) inner
// validations back-to-back (~110 validates/s sustained, the 5d lab's
// ~150% CPU wedge). Cap projection-triggered retries at 4 per new
// revision — total retry work stays linear in the projection count —
// and space 60s-timeout retries 250ms apart so the timeout path can't
// become a hot loop either. A retry that misses the credit waits for
// the next projection (or the timeout); correctness is unchanged.
const RETRIES_PER_REVISION = 4;
const TIMEOUT_RETRY_GAP_MS = 250;
// Long-backoff lane for verdicts that only new records can change
// (every pending-class reason is stamped-vs-held — none is wall-clock):
// each repeat at the same revision doubles the wait, capped at 30 min.
// Any projection landing bumps projRevision and resets the streak, so a
// record that resolves the dependency still re-arms on arrival.
const PENDING_BACKOFF_MAX_MS = 30 * 60_000;
let retryCreditsRev = -1;
let retryCredits = 0;
let lastTimeoutRetryAt = 0;
// Pace EXPENSIVE inner validation to ~25% duty cycle: each checkInner
// run defers the next by 3x its wall-clock duration beyond 50ms.
// Cheap validations (warm caches, tests) run unimpeded; second-scale
// cold validations — a replay's hundreds of first-attempt envelopes —
// cannot saturate the worker and starve routes (measured ~150% CPU /
// HTTP 000 >10s in the 5d lab).
let innerDebtUntil = 0;
// Upper bound on a single pacing deferral — clock jumps make an
// unbounded debt lock projection for hours.
const INNER_DEBT_MAX_MS = 5_000;
// Set whenever checkInner actually ran inner-record engine validation —
// its view queries were re-entrancy-limited, so any type list cached
// during it may be partial and must be dropped (invalidation is
// idempotent, so interleaved calls over-invalidate, never under).
let innerValidationRan = false;
// Depth of in-flight LOCAL write validations (the member's own write).
// Pacing and the pending-retry throttle protect the node from background
// replay; applied to a local write they hide a dependency the member can
// see, and the write fails terminally (missing-poll / missing-parent).
// While > 0, projection attempts skip those throttles — every attempt is
// still fully validated by checkInner, so no guarantee is relaxed.
let localWriteDepth = 0;
// Pending envelopes already retried for the current user action: local
// writes bypass the retry throttle once per envelope, but one action makes
// several writes (the record, its log entry, a checkpoint), each with many
// view queries, and must not re-validate every pending envelope each time
// (lab phone: Accept on a draw pinned the app for 15+ minutes; 22
// validations per pending envelope in the test). Kept for 10 s.
const LOCAL_WRITE_TRIED_MS = 10_000;
let localWriteTried: { at: number; cids: Set<string> } | null = null;

/** Run a local write's engine validation with projection throttles off. */
export async function withLocalWriteProjection<T>(fn: () => Promise<T>): Promise<T> {
  if (localWriteDepth++ === 0) {
    const now = Date.now();
    if (!localWriteTried || now - localWriteTried.at > LOCAL_WRITE_TRIED_MS || now < localWriteTried.at) {
      localWriteTried = { at: now, cids: new Set() };
    }
  }
  try { return await fn(); } finally { localWriteDepth--; }
}

// Projections held per account x envelope. Sized above a large node's
// working set; the bound only caps memory.
let projCacheMax = 10_000;
/** Test hook: set the projection cache cap, returning the previous one. */
export function _setProjCacheMaxForTests(n: number): number {
  const prev = projCacheMax; projCacheMax = n; return prev;
}
export const _projCacheSizeForTests = () => projCache.size;

// Overlay memo: one envelope scan per type per (store revision, projection
// revision, account, second). Every view query used to re-sort and walk
// every envelope — the lab desktops spent ~60% of a saturated core in
// decryptOverlay and versions() (CPU profile, 2026-12-15). Anything that
// can change the output bumps a key part; the 1 s bucket lets pending
// retries and pacing expiry resolve as before. Local writes and nested
// inner validation bypass it.
const OVERLAY_MEMO_MS = 1_000;
const overlayMemo = new Map<string, { stamp: string; projections: SignedObject<any>[] }>();
// Envelope heads sorted once per store revision.
let sortedEnvelopes: { rev: number; list: SignedObject<any>[] } | null = null;

/** Key for anything derived from the overlaid view (overlay memo, the
 *  server view's per-type index), or null when it must be recomputed: a
 *  local write's urgent pass or nested inner validation. */
export function overlayStamp(signer?: SealSigner | null): string | null {
  if (localWriteDepth > 0 || validating.size >= 1) return null;
  const s = signer ?? activeSealSigner();
  return `${s?.accountId ?? '-'}|${storeRevision()}|${projRevision}|${Math.floor(Date.now() / OVERLAY_MEMO_MS)}`;
}

export function hasEnvelopeOverlay(type: string): boolean {
  return !PLAINTEXT_INFRA.has(type) && activeSealSigner() !== null;
}

/** Drop cached keys/projections for a community (new key epoch landed). */
export function invalidateEnvelopeCache(communityId?: string) {
  overlayMemo.clear();
  if (communityId === undefined) {
    keyCache.clear(); projCache.clear(); pendingAttempt.clear(); projRevision++; return;
  }
  for (const k of [...keyCache.keys()]) if (k.split('|')[1] === communityId) keyCache.delete(k);
  // Projection bodies don't change on rekey — only which key opens them —
  // but a failed decrypt may have cached null. Recompute cheaply.
  projCache.clear();
  projRevision++;
}

/** The content key for one community epoch, or null when the unlocked
 *  account holds no wrap for it. */
export async function contentKeyFor(
  view: ReplicaView, communityId: string, epoch: number, signer?: SealSigner | null,
): Promise<string | null> {
  const s = signer ?? activeSealSigner();
  if (!s) return null;
  // Cache is account-scoped — a key another account unwrapped must never
  // be served to the current signer.
  const cacheId = `${s.accountId}|${communityId}|${epoch}`;
  const hit = keyCache.get(cacheId);
  if (hit) return hit;
  const keys = await communityKeys(view, communityId);
  for (const k of keys) {
    if (k.data.epoch !== epoch) continue;
    const wrap = (k.data.wraps ?? []).find((w: KeyWrap) => w.accountId === s.accountId);
    if (!wrap) continue;
    const key = unwrapContentKey(s.privateKey, s.accountId, wrap);
    if (key) {
      if (keyCache.size > 256) keyCache.clear();
      keyCache.set(cacheId, key);
      return key;
    }
  }
  return null;
}

/**
 * Recover a member account's current device secp256k1 public key: the
 * member's own signed records are the key-transport proof (sigchains
 * store only addresses). Picks the pubkey whose derived address is an
 * unrevoked sigchain device, preferring the newest record.
 */
export async function memberPubKey(
  view: ReplicaView, accountId: string,
): Promise<string | null> {
  let state;
  try { state = await view.sigchain(accountId); } catch { return null; }
  const live = new Set(
    Object.entries(state.devices)
      .filter(([, d]) => d.revokedAtSeq === undefined)
      .map(([addr]) => addr.toLowerCase()),
  );
  const authored = view.byAuthor
    ? await view.byAuthor(accountId).catch(() => [])
    : (await view.heads('membership', (d) => d.authorId === accountId));
  const sorted = [...authored].sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));
  for (const obj of sorted) {
    const pub = await recoverSignerPubKey(obj);
    if (!pub) continue;
    try {
      const addr = pubKeyToAddress(pub).toLowerCase();
      if (live.has(addr)) return pub;
    } catch { /* not a pubkey we can use */ }
  }
  return null;
}

/** Every recoverable LIVE device pubkey of `accountId` — M4b share
 *  wraps go to all of them so a holder can open its share on any
 *  unrevoked device. */
export async function memberPubKeys(
  view: ReplicaView, accountId: string,
): Promise<string[]> {
  let state;
  try { state = await view.sigchain(accountId); } catch { return []; }
  const live = new Set(
    Object.entries(state.devices)
      .filter(([, d]) => d.revokedAtSeq === undefined)
      .map(([addr]) => addr.toLowerCase()),
  );
  const authored = view.byAuthor
    ? await view.byAuthor(accountId).catch(() => [])
    : (await view.heads('membership', (d) => d.authorId === accountId));
  const out = new Map<string, string>();
  for (const obj of [...authored].sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0))) {
    const pub = await recoverSignerPubKey(obj);
    if (!pub || out.has(pub)) continue;
    try {
      if (live.has(pubKeyToAddress(pub).toLowerCase())) out.set(pub, pub);
    } catch { /* not a usable pubkey */ }
  }
  return [...out.values()];
}

/** Every bound LIVE duty pubkey of `accountId` — ADR 076: one duty-key
 *  head per live device (`duty-key|<deviceAddress>`). Shares wrap to
 *  these too so a holder can open its share while its device is locked. */
export async function dutyPubKeys(
  view: ReplicaView, accountId: string,
): Promise<string[]> {
  let state;
  try { state = await view.sigchain(accountId); } catch { return []; }
  const live = Object.entries(state.devices)
    .filter(([, d]) => d.revokedAtSeq === undefined)
    .map(([addr]) => addr.toLowerCase());
  const out = new Set<string>();
  for (const addr of live) {
    const head = await view.head('duty-key', `duty-key|${addr}`).catch(() => undefined);
    if (head?.data?.dutyPubKey && head.data.authorId === accountId &&
        head.data.deviceAddress?.toLowerCase() === addr) {
      out.add(head.data.dutyPubKey);
    }
  }
  return [...out];
}

/** Every did a device may legitimately serve as — the device did itself
 *  plus the duty address of each live duty-key head bound to it. Relay
 *  route selection uses this: a locked hop answers /api/relay/key with
 *  its duty did (ADR 076), which is authoritative for that device only
 *  via the on-record binding. */
export async function boundDeviceDids(
  view: ReplicaView, deviceDid: string,
): Promise<string[]> {
  const out = new Set([deviceDid.toLowerCase()]);
  const addr = deviceDid.replace(/^did:ethr:/i, '').toLowerCase();
  const head = await view.head('duty-key', `duty-key|${addr}`).catch(() => undefined);
  const duty = (head?.data as { dutyAddress?: string } | undefined)?.dutyAddress;
  if (duty) out.add(`did:ethr:${duty.toLowerCase()}`);
  return [...out];
}

/**
 * Owner writes the next community-key for `communityId`: wraps for every
 * currently-joined member (discoverable device pubkey required). Members
 * only gain/keep key access — spec: owner-signed only, enforced by the
 * engine validator. `bumpEpoch` starts a fresh epoch with a NEW content
 * key (member removal); otherwise the existing key is re-wrapped so a
 * joined member can also read history (D39 accepts this).
 */
export async function issueCommunityKey(
  view: ReplicaView,
  communityId: string,
  signer: SealSigner,
  store: (data: Record<string, any>) => Promise<SignedObject<any>>,
  opts: { bumpEpoch?: boolean } = {},
): Promise<SignedObject<any> | null> {
  const comm = await view.head('community', communityId);
  if (!comm || comm.data.ownerId !== signer.accountId) return null;
  const keys = await communityKeys(view, communityId);
  const prev = keys[keys.length - 1];
  const epoch = opts.bumpEpoch ? (prev?.data.epoch ?? 0) + 1 : (prev?.data.epoch ?? 1);
  // Reuse the current key unless rotating — decrypting our own wrap is
  // cheaper than re-sealing every held envelope (and old envelopes stay
  // readable under their original epoch anyway).
  let contentKey: string | null = null;
  if (!opts.bumpEpoch && prev) {
    contentKey = await contentKeyFor(view, communityId, prev.data.epoch, signer);
  }
  contentKey ??= generateContentKey();
  const members = await membersOf(view, communityId);
  members.set(signer.accountId, members.get(signer.accountId) ?? 0); // owner implicit
  const wraps: KeyWrap[] = [];
  const skipped: string[] = [];
  for (const accountId of [...members.keys()].sort()) {
    const pub = await memberPubKey(view, accountId);
    if (!pub) { skipped.push(accountId); continue; }
    wraps.push(wrapContentKey(accountId, pub, contentKey));
  }
  if (skipped.length) {
    console.warn(`[envelopes] no device pubkey for ${skipped.join(', ')} — wrap skipped`);
  }
  if (!wraps.length) return null;
  const seq = keys.length;
  return store({
    type: 'community-key',
    id: `${communityId}|${seq}`,
    communityId,
    seq,
    epoch,
    wraps,
    createdAt: new Date().toISOString(),
  });
}

/**
 * Rekey reconciliation (ADR 075/076): the join/leave rekey needs the
 * owner's account key, which is absent while the owner device is
 * locked — a member who joined then never receives a wrap and cannot
 * open any envelope. On each unlock the owner checks every private
 * community it owns and issues a new wrap version covering joined
 * members missing from the head key. Same epoch (re-wrap, not
 * rotation), so history stays readable.
 */
export async function reconcileCommunityKeyWraps(
  view: ReplicaView,
  signer: SealSigner,
  store: (data: Record<string, any>) => Promise<SignedObject<any>>,
): Promise<string[]> {
  const comms = await view.heads('community', (d) =>
    d.visibility === 'private' && d.ownerId === signer.accountId);
  const rekeyed: string[] = [];
  for (const comm of comms) {
    const communityId = comm.data.id as string;
    const head = await communityKeyHead(view, communityId);
    const members = await membersOf(view, communityId);
    members.set(signer.accountId, members.get(signer.accountId) ?? 0);
    const wrapped = new Set((head?.data.wraps ?? []).map((w: KeyWrap) => w.accountId));
    const missing = [...members.keys()].filter((m) => !wrapped.has(m));
    if (!missing.length) continue;
    let any = false;
    for (const m of missing) {
      if (await memberPubKey(view, m)) { any = true; break; }
    }
    if (!any) continue;
    const wrote = await issueCommunityKey(view, communityId, signer, store);
    if (wrote) {
      invalidateEnvelopeCache(communityId);
      rekeyed.push(communityId);
    }
  }
  return rekeyed;
}

/* ------------------------------ sealing ------------------------------ */

/**
 * Decide whether `payload` must be sealed. Returns the private community
 * id, or null when the record stays plaintext.
 */
export async function sealCommunityOf(payload: Record<string, any>): Promise<string | null> {
  const t = payload?.type;
  if (typeof t !== 'string' || PLAINTEXT_INFRA.has(t)) return null;
  const communityId = await communityIdOf(serverView, payload).catch(() => undefined);
  if (!communityId || isRetiredGeoId(communityId)) return null;
  const comm = await serverView.head('community', communityId);
  if (comm?.data?.visibility !== 'private') return null;
  return communityId;
}

/**
 * Build the `private-envelope` data sealing an already-signed inner
 * record `signed` under the community's head epoch. Lazily issues the
 * first community-key when the signer is the owner. Throws
 * RecordRejected('no-content-key') when the signer has no usable wrap —
 * writing plaintext instead would leak (never done). The inner
 * signature/cid ride inside the ciphertext so members can still verify
 * the sealed record's authorship.
 */
export async function sealSigned(
  signed: SignedObject<any>,
  signer: SealSigner,
  store: (data: Record<string, any>) => Promise<SignedObject<any>>,
): Promise<Record<string, any>> {
  const communityId = (await sealCommunityOf(signed.data))!;
  let keyHead = await communityKeyHead(serverView, communityId);
  if (!keyHead) {
    await issueCommunityKey(serverView, communityId, signer, store);
    keyHead = await communityKeyHead(serverView, communityId);
  }
  if (!keyHead) throw new RecordRejected('no-content-key');
  const epoch = keyHead.data.epoch;
  const contentKey = await contentKeyFor(serverView, communityId, epoch, signer);
  if (!contentKey) throw new RecordRejected('no-content-key');
  // ADR 038: author-bound unique id — concurrent members can no longer
  // mint the same `${communityId}|${seq}` and fork. `seq` stays only as
  // an ordering hint for decryptOverlay.
  const envelopes = await serverView.heads('private-envelope', (d) => d.communityId === communityId);
  const seq = envelopes.length;
  const sealed = sealPayload(contentKey, communityId, epoch, {
    d: signed.data,
    p: signed.previousCid ?? null,
    v: signed.vectorClock ?? {},
    ts: signed.timestamp ?? Date.now(),
    s: signed.signature,
    pk: signed.publicKey,
    c: signed.cid,
  });
  return {
    type: 'private-envelope',
    id: `${communityId}|${signer.accountId}|${randomBytes(8).toString('hex')}`,
    communityId,
    seq,
    epoch,
    authorId: signer.accountId,
    // T-019: sealed protocol plumbing is marked so it counts against its
    // own rate limit, not the 120-per-10-minutes user limit.
    ...(isDutyPayload(signed.data) ? { duty: true } : {}),
    nonce: sealed.nonce,
    ciphertext: sealed.ciphertext,
    createdAt: new Date().toISOString(),
  };
}

/* ---------------------------- decryption ----------------------------- */

/** Sentinel: inner validation returned a retry verdict — the envelope
 *  stays unprojected for now but the verdict is NOT cached (a later
 *  record, e.g. the parent poll's envelope, can flip it to ok). */
const PENDING = Symbol('pending');

/**
 * Authenticate a decrypted inner record, then run it through the same
 * engine rules as plaintext ingest:
 *  1. integrity — the rebuilt signed object must verify (signature over
 *     {data, publicKey, timestamp, vectorClock, previousCid, cid} and a
 *     recomputed cid matching p.c);
 *  2. signer binding — envelope and payload must name the same device
 *     key and account (sealSigned only ever seals the writer's own
 *     record — the only caller is write.ts on the current signer);
 *  3. engine validation — validateRecord on the projection (a member
 *     holding the content key cannot mint ballots in another member's
 *     name or new versions of someone else's owned doc). Rate limits
 *     are skipped: the envelope itself already counted against the
 *     author's ingest limit, and the inner is never stored.
 * Returns the projection, null for a definitive reject, or PENDING for
 * a retry verdict.
 */
async function checkInner(
  env: SignedObject<any>, p: SealedPayload, accountId?: string,
): Promise<SignedObject<any> | null | typeof PENDING> {
  const d = env.data ?? {};
  if (typeof p.d?.type !== 'string' || typeof p.d?.id !== 'string') return null;
  // Signer binding — cheap, before any crypto.
  if (typeof p.pk !== 'string' ||
      env.publicKey?.toLowerCase() !== p.pk.toLowerCase() ||
      d.authorId !== p.d.authorId) {
    return null;
  }
  // T-019: a duty-marked envelope may only carry protocol plumbing.
  if (d.duty === true && !isDutyPayload(p.d)) return null;
  if (typeof p.c !== 'string' || typeof p.s !== 'string') return null;
  // Integrity: signature + recomputed cid must match p.c — anything else
  // is a tampered or malformed payload.
  const inner: SignedObject<any> = {
    data: p.d,
    publicKey: p.pk,
    timestamp: p.ts ?? env.timestamp,
    vectorClock: p.v ?? {},
    previousCid: p.p ?? undefined,
    cid: p.c,
    signature: p.s ?? '',
  };
  if (!(await CryptoUtilsViem.verifySignedObject(inner as never).catch(() => false))) {
    return null;
  }
  // Engine validation on the INNER signed object — the same verdict a
  // plaintext ingest of this record would get (the envelope's own
  // signature was checked at ingest). Rate limits skip: counted already.
  if (ENGINE_ENFORCED_TYPES.has(p.d.type)) {
    validating.add(env.cid);
    try {
      const verdict = await validateRecord(inner, serverView, { skipRateLimit: true });
      // Never cache an engine reject: any verdict can have been computed
      // on an incomplete view mid-convergence (a membership or genesis
      // still unprojected). A bad inner re-validates at the throttle
      // cadence; a good one must never be poisoned by an early verdict.
      if (!verdict.ok) return PENDING;
      // Canonically won a raced same-id genesis: the losers' projections
      // must be evicted (their cids are their envelopes' cids), or this
      // replica keeps deriving from the higher-cid genesis forever.
      const replaced = genesisReplacements.get(inner);
      if (replaced?.length && accountId) {
        for (const cid of replaced) {
          projCache.delete(`${accountId}|${cid}`);
          pendingAttempt.delete(cid);
          projRevision++;
        }
      }
    } catch {
      // A transient validation failure must not cache a reject verdict.
      return PENDING;
    } finally {
      validating.delete(env.cid);
      // Inner validation ran view queries whose type lists excluded THIS
      // envelope (re-entrancy guard) — those partial lists may have been
      // cached. Drop them so outer validation sees the full view.
      innerValidationRan = true;
    }
  }
  return {
    data: p.d,
    publicKey: p.pk,
    timestamp: p.ts ?? env.timestamp,
    vectorClock: p.v ?? {},
    previousCid: p.p ?? undefined,
    cid: env.cid,
    // The sealed record's own cid, for raced-root comparisons (rootCid).
    innerCid: p.c,
    signature: env.signature,
  } as SignedObject<any>;
}

/**
 * Decrypt one held envelope into a projection: `{data: inner, cid:
 * envelopeCid, previousCid: innerPrev, vectorClock: innerV, timestamp:
 * innerTs, signature/publicKey: envelope's}`. Null when we hold no wrap
 * or the inner fails authentication/engine rules — ciphertext stays
 * ciphertext.
 */
export async function projectEnvelope(
  env: SignedObject<any>,
  signer?: SealSigner | null,
): Promise<SignedObject<any> | null> {
  const s = signer ?? activeSealSigner();
  if (!s) return null;
  if (validating.has(env.cid)) return null; // re-entrancy guard
  const cacheId = `${s.accountId}|${env.cid}`;
  // Cache first: already-projected envelopes stay visible inside nested
  // inner validation — dependency chains resolve across passes.
  if (projCache.has(cacheId)) return projCache.get(cacheId) ?? null;
  // No NESTED inner validation: while a checkInner runs, unprojected
  // envelopes read as unavailable — dependent inners get retry verdicts
  // (PENDING) and resolve on later passes once their parents project.
  // Without this every inner validation triggers a full overlay pass
  // re-validating all envelopes — combinatorial blowup.
  if (validating.size >= 1) return null;
  // A retry verdict stands until the store changes: skip re-validating an
  // envelope whose last attempt ran at the current view epoch <60s ago.
  const now = Date.now();
  const lastAttempt = pendingAttempt.get(env.cid);
  const urgent = localWriteDepth > 0;
  if (urgent && lastAttempt && localWriteTried) {
    if (localWriteTried.cids.has(env.cid)) return null;
    localWriteTried.cids.add(env.cid);
  }
  if (lastAttempt && !urgent) {
    if (lastAttempt.rev === projRevision) {
      const gap = Math.min(60_000 * 2 ** Math.min(lastAttempt.streak, 9), PENDING_BACKOFF_MAX_MS);
      // Future timestamps (a backwards clock jump, VM drift, test mocks)
      // are treated as due — a stalled retry only hurts convergence.
      if (lastAttempt.at <= now && now - lastAttempt.at < gap) return null;
      if (lastTimeoutRetryAt <= now &&
          now - lastTimeoutRetryAt < TIMEOUT_RETRY_GAP_MS) return null;
      lastTimeoutRetryAt = now;
    } else {
      if (retryCreditsRev !== projRevision) { retryCreditsRev = projRevision; retryCredits = RETRIES_PER_REVISION; }
      if (retryCredits <= 0) return null;
      retryCredits--;
    }
  }
  // A debt stamped under a jumped-forward clock reads as >MAX out —
  // never legitimately larger than the cap, so treat it as expired.
  const innerDebtLeft = innerDebtUntil - now;
  if (!urgent && innerDebtLeft > 0 && innerDebtLeft <= INNER_DEBT_MAX_MS) return null;
  let proj: SignedObject<any> | null | typeof PENDING = null;

  try {
    const d = env.data ?? {};
    if (d.type === 'private-envelope') {
      const key = await contentKeyFor(serverView, d.communityId, d.epoch, s);
      if (key) {
        const p: SealedPayload | null = openPayload(key, d);
        if (p) {
          const t0 = Date.now();
          proj = await checkInner(env, p, s.accountId);
          // Clamp: a wall-clock jump (user/VM clock change, test mock)
          // inside a run must not defer projection for hours.
          innerDebtUntil = Date.now() +
            Math.min(Math.max(0, Date.now() - t0 - 50) * 3, INNER_DEBT_MAX_MS);
        }
      }
    }
  } catch { /* undecryptable → stays ciphertext */ }
  if (proj === PENDING) {
    if (innerValidationRan) { innerValidationRan = false; invalidateViewCaches(); }
    pendingAttempt.set(env.cid, { // post-invalidation
      rev: projRevision, at: Date.now(),
      streak: (lastAttempt?.rev === projRevision ? lastAttempt.streak : -1) + 1,
    });
    return null; // retry verdicts are never cached
  }
  pendingAttempt.delete(env.cid);
  if (projCache.size >= projCacheMax) {
    // Evict the oldest half, never everything: a wholesale clear made
    // every read re-project under pacing debt, and records the member
    // had just read went missing (m4b4: 44 clears in one run).
    let drop = Math.ceil(projCache.size / 2);
    for (const k of projCache.keys()) { if (drop-- <= 0) break; projCache.delete(k); }
  }
  projCache.set(cacheId, proj);
  // A new projection changes what view queries see: while checkInner ran,
  // nested queries could cache type lists missing this record — bump the
  // view epoch so nothing keeps serving those stale results.
  if (proj) projRevision++;
  if (proj || innerValidationRan) invalidateViewCaches();
  innerValidationRan = false;
  return proj;
}

/**
 * Query overlay: projections of decryptable envelopes whose inner record
 * matches `type` (or any type when undefined). Raw results are untouched.
 */
export async function decryptOverlay(
  type: string | undefined,
  into: SignedObject<any>[],
  signer?: SealSigner | null,
): Promise<SignedObject<any>[]> {
  if (type !== undefined && PLAINTEXT_INFRA.has(type)) return into;
  const s = signer ?? activeSealSigner();
  if (!s) return into;
  if (validating.size >= 1) {
    // Inner-validation re-entrancy: projectEnvelope refuses new work in
    // this state, so a nested overlay's whole envelope view is the cache.
    // Scanning the store would be pure O(envelopes) churn per nested view
    // query — on a large private community that compounds into millions
    // of pending promises and can kill the process.
    const prefix = `${s.accountId}|`;
    for (const [key, proj] of projCache) {
      if (proj && key.startsWith(prefix) &&
          (type === undefined || proj.data?.type === type)) {
        into.push(proj);
      }
    }
    return into;
  }
  const stamp = overlayStamp(s);
  const memoable = stamp !== null;
  const slot = `${s.accountId}|${type ?? '*'}`;
  const memo = memoable ? overlayMemo.get(slot) : undefined;
  if (memo && memo.stamp === stamp) {
    for (const p of memo.projections) into.push(p);
    return into;
  }
  const projections: SignedObject<any>[] = [];
  const rev = storeRevision();
  let envelopes = sortedEnvelopes?.rev === rev ? sortedEnvelopes.list : null;
  if (!envelopes) {
    envelopes = (await serverView.heads('private-envelope')).concat();
    // Deterministic order: (seq, id) ascending. seq is a per-community
    // write-order hint (author-bound ids can't collide), so parents
    // project before the child envelopes that depend on them in the same
    // pass — a child ingested before its parent is no longer transiently
    // invisible on the first read after ingest.
    envelopes.sort((a, b) => {
      const ad = a.data as { seq?: number; id?: string };
      const bd = b.data as { seq?: number; id?: string };
      const ai = String(ad.id ?? ''), bi = String(bd.id ?? '');
      return (ad.seq ?? 0) - (bd.seq ?? 0) || (ai < bi ? -1 : ai > bi ? 1 : 0);
    });
    sortedEnvelopes = { rev, list: envelopes };
  }
  for (const env of envelopes) {
    // Settled envelopes straight from the cache: no async call per envelope.
    const key = `${s.accountId}|${env.cid}`;
    const proj = projCache.has(key) ? projCache.get(key) ?? null : await projectEnvelope(env, s);
    if (proj && (type === undefined || proj.data.type === type)) projections.push(proj);
  }
  // Stored under the stamp taken BEFORE the scan: a projection landing
  // mid-scan bumps the epoch/revision, so the next query rescans.
  if (memoable) {
    if (overlayMemo.size > 200) overlayMemo.clear();
    overlayMemo.set(slot, { stamp: stamp!, projections });
  }
  for (const p of projections) into.push(p);
  return into;
}

/** Direct read of one envelope's plaintext — proof + member reads. */
export async function openEnvelope(
  env: SignedObject<any>,
  signer?: SealSigner | null,
): Promise<Record<string, any> | null> {
  const proj = await projectEnvelope(env, signer);
  return proj ? proj.data : null;
}

// M4b: private-community anon-reveals carry `sealedKey` — resolve it to
// the plaintext key via the holder's content key so anonTally can unlock
// (members only; non-member nodes have no resolver material and the
// reveal stays opaque).
setRevealKeyResolver(async (view, rv) => {
  const d = rv?.data ?? {};
  if (typeof d.key === 'string') return d.key;
  const s = d.sealedKey as { epoch?: number; nonce?: string; ciphertext?: string } | undefined;
  if (!s || typeof s.epoch !== 'number') return null;
  const parent = await view.head(d.voteKind, d.voteId).catch(() => undefined);
  const communityId = parent?.data?.communityId;
  if (typeof communityId !== 'string') return null;
  const contentKey = await contentKeyFor(view, communityId, s.epoch).catch(() => null);
  if (!contentKey) return null;
  return openRevealKey(
    { epoch: s.epoch, nonce: s.nonce ?? '', ciphertext: s.ciphertext ?? '' },
    contentKey, d.voteKind, d.voteId, d.ballotCid,
  );
});
