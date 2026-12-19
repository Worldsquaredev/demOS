/**
 * Mobile M3c decrypt path: open held private-envelopes with the unlocked
 * device key (SecureStore-backed via account.ts) + community-key wraps.
 * Mirrors demos/app/lib/records/envelopes.ts read side — sealing/mobile
 * private-community writes land with the richer app screens later.
 *
 * Decrypted inner records are authenticated before they project: the
 * rebuilt signed object must verify (signature + recomputed cid), the
 * envelope must name the same device key and account as the payload,
 * and engine-known inner types are validated against the node view —
 * a member holding the content key cannot mint records in another
 * member's name.
 */
import type { SignedObject } from '../vendor/hybrid/storage/types';
import type { ReplicaView } from '../vendor/core/records/types';
import {
  generateContentKey, openPayload, sealPayload, unwrapContentKey,
  wrapContentKey, recoverSignerPubKey, pubKeyToAddress, clearSecretCaches,
  type KeyWrap, type SealedPayload,
} from '../vendor/core/records/sealed';
import { communityIdOf } from '../vendor/core/records/logchain';
import { membersOf } from '../vendor/core/records/views';
import { isRetiredGeoId } from '../vendor/core/records/removed';
import { resolveHead } from '../vendor/core/records/heads';
import { bytesToHex, randomBytes } from '@noble/hashes/utils';
import { CryptoUtilsViem } from '../vendor/hybrid/crypto';
import { validateRecord, KNOWN_TYPES } from '../vendor/core/records/engine';
import { genesisReplacements, isDutyPayload } from '../vendor/core/records/validators';
import { openRevealKey, setRevealKeyResolver } from '../vendor/core/voting/anon';
import { getUnlocked, onLock } from './account';

// The unwrap memo holds plaintext content keys — drop it when the
// device locks, like gpoll-secrets' session baseline.
onLock(clearSecretCaches);

interface ObjectStore {
  get(cid: string): Promise<SignedObject<unknown> | undefined>;
  query<T = unknown>(opts: unknown): Promise<SignedObject<T>[]>;
}

/** Record types that stay plaintext even inside private communities —
 *  same list as the app's PLAINTEXT_INFRA (ADR 037: ballot-key records
 *  can never be sealed, an envelope is account-signed). */
export const PLAINTEXT_INFRA = new Set([
  'community', 'membership', 'invite',
  'community-key', 'private-envelope',
  'community-log-entry', 'log-checkpoint',
  'sigchain-link', 'node-note', 'profile',
  'anon-ballot', 'anon-reveal',
]);

export interface SealSigner {
  accountId: string;
  privateKey: string;
  did?: string;
}

const keyCache = new Map<string, string>();
// Cached null = a REJECTED verdict; retry verdicts are never cached.
const projCache = new Map<string, SignedObject<any> | null>();
// Inner records being engine-validated — re-entrancy guard (the engine
// view can reach back into projectEnvelope through the query overlay).
const validating = new Set<string>();
// Envelopes whose last projection returned a retry verdict, re-attempted
// once the store revision moves on or after 60s — re-running a full inner
// validation on every view query while nothing changed is the churn the
// app's pendingAttempt throttle exists to prevent. The revision is
// injected by node.ts (its dataRevision) to keep this file
// import-cycle-free.
const pendingAttempt = new Map<string, { rev: number; at: number; streak: number }>();
// Retry bounds, same as the app's projectEnvelope: a landed
// projection bumps the store revision, re-arming EVERY pending
// envelope's throttle — O(N^2) inner validations back-to-back.
// Cap projection-triggered retries at 4 per new revision and space
// 60s-timeout retries 250ms apart.
const RETRIES_PER_REVISION = 4;
const TIMEOUT_RETRY_GAP_MS = 250;
// Long-backoff lane, same as the app's projectEnvelope: pending-class
// verdicts only change when new records land, so each repeat at the
// same store revision doubles the wait to a 30-minute ceiling, reset
// by any store write.
const PENDING_BACKOFF_MAX_MS = 30 * 60_000;
let retryCreditsRev = -1;
let retryCredits = 0;
let lastTimeoutRetryAt = 0;
// Pace EXPENSIVE inner validation to ~25% duty cycle, same as the
// app's projectEnvelope: each checkInner run defers the next by 3x
// its duration beyond 50ms, so a replay's second-scale validations
// cannot saturate the JS thread while cheap runs stay free.
let innerDebtUntil = 0;
// Upper bound on a single pacing deferral — clock jumps (VM/user time
// change, test mocks) make an unbounded debt lock projection for hours.
const INNER_DEBT_MAX_MS = 5_000;
// Depth of in-flight LOCAL write validations (the member's own write).
// Pacing and the pending-retry throttle protect the JS thread from replay;
// applied to a local write they hide a parent the member can see and the
// write fails terminally (missing-parent / missing-poll). While > 0,
// projection attempts skip those throttles — each is still fully
// validated by checkInner, so no guarantee is relaxed.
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
let storeRevision: () => number = () => 0;
export function bindStoreRevision(read: () => number): void {
  storeRevision = read;
}

// Projections held per account x envelope. Sized above a large node's
// working set; the bound only caps memory.
let projCacheMax = 10_000;
/** Test hook: set the projection cache cap, returning the previous one. */
export function _setProjCacheMaxForTests(n: number): number {
  const prev = projCacheMax; projCacheMax = n; return prev;
}
export const _projCacheSizeForTests = () => projCache.size;

// Bumps whenever a projection lands or the cache is dropped — with the
// store revision, the account and a 1 s bucket it keys the view overlay
// memo (node-view.ts), so a query does not re-walk every envelope.
let projLanded = 0;
/** This account's cached projection of `cid` (null = cached "can't
 *  project"), or undefined when not cached — lets an overlay rescan skip
 *  the async projectEnvelope call for envelopes already settled. */
export function peekProjection(cid: string): SignedObject<any> | null | undefined {
  const u = getUnlocked();
  if (!u) return undefined;
  const k = `${u.accountId}|${cid}`;
  return projCache.has(k) ? projCache.get(k) ?? null : undefined;
}
export const currentStoreRevision = (): number => storeRevision();

/** Overlay memo key, or null when the overlay must be recomputed (a local
 *  write's urgent pass, nested inner validation, locked). */
export function overlayStamp(): string | null {
  const u = getUnlocked();
  if (!u || localWriteDepth > 0 || validating.size >= 1) return null;
  return `${u.accountId}|${storeRevision()}|${projLanded}|${Math.floor(Date.now() / 1_000)}`;
}

export function invalidateEnvelopeCache() {
  keyCache.clear();
  projCache.clear();
  pendingAttempt.clear();
  projLanded++;
}

/** Content key for one community epoch, or null when this node's
 *  account holds no wrap (non-member → ciphertext stays ciphertext). */
export async function contentKeyFor(
  storage: ObjectStore, communityId: string, epoch: number,
): Promise<string | null> {
  const u = getUnlocked();
  if (!u) return null;
  // Account-scoped cache — same rule as the server overlay.
  const cacheId = `${u.accountId}|${communityId}|${epoch}`;
  const hit = keyCache.get(cacheId);
  if (hit) return hit;
  for (const k of await communityKeys(storage, communityId)) {
    if (k.data.epoch !== epoch) continue;
    const wrap = (k.data.wraps ?? []).find((w: KeyWrap) => w.accountId === u.accountId);
    if (!wrap) continue;
    const key = unwrapContentKey(u.device.privateKey, u.accountId, wrap);
    if (key) {
      if (keyCache.size > 256) keyCache.clear();
      keyCache.set(cacheId, key);
      return key;
    }
  }
  return null;
}

/** Decrypt one envelope → its inner record data, or null. */
export async function openEnvelope(
  storage: ObjectStore, env: SignedObject<any>,
): Promise<Record<string, any> | null> {
  const proj = await projectEnvelope(storage, env);
  return proj ? proj.data : null;
}

/** Retry verdict sentinel — never cached. */
const PENDING = Symbol('pending');

/** Authenticate the inner record; returns projection | null | PENDING —
 *  same checks as the server overlay (see app/lib/records/envelopes.ts). */
async function checkInner(
  storage: ObjectStore, env: SignedObject<any>, p: SealedPayload,
): Promise<SignedObject<any> | null | typeof PENDING> {
  const d = env.data ?? {};
  if (typeof p.d?.type !== 'string' || typeof p.d?.id !== 'string') return null;
  if (typeof p.pk !== 'string' ||
      env.publicKey?.toLowerCase() !== p.pk.toLowerCase() ||
      d.authorId !== p.d.authorId) return null;
  // T-019: a duty-marked envelope may only carry protocol plumbing.
  if (d.duty === true && !isDutyPayload(p.d)) return null;
  if (typeof p.c !== 'string' || typeof p.s !== 'string') return null;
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
  if (KNOWN_TYPES.has(p.d.type)) {
    validating.add(env.cid);
    try {
      // Validate against the overlay view (deferred require — node-view
      // imports this module): sealed parents only exist as projections,
      // so a plaintext view would retry forever (same as the app's
      // checkInner → serverView). Dynamic import() is not used anywhere
      // in this package — Hermes/Jest run CJS.
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { nodeView } = require('./node-view') as typeof import('./node-view');
      const verdict = await validateRecord(
        inner, nodeView(), { skipRateLimit: true });
      // Never cache an engine reject: any verdict can have been computed
      // on an incomplete view mid-convergence (a membership or genesis
      // still unprojected). A bad inner re-validates at the throttle
      // cadence; a good one must never be poisoned by an early verdict.
      if (!verdict.ok) {
        return PENDING;
      }
      // Canonically won a raced same-id genesis: evict the losers'
      // projections (their cids are their envelopes' cids) — same rule
      // as the app overlay or this replica keeps deriving from the
      // higher-cid genesis forever.
      const u = getUnlocked();
      const replaced = genesisReplacements.get(inner);
      if (replaced?.length && u) {
        for (const cid of replaced) {
          projCache.delete(`${u.accountId}|${cid}`);
          pendingAttempt.delete(cid);
          projLanded++;
        }
      }
    } catch {
      return PENDING; // transient — never cache a reject verdict
    } finally {
      validating.delete(env.cid);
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

/** Decrypt one envelope into a projection SignedObject (envelope cid,
 *  inner data/prev/clock/ts) — same shape as the server overlay. */
export async function projectEnvelope(
  storage: ObjectStore, env: SignedObject<any>,
): Promise<SignedObject<any> | null> {
  if (validating.has(env.cid)) return null; // re-entrancy guard
  const u = getUnlocked();
  if (!u) return null;
  // Projections are account-scoped: a projection must never be visible
  // to an account that couldn't decrypt the envelope itself (and a
  // can't-decrypt null must not stick across account switches).
  const cacheId = `${u.accountId}|${env.cid}`;
  // Cache first: already-projected envelopes stay visible inside nested
  // inner validation — dependency chains resolve across passes.
  if (projCache.has(cacheId)) return projCache.get(cacheId) ?? null;
  // No NESTED inner validation: while a checkInner runs, unprojected
  // envelopes read as unavailable — dependent inners get retry verdicts
  // (PENDING, never cached) and resolve on later passes once their
  // parents project. Without this every inner validation triggers a
  // full overlay pass re-validating all envelopes — combinatorial
  // blowup (same guard as the app's projectEnvelope).
  if (validating.size >= 1) return null;
  const now = Date.now();
  const lastAttempt = pendingAttempt.get(env.cid);
  const urgent = localWriteDepth > 0;
  if (urgent && lastAttempt && localWriteTried) {
    if (localWriteTried.cids.has(env.cid)) return null;
    localWriteTried.cids.add(env.cid);
  }
  if (lastAttempt && !urgent) {
    if (lastAttempt.rev === storeRevision()) {
      const gap = Math.min(60_000 * 2 ** Math.min(lastAttempt.streak, 9), PENDING_BACKOFF_MAX_MS);
      // Future timestamps (a backwards clock jump, VM drift, test mocks)
      // are treated as due — a stalled retry only hurts convergence.
      if (lastAttempt.at <= now && now - lastAttempt.at < gap) return null;
      if (lastTimeoutRetryAt <= now &&
          now - lastTimeoutRetryAt < TIMEOUT_RETRY_GAP_MS) return null;
      lastTimeoutRetryAt = now;
    } else {
      const rev = storeRevision();
      if (retryCreditsRev !== rev) { retryCreditsRev = rev; retryCredits = RETRIES_PER_REVISION; }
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
      const key = await contentKeyFor(storage, d.communityId, d.epoch);
      if (key) {
        const p = openPayload(key, d);
        if (p) {
          const t0 = Date.now();
          proj = await checkInner(storage, env, p);
          // Clamp: a wall-clock jump (user/VM clock change, test mock)
          // inside a run must not defer projection for hours.
          innerDebtUntil = Date.now() +
            Math.min(Math.max(0, Date.now() - t0 - 50) * 3, INNER_DEBT_MAX_MS);
        }
      }
    }
  } catch { /* stays ciphertext */ }
  if (proj === PENDING) {
    pendingAttempt.set(env.cid, {
      rev: storeRevision(), at: Date.now(),
      streak: (lastAttempt?.rev === storeRevision() ? lastAttempt.streak : -1) + 1,
    });
    return null;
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
  if (proj) projLanded++;
  return proj;
}

/** True while an inner record's engine validation is running — new
 *  projections are refused in this state, so the view overlay should
 *  serve cachedProjections instead of scanning the envelope store. */
export function innerValidationActive(): boolean {
  return validating.size >= 1;
}

/** Cached projections visible to the unlocked account — the complete
 *  nested envelope view while innerValidationActive(). */
export function cachedProjections(type?: string): SignedObject<any>[] {
  const u = getUnlocked();
  if (!u) return [];
  const prefix = `${u.accountId}|`;
  const out: SignedObject<any>[] = [];
  for (const [k, proj] of projCache) {
    if (proj && k.startsWith(prefix) &&
        (type === undefined || proj.data?.type === type)) out.push(proj);
  }
  return out;
}

/* --------------- M4b-6 write side (port of app envelopes) --------------- */

/** Held community-key record HEADS for a community, seq ascending
 *  (per-id head resolution — used by both the decrypt and write sides). */
export async function communityKeys(
  storage: ObjectStore, communityId: string,
): Promise<SignedObject<any>[]> {
  const all = (await storage.query({ type: 'community-key' } as never) as SignedObject<any>[])
    .filter((k) => k.data?.communityId === communityId);
  const byId = new Map<string, SignedObject<any>[]>();
  for (const k of all) {
    const id = k.data?.id;
    if (!id) continue;
    byId.set(id, [...(byId.get(id) ?? []), k]);
  }
  const heads: SignedObject<any>[] = [];
  for (const vs of byId.values()) {
    const h = resolveHead(vs).head;
    if (h) heads.push(h);
  }
  return heads.sort((a, b) => (a.data.seq ?? 0) - (b.data.seq ?? 0));
}

export async function communityKeyHead(
  storage: ObjectStore, communityId: string,
): Promise<SignedObject<any> | undefined> {
  const keys = await communityKeys(storage, communityId);
  return keys[keys.length - 1];
}

/**
 * Recover a member account's current device secp256k1 public key: the
 * member's own signed records are the key-transport proof (sigchains
 * store only addresses). Same rule as the app: pick the pubkey whose
 * derived address is an unrevoked sigchain device, preferring the
 * newest record.
 */
export async function memberPubKey(
  view: ReplicaView, accountId: string,
): Promise<string | null> {
  return (await memberPubKeys(view, accountId))[0] ?? null;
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
    : (await view.heads('membership', (d: any) => d.authorId === accountId));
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

/** Port of the app's boundDeviceDids: every did a device may serve as —
 *  itself plus the duty address of each live duty-key head bound to it.
 *  A locked relay answers /api/relay/key with its duty did (ADR 076). */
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
 * Owner writes the next community-key for `communityId` — port of the
 * app's issueCommunityKey: wraps for every joined member with a
 * discoverable device pubkey; `bumpEpoch` rotates the content key on
 * member removal, otherwise the existing key is re-wrapped so a joined
 * member can also read history (D39).
 */
export async function issueCommunityKey(
  storage: ObjectStore,
  view: ReplicaView,
  communityId: string,
  signer: SealSigner,
  store: (data: Record<string, any>) => Promise<SignedObject<any>>,
  opts: { bumpEpoch?: boolean } = {},
): Promise<SignedObject<any> | null> {
  const comm = await view.head('community', communityId);
  if (!comm || comm.data.ownerId !== signer.accountId) return null;
  const keys = await communityKeys(storage, communityId);
  const prev = keys[keys.length - 1];
  const epoch = opts.bumpEpoch ? (prev?.data.epoch ?? 0) + 1 : (prev?.data.epoch ?? 1);
  let contentKey: string | null = null;
  if (!opts.bumpEpoch && prev) {
    contentKey = await contentKeyFor(storage, communityId, prev.data.epoch);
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
 * owner's account key, which is absent while the device is locked — a
 * member who joined then never receives a wrap. On each unlock the
 * owner issues a new wrap version covering joined members missing from
 * the head key (same epoch — re-wrap, not rotation).
 */
export async function reconcileCommunityKeyWraps(
  storage: ObjectStore,
  view: ReplicaView,
  signer: SealSigner,
  store: (data: Record<string, any>) => Promise<SignedObject<any>>,
): Promise<string[]> {
  const comms = await view.heads('community', (d) =>
    d.visibility === 'private' && d.ownerId === signer.accountId);
  const rekeyed: string[] = [];
  for (const comm of comms) {
    const communityId = comm.data.id as string;
    const head = await communityKeyHead(storage, communityId);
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
    const wrote = await issueCommunityKey(storage, view, communityId, signer, store);
    if (wrote) {
      invalidateEnvelopeCache();
      rekeyed.push(communityId);
    }
  }
  return rekeyed;
}

/** Decide whether `payload` must be sealed: returns the private
 *  community id, or null when the record stays plaintext. */
export async function sealCommunityOf(
  view: ReplicaView, payload: Record<string, any>,
): Promise<string | null> {
  const t = payload?.type;
  if (typeof t !== 'string' || PLAINTEXT_INFRA.has(t)) return null;
  const communityId = await communityIdOf(view, payload).catch(() => undefined);
  if (!communityId || isRetiredGeoId(communityId)) return null;
  const comm = await view.head('community', communityId);
  if (comm?.data?.visibility !== 'private') return null;
  return communityId;
}

/**
 * Build the `private-envelope` data sealing an already-signed inner
 * record under the community's head epoch. Lazily issues the first
 * community-key when the signer is the owner. Throws
 * Error('no-content-key') when the signer has no usable wrap — writing
 * plaintext instead would leak (never done).
 */
export async function sealSigned(
  storage: ObjectStore,
  view: ReplicaView,
  signed: SignedObject<any>,
  signer: SealSigner,
  store: (data: Record<string, any>) => Promise<SignedObject<any>>,
): Promise<Record<string, any>> {
  const communityId = (await sealCommunityOf(view, signed.data))!;
  let keyHead = await communityKeyHead(storage, communityId);
  if (!keyHead) {
    await issueCommunityKey(storage, view, communityId, signer, store);
    keyHead = await communityKeyHead(storage, communityId);
  }
  if (!keyHead) throw new Error('no-content-key');
  const epoch = keyHead.data.epoch;
  const contentKey = await contentKeyFor(storage, communityId, epoch);
  if (!contentKey) throw new Error('no-content-key');
  const envelopes = await view.heads('private-envelope',
    (d: any) => d.communityId === communityId);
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
    id: `${communityId}|${signer.accountId}|${bytesToHex(randomBytes(8))}`,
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

/**
 * M4b-6: register the sealedKey resolver once, with the node's object
 * store injected (envelopes.ts cannot import node.ts — circular). Same
 * semantics as the app: private-community anon-reveals carry
 * `sealedKey`; a member holding the content key resolves it so
 * anonTally can unlock — non-members get no resolver material.
 */
export function initEnvelopeResolvers(storage: ObjectStore): void {
  setRevealKeyResolver(async (view, rv) => {
    const d = rv?.data ?? {};
    if (typeof d.key === 'string') return d.key;
    const s = d.sealedKey as { epoch?: number; nonce?: string; ciphertext?: string } | undefined;
    if (!s || typeof s.epoch !== 'number') return null;
    const parent = await view.head(d.voteKind, d.voteId).catch(() => undefined);
    const communityId = parent?.data?.communityId;
    if (typeof communityId !== 'string') return null;
    const contentKey = await contentKeyFor(storage, communityId, s.epoch).catch(() => null);
    if (!contentKey) return null;
    return openRevealKey(
      { epoch: s.epoch, nonce: s.nonce ?? '', ciphertext: s.ciphertext ?? '' },
      contentKey, d.voteKind, d.voteId, d.ballotCid,
    );
  });
}
