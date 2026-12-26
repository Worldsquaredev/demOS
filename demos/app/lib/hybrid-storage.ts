/**
 * HybridStorage facade
 *
 * Wires the real HybridStorage implementation (demos/lib/hybrid) into the
 * app layer. The durable FileAdapter is the source of truth on the server;
 * InMemoryAdapter serves as a fast cache (and as the only adapter in tests).
 *
 * Signing identity: the unlocked device key from lib/device/keystore
 * (one account per install). `setNodeIdentity` remains as a test/override
 * hook. With no unlocked device and no override, store() throws
 * DeviceLockedError — routes are session-gated so this only fires for
 * background writes.
 */

import { HybridStorage, createHybridStorage } from '../../lib/hybrid/storage/HybridStorage';
import { InMemoryAdapter } from '../../lib/hybrid/storage/InMemoryAdapter';
import { FileAdapter } from '../../lib/hybrid/storage/FileAdapter';
import type { Identity } from '../../lib/hybrid/identity';
import { CryptoUtilsViem } from '../../lib/hybrid/crypto';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import type { SignedObject, QueryOptions, StorageAdapter } from '../../lib/hybrid/storage/types';
import { compareClocks, mergeClocks, mergeData } from './crdt-merge';
import { PEER_AUTH_MESSAGE, openPeerSync, peerAllowlist } from './peer-auth';
import { listSyncCandidates, addCandidate, addExchangedCandidate, recordAttempt, startLanDiscovery, entryNodeOrigins } from './network/discovery';
import { attemptDue } from '../../lib/core/records/peers';
import { RESPONSE_CHALLENGE_HEADER, RESPONSE_DID_HEADER, newChallenge, verifySignedResponse } from '../../lib/core/records/dht';
import { discoveryServices, lookupDiscoveryContacts, discoveryPageUrl,
  verifiedDiscoveryPage, type DiscoveryContact } from '../../lib/core/records/lab-discovery';
import { DEFAULT_RENDEZVOUS_NODES, lookupRendezvous } from '../../lib/core/records/rendezvous';
import {
  DeviceLockedError,
  deviceBoot,
  getUnlocked,
  invalidateSigchainCache,
  loadSigchain,
} from './device/keystore';
import { loadDutyKey, getDutyKeySync } from './device/duty-key';
import { validateAuthorship } from '../../lib/core/identity/sigchain';
import { validateRecord } from '../../lib/core/records/engine';
import { createVerifyBudget, type VerifyBudget } from '../../lib/core/records/verify-budget';
import { createKeyedLock, type KeyedLock } from '../../lib/core/records/keyed-lock';
import { ANON_TYPES, genesisReplacements } from '../../lib/core/records/validators';
import { nonWinningAnswerCids, gpollAnswerSeq, isPreResetAnswer } from '../../lib/core/gpolls';
import { logHeads, headsHash } from '../../lib/core/records/logchain';
import { ENGINE_ENFORCED_TYPES, RecordRejected, ensureTestAccount, OWNED_DOCS, engineOptedOut } from './records/enforced';
import { shouldHold, communityScopePending, scopeParentSkipped } from '../../lib/core/records/share';
import { ingestRank } from '../../lib/core/records/order';
import { purgedCids } from '../../lib/core/records/purge';
import { removedReason } from '../../lib/core/records/removed';
import { purgeRemoved, removalPurgeDue } from '../../lib/core/records/removal-purge';
import { serverView, invalidateServerView } from './records/server-view';
import {
  pendingAdd, pendingDrain, pendingGpollSeats, pendingGpollSeat, pendingGpollDrop,
  type ParkedGpoll,
} from './records/pending-queue';
import type { SigchainLinkData } from '../../lib/core/identity/types';
import path from 'path';

export { DeviceLockedError };
export type { SignedObject, QueryOptions, StorageAdapter };

// FileAdapter first (durable source of truth), InMemoryAdapter as fast cache.
// Writes go to both; reads hit FileAdapter first, fall back to memory.
const isServer = typeof window === 'undefined';
// Jest must not share the durable FileAdapter — its append-only log
// accumulates across suites and runs, polluting storage reads.
const isTest = typeof process.env.JEST_WORKER_ID !== 'undefined';
const pendingDrainsForTests = new Set<Promise<void>>();
// DEMOS_DATA_DIR lets a second node run with its own durable state +
// identity (default .data — backwards compatible).
const dataDir = process.env.DEMOS_DATA_DIR || '.data';
const durableAdapter = isServer && !isTest
  ? new FileAdapter(path.join(dataDir, 'hybrid-storage.jsonl')) : null;
const adapters: StorageAdapter[] = durableAdapter
  ? [durableAdapter, new InMemoryAdapter()]
  : [new InMemoryAdapter()];

// Next bundles each route separately — shared state (the store itself,
// signing identities, sync bookkeeping) lives on globalThis so every
// bundle sees the same instance.
interface SyncStatus {
  peer: string | null;
  /** Node DID that proved itself on the last connected pull, when it did. */
  peerDid?: string | null;
  /** Starter-free discovery: last DHT walk and how many nodes proved themselves. */
  dht?: { lastLookup: string; queried: number; authenticated: number } | null;
  connectivity: string;
  lastAttempt: string | null;
  lastSync: string | null;
  error: string | null;
}
interface DemosStorageGlobal {
  storage: ReturnType<typeof createHybridStorage>;
  nodeIdentity: Identity | null;
  testSigner: { privateKey: string; publicKey: string; did: string } | null;
  syncStatus: SyncStatus;
  pendingPush: SignedObject<unknown>[];
  pullStarted: boolean;
  /** Highest peer record timestamp pulled so far (sync page cursor). */
  pullCursor: number;
  /** Per-origin pull cursor: the peer's receive seq plus the peer's
   *  storeId so a wiped peer store restarts the cursor at 0. */
  pullCursors?: Record<string, { storeId: string; seq: number; pendingSeq?: number }>;
  /** Entry nodes of the current pull pass (forwarding targets). */
  entryOrigins?: string[];
  pullCursorsLoaded?: boolean;
  /** ADR 046: successful pulls counter — poll-key creation on a
   *  non-genesis device waits for one inside the unlock session. */
  gpollPullCount?: number;
  /** Last starter-free DHT walk (ms). */
  dhtLookupAt?: number;
  dhtSeedKey?: string;
  /** Bumped by keystore.lock() — ends the custody sync-wait session. */
  gpollLockSeq?: number;
  /** ADR 046: per-source bad-ring-sig budget for gpoll-answer ingest. */
  gpollVerifyBudget?: VerifyBudget;
  gpollInboundBudget?: VerifyBudget;
  /** ADR 046: per-(pollId, tag) serialization of answer check-then-store. */
  gpollAnswerLock?: KeyedLock;
}
const PAGE_SIZE = 500;
const MAX_PAGES_PER_TICK = 20;
const GS: DemosStorageGlobal = ((globalThis as unknown) as {
  __demosStorage?: DemosStorageGlobal;
}).__demosStorage ??= {
  storage: createHybridStorage(adapters, { debug: false }),
  nodeIdentity: null,
  testSigner: null,
  syncStatus: {
    peer: process.env.DEMOS_PEER_URL || null,
    connectivity: process.env.DEMOS_PEER_URL ? 'waiting' : 'not-configured',
    lastAttempt: null,
    lastSync: null,
    error: null,
  },
  pendingPush: [],
  pullStarted: false,
  pullCursor: 0,
};
GS.pullCursor ??= 0; // globals created by an older module version (dev reload)
const storage = GS.storage;
const syncStatus = GS.syncStatus;
const pendingPush = GS.pendingPush;

/** ADR 046: per-source bad-ring-sig budget for gpoll-answer ingest —
 *  one instance per process (on GS so every Next route bundle shares). */
const gpollVerifyBudget = (): VerifyBudget =>
  (GS.gpollVerifyBudget ??= createVerifyBudget());

/** ADR 046: shared cap across ALL inbound gpoll-answer pushes — peer
 *  DIDs are free to mint in open mode, so a flooder rotates identities
 *  and never trips a per-peer budget. Applies only where the sender
 *  pushed to us ('inbound:*' — sync push + relay delivery), never to
 *  records we chose to pull. */
const gpollInboundBudget = (): VerifyBudget =>
  (GS.gpollInboundBudget ??= createVerifyBudget({ maxFailures: 500 }));

/** ADR 046: one keyed lock per process (on GS so every Next route bundle
 *  shares it) — makes a gpoll-answer's check-then-store atomic per
 *  (pollId, tag). A peer sending N concurrent valid answers for one seat
 *  pays one ring verify and leaves one stored record, not N. */
const gpollAnswerLock = (): KeyedLock =>
  (GS.gpollAnswerLock ??= createKeyedLock());

// Test/override hook — production signing identity is the unlocked device.
// Under Jest, suites store records without a device key; give each test
// process one stable throwaway signer so signed objects still verify.
// Production code paths never reach this — it only exists inside tests.
function fallbackTestSigner() {
  if (!isTest) return null;
  if (!GS.testSigner) {
    const privateKey = generatePrivateKey();
    const account = privateKeyToAccount(privateKey);
    GS.testSigner = {
      privateKey,
      publicKey: account.address,
      did: `did:ethr:${account.address.toLowerCase()}`,
    };
  }
  return GS.testSigner;
}

/** The active signing identity: unlocked device key, else the durable
    node identity (a locked node keeps syncing and relaying under it —
    ADR 075), else the test override, else the Jest fallback. Duty-typed
    records are signed with the duty key explicitly via store()'s
    signer override (ADR 076), never through this identity. */
function activeSigner():
  | { privateKey: string; publicKey: string; did: string; accountId?: string }
  | null {
  const u = getUnlocked();
  if (u) {
    return {
      privateKey: u.device.privateKey,
      publicKey: u.device.address,
      did: u.device.did,
      accountId: u.accountId,
    };
  }
  if (GS.nodeIdentity) {
    return {
      privateKey: GS.nodeIdentity.privateKey,
      publicKey: GS.nodeIdentity.publicKey,
      did: GS.nodeIdentity.did,
    };
  }
  return fallbackTestSigner();
}

/** ADR 075/076: the NETWORK signing identity — unlocked device key,
 *  else the durable node identity, else the duty key once its cache is
 *  warm (peer auth, discovery, relay identity). Record writes never use
 *  this; they go through store()'s explicit signer. */
// Final engine refusals by cid (bounded; oldest dropped first).
const finalRejects = new Map<string, string>();
function noteFinalReject(cid: string, reason: string): void {
  finalRejects.delete(cid);
  finalRejects.set(cid, reason);
  if (finalRejects.size > 2000) finalRejects.delete(finalRejects.keys().next().value as string);
}

function netSigner():
  | { privateKey: string; publicKey: string; did: string; accountId?: string }
  | null {
  const s = activeSigner();
  if (s?.privateKey) return s;
  const dk = getDutyKeySync();
  if (dk) {
    return {
      privateKey: dk.privateKey, publicKey: dk.address,
      did: dk.did, accountId: dk.accountId,
    };
  }
  return s;
}

/** A signing identity is available (unlocked device, durable node
    identity, warmed duty key, or test override). */
function hasSigner(): boolean {
  return netSigner() !== null;
}

// Per-peer pull cursors: persisted to <dataDir>/sync-cursors.json so a
// restart resumes where it left off (mobile already does this via
// AsyncStorage). Atomic tmp+rename, same pattern as peers.json.
const CURSOR_FILE = 'sync-cursors.json';
function cursorDisk() {
  // Same guard as network/discovery.disk(): no Node modules on mobile or
  // real browsers, but Jest (which defines a jsdom window) still writes.
  if (typeof process === 'undefined' || !process.versions?.node ||
      (typeof window !== 'undefined' && process.env.JEST_WORKER_ID === undefined)) return null;
  try {
    const fs = require('fs') as typeof import('fs');
    const directory = process.env.DEMOS_DATA_DIR || '.data';
    return { fs, directory, file: path.join(directory, CURSOR_FILE) };
  } catch { return null; }
}
/**
 * ADR 077 / 080: the one-time purge on the first 0.1.6 start (again only
 * when the list version or the global poll cutoff changes). The marker
 * lives beside the store; the count goes to the log.
 */
async function runRemovalPurge(): Promise<{ count: number } | null> {
  const disk = cursorDisk();
  if (!disk) return null;
  const marker = path.join(disk.directory, 'removal-purge.json');
  let prev: unknown = null;
  try { prev = JSON.parse(disk.fs.readFileSync(marker, 'utf8')); } catch { /* first run */ }
  if (!removalPurgeDue(prev as never)) return null;
  const next = await purgeRemoved(
    () => storage.query({}) as Promise<SignedObject<any>[]>,
    (cid) => storage.delete(cid),
  );
  if (next.count) invalidateServerView();
  disk.fs.mkdirSync(disk.directory, { recursive: true });
  disk.fs.writeFileSync(marker, JSON.stringify(next));
  console.log(`[HybridStorage] Removal list ${next.list}: purged ${next.count} record(s)`);
  return next;
}

function loadPullCursors() {
  if (GS.pullCursorsLoaded) return;
  GS.pullCursorsLoaded = true;
  GS.pullCursors ??= {};
  const d = cursorDisk();
  if (!d) return;
  try {
    const parsed = JSON.parse(d.fs.readFileSync(d.file, 'utf8'));
    for (const [origin, cursor] of Object.entries(parsed ?? {})) {
      // {storeId, seq} objects only — legacy numeric timestamp/seq
      // cursors are discarded and that origin restarts from 0.
      const c = cursor as { storeId?: unknown; seq?: unknown };
      if (c && typeof c.seq === 'number' && Number.isFinite(c.seq) && c.seq >= 0 &&
          typeof c.storeId === 'string') {
        GS.pullCursors[origin] = { storeId: c.storeId, seq: c.seq };
      }
    }
  } catch { /* Missing/corrupt cursor file → start from zero. */ }
}
function persistPullCursors() {
  const d = cursorDisk();
  if (!d) return;
  try {
    d.fs.mkdirSync(d.directory, { recursive: true });
    const tmp = `${d.file}.${process.pid}.tmp`;
    d.fs.writeFileSync(tmp, JSON.stringify(GS.pullCursors ?? {}), { mode: 0o600 });
    d.fs.renameSync(tmp, d.file);
  } catch (e: any) {
    console.warn('[HybridStorage] Cannot persist pull cursors:', e?.message ?? e);
  }
}

// Optional peer sync: if DEMOS_PEER_URL is set, periodically pull SignedObjects
// from the peer's /api/storage/sync and ingest them locally. Push happens on
// write via the same endpoint in reverse — this is the P2P substrate's
// first real evidence path. Server-side only.
// Objects whose push-on-write failed — retried once per pull tick, then
// dropped (the pull loop remains the eventual-convergence guarantee).
// Started once per process (see GS.pullStarted) even though each route
// bundle loads this module afresh.
const pullSeen = new Set<string>();
// Cids that failed pull ingest transiently (unverifiable signature —
// usually a sigchain that hasn't landed — or 'unauthorized'), keyed to a
// failure count so the page cursor can be held back for a bounded retry
// instead of permanently skipping past the record's timestamp.
const pullRetry = new Map<string, number>();
// Record ids permanently given up on (share-skipped or retries
// exhausted). A scope reference to one of these can never resolve, so
// children of a skipped parent must not be treated as pending.
const pullSkippedIds = new Set<string>();
const PULL_RETRY_MAX = 40;

/**
 * F2 late-join history: a 'joined' membership for this account widens
 * what shouldHold keeps — records skipped while the account was outside
 * the community must be re-served, so every pull cursor restarts at 0
 * and the seen/retry sets forget the skips. Runs on ingest and on local
 * membership writes (records/write.ts).
 */
// Bumped on every join reset: a pull that was already in flight when
// the reset landed must not write its advanced cursor back over seq 0.
let pullResetGen = 0;
export function maybeResetPullState(obj: SignedObject<unknown>): void {
  const d = (obj?.data ?? {}) as { type?: string; accountId?: string; status?: string };
  if (d.type !== 'membership' || d.status !== 'joined') return;
  if (d.accountId !== activeSigner()?.accountId) return;
  resetPullState();
}

/**
 * Unlock is the same kind of capability boundary as a join: while
 * locked the envelope overlay projects nothing, so member records were
 * skipped under the weaker view — forget those skips and re-serve.
 */
export function resetPullState(): void {
  pullResetGen += 1;
  pullSeen.clear();
  pullRetry.clear();
  pullSkippedIds.clear();
  GS.pullCursors ??= {};
  for (const peer of Object.keys(GS.pullCursors)) {
    const c = GS.pullCursors[peer];
    // Rewind only as far as the earliest record this peer served that we
    // dropped or still owe a retry — not to 0. Records served after it
    // and already held are skipped cheaply on re-delivery (see the held
    // fast-path in pullPeer), so the replay cost is proportional to the
    // pending set, not the whole store.
    const rewind = typeof c.pendingSeq === 'number' ? Math.min(c.seq, c.pendingSeq) : 0;
    // Keep the floor: a second reset before the replay lands (membership
    // fires on ingest AND local write) must rewind to the same point,
    // not fall back to a full re-pull.
    GS.pullCursors[peer] = { storeId: c.storeId, seq: rewind, pendingSeq: c.pendingSeq };
  }
  persistPullCursors();
}
const pullPeer = async (peer: string, contact?: DiscoveryContact, expectDid?: string) => {
    GS.pullCursors ??= {};
    const resetAtStart = pullResetGen;
    let cursor = GS.pullCursors[peer]?.seq ?? 0;
    const startSeq = cursor;
    let storeReset = false;
    let peerStoreId = GS.pullCursors[peer]?.storeId;
    // Pulls do nothing while there is no signer at all — the handshake
    // cannot be signed. A locked device signs with its duty key once the
    // cache is warm (ADR 075/076).
    await loadDutyKey().catch(() => null);
    if (!hasSigner()) {
      syncStatus.connectivity = 'locked';
      return false;
    }
    const discoverySigner = contact ? netSigner()?.did : undefined;
    syncStatus.lastAttempt = new Date().toISOString();
    // Retry pending pushes first — cheap, same auth path.
    while (pendingPush.length > 0 && peer === process.env.DEMOS_PEER_URL?.replace(/\/+$/, '')) {
      const obj = pendingPush.shift()!;
      try {
        const res = await fetch(`${peer}/api/storage/sync`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(await hybridStorage.peerAuthHeaders(`${peer}/api/storage/sync`)),
          },
          body: JSON.stringify({ objects: [obj] }),
        });
        if (!res.ok) throw new Error('push rejected');
      } catch {
        // Still unreachable — drop; pull convergence covers it.
      }
    }
    try {
      // Page forward by the peer's local RECEIVE sequence, not record
      // timestamps — a record the peer stored late (relayed, or with a
      // coarse anonymous-voting timestamp) still arrives even though our
      // cursor is already past its timestamp.
      const data: SignedObject<unknown>[] = [];
      let peerDid = contact?.did ?? expectDid;
      for (let page = 0; page < MAX_PAGES_PER_TICK; page++) {
        const pageUrl = new URL(`${peer}/api/storage/sync?limit=${PAGE_SIZE}&afterSeq=${cursor}`).href;
        const url = contact ? discoveryPageUrl(pageUrl) : pageUrl;
        const challenge = contact ? undefined : newChallenge();
        const res = await fetch(url, {
          headers: {
            ...(await hybridStorage.peerAuthHeaders(`${peer}/api/storage/sync`)),
            ...(challenge ? { [RESPONSE_CHALLENGE_HEADER]: challenge } : {}),
          },
          redirect: 'error',
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) throw new Error(`Peer returned HTTP ${res.status}`);
        let json: any;
        if (challenge) {
          const text = await res.text();
          const claimedDid = res.headers.get(RESPONSE_DID_HEADER);
          const expected = peerDid ?? claimedDid;
          if (!expected || !(await verifySignedResponse(expected, url, challenge, text, res.headers))) {
            throw new Error(expectDid ? 'Peer did not prove its discovered identity' : 'Peer did not prove its identity');
          }
          peerDid = expected;
          json = JSON.parse(text);
        } else json = await res.json();
        const body = contact ? await verifiedDiscoveryPage(contact, url, json) : json;
        if (!Array.isArray(body?.data)) throw new Error('Invalid peer sync response');
        // Store reset detection: a new storeId (or a head behind our
        // cursor) means the peer's numbering restarted — re-pull from 0.
        if ((typeof body.storeId === 'string' && peerStoreId !== undefined &&
              body.storeId !== peerStoreId) ||
            (typeof body.headSeq === 'number' && body.headSeq < cursor)) {
          data.length = 0;
          cursor = 0;
          page = -1;
          storeReset = true;
          if (typeof body.storeId === 'string') peerStoreId = body.storeId;
          continue;
        }
        if (typeof body.storeId === 'string') peerStoreId = body.storeId;
        data.push(...body.data);
        if (typeof body.nextSeq === 'number') cursor = Math.max(cursor, body.nextSeq);
        if (typeof body.headSeq !== 'number' || cursor >= body.headSeq) break;
      }
      if (!peerDid) throw new Error('Peer did not prove its identity');
      if (contact && (!discoverySigner || netSigner()?.did !== discoverySigner || contact.expires <= Date.now())) {
        throw new Error('Discovery exchange is no longer current');
      }
      // M3c/D31: community-key records must land before envelopes whose
      // epoch they attest (envelope validation checks the held key head).
      // Fresh records go before ones already being retried: a pass spends
      // at most EXPENSIVE_CAP validations, and refused records re-run every
      // pass for up to PULL_RETRY_MAX passes — first in line, they starved
      // every valid record behind them (lab 5d13). Retries still hold the
      // cursor back, so nothing is skipped.
      const retrying = (o: any) => (pullRetry.has(o?.cid) ? 1 : 0);
      const ordered = [...data].sort((a: any, b: any) =>
        retrying(a) - retrying(b) ||
        ingestRank(a) - ingestRank(b) ||
        ((a?.data?.seq ?? 0) - (b?.data?.seq ?? 0)),
      );
      // ADR 085: the share index comes from the account-free network key.
      const shareNet = (await import('./network/network-key')).networkSigner().did;
      const shareSelf = (() => { const s = netSigner(); return s ? { did: s.did, accountId: s.accountId, shareDid: shareNet } : null; })();
      // Lowest receive seq among records that failed transiently this
      // round — the persisted cursor must not advance past it, or a
      // record that failed before its dependencies arrived is never
      // re-served (the serve filter is seq > cursor).
      let minRetrySeq = Infinity;
      // Running rewind floor for unlock/join resets (see resetPullState):
      // the lowest receive-seq of anything this peer served that we did
      // not store — retried or skipped. Persisted on the cursor entry.
      let minPendingSeq = GS.pullCursors[peer]?.pendingSeq ?? Infinity;
      let pendingSeqMissing = false;
      const notePending = (obj: SignedObject<unknown>): void => {
        const s = (obj as { recvSeq?: number }).recvSeq;
        if (Number.isFinite(s)) minPendingSeq = Math.min(minPendingSeq, (s as number) - 1);
        else pendingSeqMissing = true;
      };
      const retryOrDrop = (obj: SignedObject<unknown>): boolean => {
        notePending(obj);
        const n = (pullRetry.get(obj.cid) ?? 0) + 1;
        if (n > PULL_RETRY_MAX) {
          pullSeen.add(obj.cid);
          const id = (obj.data as { id?: unknown } | undefined)?.id;
          if (typeof id === 'string') pullSkippedIds.add(id);
          return true;
        }
        pullRetry.set(obj.cid, n);
        const s = (obj as { recvSeq?: number }).recvSeq;
        if (Number.isFinite(s)) minRetrySeq = Math.min(minRetrySeq, (s as number) - 1);
        return false;
      };
      let batchUsed = 0;
      // Cap EXPENSIVE records per pass, not just yield between them:
      // one verify+ingest can take seconds (overlay scans during
      // validation), so a full backlog pass is a minutes-long CPU storm
      // (the 5d lab's ~20min replay). Eight per pass keeps the storm
      // under ~10 s of work per tick and lets the backlog drain over
      // successive ticks while routes and timers stay responsive.
      let expensiveUsed = 0;
      const EXPENSIVE_CAP = 8;
      const passStart = Date.now();
      for (let at = 0; at < ordered.length; at++) {
        const obj = ordered[at];
        // Yield to the event loop in bounded slices — an unlock/join
        // replay can re-serve thousands of records; processing them in
        // one unbroken run stalls every route and timer for tens of
        // seconds (measured 22.9s on the unlock path pre-throttle).
        if (++batchUsed >= 24) { batchUsed = 0; await new Promise((r) => setImmediate(r)); }
        if (!obj?.cid || pullSeen.has(obj.cid)) continue;
        // Held fast-path: a re-served record we already store needs no
        // re-validation — mark it seen and move on. This is what bounds
        // the post-unlock replay to the records actually dropped.
        if (await storage.get(obj.cid).then(Boolean).catch(() => false)) {
          pullSeen.add(obj.cid);
          continue;
        }
        // Out of budget for this pass — count and wall-clock (a single
        // validation can take seconds, so even a small count saturates
        // the loop): floor the cursor here so the peer re-serves the
        // rest next tick, then stop.
        if (expensiveUsed >= EXPENSIVE_CAP || Date.now() - passStart > 1500) {
          // Floor below EVERY record left unprocessed: ingest order is by
          // dependency rank, so later entries can carry lower receive seqs.
          for (let rest = at; rest < ordered.length; rest++) {
            const r = ordered[rest];
            if (!r?.cid || pullSeen.has(r.cid)) continue;
            const s = (r as { recvSeq?: number }).recvSeq;
            if (Number.isFinite(s)) minRetrySeq = Math.min(minRetrySeq, (s as number) - 1);
          }
          break;
        }
        expensiveUsed++;
        // Same trust rule as POST ingest: only accept verifiable signatures.
        const valid = await storage.verifyData(obj).catch(() => false);
        if (!valid) {
          if (retryOrDrop(obj)) continue;
          console.warn(`[HybridStorage] Rejected unverifiable peer object ${obj.cid}`);
          continue;
        }
        // M3c minimal share (D31): keep own history, member communities
        // and the verification spine in full; foreign public records only
        // when our deterministic share index matches the cid. Serving is
        // unaffected — a peer can still fetch whatever we hold.
        if (shareSelf && (scopeParentSkipped(obj.data, pullSkippedIds) ||
            !(await shouldHold(obj as SignedObject<any>, serverView, shareSelf)))) {
          // A scope reference whose parent is not yet resolvable (envelope
          // still sealed — e.g. a community-key wrap served later than the
          // records it unlocks) is not a final verdict: retry rather than
          // permanently skip, or a late joiner strands its member records.
          if (await communityScopePending(serverView, obj.data, pullSkippedIds).catch(() => false)) {
            // While locked every member-community record lands here and
            // none can resolve until unlock — re-validating them each
            // pass keeps the node at full CPU indefinitely (unlock's
            // resetPullState re-serves the pending floor anyway). Park
            // instead: owed behind the cursor, no retry burn.
            if (!getUnlocked()) {
              notePending(obj);
              pullSeen.add(obj.cid);
              continue;
            }
            retryOrDrop(obj);
            continue;
          }
          notePending(obj);
          pullSeen.add(obj.cid);
          const id = (obj.data as { id?: unknown } | undefined)?.id;
          if (typeof id === 'string') pullSkippedIds.add(id);
          continue;
        }
        const result = await hybridStorage.ingest(obj, { source: peer });
        if (result === 'stored' && GS.entryOrigins?.includes(peer)) {
          (await import('./network/forward')).notePulledFrom(peer, obj.cid);
        }
        // Only remember outcomes that don't deserve a retry — an
        // 'unauthorized' may just be a sigchain that hasn't arrived yet.
        // 'purged' is terminal by definition: never retry, never hold.
        if (result === 'stored' || result === 'duplicate' || result === 'merged' ||
            result === 'stale' || result === 'purged' || result === 'superseded') {
          pullSeen.add(obj.cid);
          if (result === 'purged') {
            const id = (obj.data as { id?: unknown } | undefined)?.id;
            if (typeof id === 'string') pullSkippedIds.add(id);
          }
        }
        if (result === 'merged') {
          console.log(`[HybridStorage] Merged concurrent peer write for ${obj.cid}`);
        } else if (result === 'stale') {
          console.warn(`[HybridStorage] Rejected ${result} peer object ${obj.cid}`);
        } else if (result === 'unauthorized' || result === 'peer-budget') {
          // 'peer-budget' is transient: the source's verify-budget refusal
          // recovers inside the window — bounded retry like 'unauthorized'.
          // (All engine rejects come back 'unauthorized', so even a
          // terminal-seeming verdict retries — it may be an artifact of
          // an incomplete view mid-convergence.)
          if (retryOrDrop(obj)) continue;
          console.warn(`[HybridStorage] Rejected ${result} peer object ${obj.cid}`);
        }
      }
      if (minRetrySeq !== Infinity) cursor = Math.min(cursor, minRetrySeq);
      // A join reset during this pass wins: keep seq 0 so the next pull
      // re-serves the records this pass may have skipped pre-membership.
      GS.pullCursors![peer] = {
        storeId: peerStoreId ?? '',
        seq: pullResetGen !== resetAtStart ? 0 : cursor,
        // pendingSeq is a monotonic floor: a skipped record sits behind
        // the cursor and is never re-served, so later passes can't see
        // it — keep the earliest position this peer has ever owed us.
        // It clears once a pass that started at or below the floor (or a
        // store reset that re-served everything) saw nothing pending.
        pendingSeq: pendingSeqMissing ? 0 : (minPendingSeq !== Infinity
          ? minPendingSeq
          : storeReset || startSeq <= (GS.pullCursors![peer]?.pendingSeq ?? -1)
            ? undefined : GS.pullCursors![peer]?.pendingSeq),
      };
      persistPullCursors();
      if (!contact) {
        recordAttempt(peer, true);
        try {
          const exchange = await fetch(`${peer}/api/storage/peers`, {
            headers: { ...(await hybridStorage.peerAuthHeaders(`${peer}/api/storage/peers`)), 'x-demos-peer-contacts': '1' },
            signal: AbortSignal.timeout(10_000),
          });
          if (exchange.ok) {
            const candidates = await exchange.json();
            if (Array.isArray(candidates)) for (const p of candidates.slice(0, 256)) {
              if (typeof p?.origin === 'string' && typeof p?.did === 'string')
                addExchangedCandidate({ origin: p.origin, did: p.did,
                  lastSeen: typeof p.lastSeen === 'number' ? p.lastSeen : undefined,
                  relayOnly: p.relayOnly === true, contact: p.contact === true ? true : undefined });
            }
          }
        } catch { /* Exchange is optional for backwards-compatible peers. */ }
      }
      syncStatus.connectivity = 'connected';
      syncStatus.peerDid = peerDid;
      syncStatus.lastSync = new Date().toISOString();
      // ADR 046: a completed pull inside the unlock session gates
      // poll-key creation on non-genesis devices.
      GS.gpollPullCount = (GS.gpollPullCount ?? 0) + 1;
      syncStatus.error = null;
      return true;
    } catch (error) {
      if (!contact) recordAttempt(peer, false);
      syncStatus.connectivity = 'unreachable-or-rejected';
      syncStatus.peerDid = null;
      syncStatus.error = error instanceof Error ? error.message : String(error);
      return false;
    }
  };
let pulling = false;
let pullOffset = 0;

/** Test-only: the group-holder preference (JEST_WORKER_ID required). */
export function _groupHoldersForTests<T extends { did: string }>(candidates: T[]): Promise<T[]> {
  return process.env.JEST_WORKER_ID ? groupHolders(candidates) : Promise.resolve([]);
}

/** ADR 085: candidates whose share holds one of this account's groups. */
async function groupHolders<T extends { did: string }>(candidates: T[]): Promise<T[]> {
  const accountId = netSigner()?.accountId;
  if (!accountId || !candidates.length) return [];
  const { groupShare, shareIndex } = await import('../../lib/core/records/sealed');
  const { serverView } = await import('./records/server-view');
  const mine = await serverView.heads('membership',
    (d: any) => d.accountId === accountId && d.status === 'joined' && typeof d.communityId === 'string' && d.communityId !== 'global')
    .catch(() => []);
  const shares = new Set(mine.map((m: any) => groupShare(m.data.communityId)));
  if (!shares.size) return [];
  return candidates.filter(p => p.did && shares.has(shareIndex(p.did)));
}
let lastRendezvousLookup = 0;
const pull = async () => {
  if (pulling) return;
  pulling = true;
  try {
    GS.pullCursors ??= {};
    loadPullCursors();
    const configured = process.env.DEMOS_PEER_URL?.replace(/\/+$/, '');
    // Entry nodes (the build's starters) are pulled every pass and receive
    // this node's new records (network/forward.ts): devices behind a home
    // router are reachable to nobody outside, so they hand records over.
    const entries = isServer && !configured ? entryNodeOrigins() : [];
    GS.entryOrigins = entries;
    // ADR 035: under open sync, discovered candidates don't need to be
    // allowlisted to be tried — the far end decides what to serve.
    const open = openPeerSync();
    const allow = peerAllowlist();
    // relayOnly candidates (relay-capable phones, ADR 039) carry no sync
    // surface — never pull them even when allowlisted.
    const candidates = listSyncCandidates().filter(p => !p.relayOnly && p.origin !== configured && !entries.includes(p.origin) &&
      p.did !== netSigner()?.did && attemptDue(p) &&
      (open || allow.includes(p.did.toLowerCase())));
    // ADR 085: one of the three is a device whose share holds one of this
    // account's groups (its network DID says which), when one is known;
    // the rest rotate through everyone as before.
    const holders = await groupHolders(candidates);
    const holder = holders.length ? holders[pullOffset % holders.length] : null;
    const rotated = candidates.filter(p => p !== holder);
    const picked = [
      ...(holder ? [holder] : []),
      ...(rotated.length ? Array.from({ length: Math.min(holder ? 2 : 3, rotated.length) }, (_, i) =>
        rotated[(pullOffset + i) % rotated.length]) : []),
    ];
    const selected = picked.map(p => p.origin);
    pullOffset += selected.length;
    // Authenticated discovery supplies an expected DID; an address alone does not.
    const expect = new Map(picked.filter(p => p.did && (p.source === 'dht' || p.source === 'lan'))
      .map(p => [p.origin, p.did]));
    // A later failed or successful pull overwrites syncStatus.peerDid, so
    // keep the DID proven by the peer that is reported as connected.
    let connectedPeer: string | null = null;
    let connectedDid: string | null = null;
    for (const peer of new Set([...(configured ? [configured] : []), ...entries, ...selected])) {
      const ok = await pullPeer(peer, undefined, expect.get(peer));
      if (ok && !connectedPeer) {
        connectedPeer = peer;
        connectedDid = syncStatus.peerDid ?? null;
      }
      // Forward only to an entry node that just answered a signed pull.
      if (ok && entries.includes(peer) && hasSigner()) {
        await (await import('./network/forward')).forwardTo(peer).catch(() => 0);
      }
    }
    // Starter-free discovery: when no known peer answered (every starter
    // offline, say), walk the DHT from every hint held — routing table,
    // LAN neighbours, exchanged peers — and pull only from nodes that
    // answered with a valid identity proof. Re-walk every minute anyway
    // so the routing table stays fresh, and at once when a new hint (a LAN
    // neighbour, say) appears — Kademlia's bootstrap-on-first-contact.
    let walked = false;
    const signer = netSigner();
    const seeds = signer ? listSyncCandidates().filter(p => !p.relayOnly && p.did !== signer.did)
      .map(p => ({ origin: p.origin, ...(p.did ? { did: p.did } : {}) })) : [];
    const seedKey = seeds.map(p => p.origin).sort().join(',');
    if (!configured && isServer && signer && (open || allow.length) &&
        (!connectedPeer || seedKey !== GS.dhtSeedKey || Date.now() - (GS.dhtLookupAt ?? 0) > 60_000)) {
      walked = true;
      GS.dhtLookupAt = Date.now();
      GS.dhtSeedKey = seedKey;
      try {
        const { runDhtLookup } = await import('./network/dht');
        const outcome = await runDhtLookup({
          signer: { privateKey: signer.privateKey, did: signer.did },
          authHeaders: url => hybridStorage.peerAuthHeaders(url),
          seeds,
        });
        syncStatus.dht = { lastLookup: new Date().toISOString(), queried: outcome.queried,
          authenticated: outcome.found.length };
        for (const node of outcome.found) {
          if (connectedPeer) break;
          if (node.origin === configured || selected.includes(node.origin) ||
              !(open || allow.includes(node.did))) continue;
          if (await pullPeer(node.origin, undefined, node.did)) {
            connectedPeer = node.origin;
            connectedDid = syncStatus.peerDid ?? null;
          }
        }
      } catch (error) {
        console.warn('[HybridStorage] DHT lookup failed:', error instanceof Error ? error.message : error);
      }
    }
    let rendezvousTried = false;
    if (isServer && signer && (process.env.NEXT_PUBLIC_DEMOS_RENDEZVOUS_NODES ||
        process.env.DEMOS_LAB_RENDEZVOUS_NODES || DEFAULT_RENDEZVOUS_NODES)) {
      const { desktopRendezvousConfig, getRendezvousEnabled, offerRendezvousContact, rendezvousFetch } =
        await import('./network/rendezvous');
      const config = desktopRendezvousConfig();
      if (config.services.length) {
        const active = async () => netSigner()?.did === signer.did && getRendezvousEnabled().catch(() => false);
        if (await active()) {
          await offerRendezvousContact(config, netSigner);
          if (!configured && !connectedPeer && (open || allow.length) && Date.now() - lastRendezvousLookup >= 10_000 && await active()) {
            lastRendezvousLookup = Date.now();
            rendezvousTried = true;
            const seeds = (await lookupRendezvous(config, active, rendezvousFetch))
              .filter(contact => contact.did !== signer.did && (open || allow.includes(contact.did)));
            if (seeds.length && await active()) {
              const { runDhtLookup } = await import('./network/dht');
              const outcome = await runDhtLookup({
                signer, seeds, authHeaders: url => hybridStorage.peerAuthHeaders(url),
                scope: { active, accept: origin => config.acceptsPeer(origin) && !config.services.includes(origin) },
              });
              syncStatus.dht = { lastLookup: new Date().toISOString(), queried: outcome.queried, authenticated: outcome.found.length };
              for (const contact of outcome.found) {
                if (!(await active())) break;
                if ((open || allow.includes(contact.did)) && await pullPeer(contact.origin, undefined, contact.did)) {
                  connectedPeer = contact.origin;
                  connectedDid = syncStatus.peerDid ?? null;
                  break;
                }
              }
            }
          }
        }
      }
    }
    const services = !configured && isServer &&
      discoveryServices(process.env.DEMOS_LAB_DISCOVERY_SERVICES);
    if (!connectedPeer && services && services.length) {
      if (!hasSigner()) {
        syncStatus.connectivity = 'locked';
      } else if (open || allow.length) {
        syncStatus.lastAttempt = new Date().toISOString();
        const contacts = await lookupDiscoveryContacts(services, url => fetch(url, {
          redirect: 'error', signal: AbortSignal.timeout(2_000),
        }));
        for (const contact of contacts) {
          if ((open || allow.includes(contact.did)) && contact.did !== netSigner()?.did &&
              await pullPeer(contact.origin, contact)) {
            connectedPeer = contact.origin;
            connectedDid = syncStatus.peerDid ?? null;
            break;
          }
        }
        if (!connectedPeer) {
          syncStatus.connectivity = 'unreachable-or-rejected';
          syncStatus.error = 'No authenticated discovery route';
        }
      }
    }
    if (configured || selected.length || walked || rendezvousTried || (services && services.length)) {
      syncStatus.peer = connectedPeer ?? configured ?? null;
      if (connectedPeer) {
        syncStatus.connectivity = 'connected';
        syncStatus.peerDid = connectedDid;
        syncStatus.error = null;
      } else if (syncStatus.connectivity === 'connected') {
        syncStatus.connectivity = 'unreachable-or-rejected';
        syncStatus.peerDid = null;
      }
    }
    // Parked retry-verdict records also deserve a periodic retry — the
    // queue otherwise only drains when a new local write or ingest lands,
    // which can stall convergence for minutes on a quiet node.
    schedulePendingDrain();
    // M4b-4: due relay-pool items forward/deliver on the same cadence.
    void import('./relay/pool').then(({ flushRelayPool }) =>
      flushRelayPool(
        (targetUrl) => hybridStorage.peerAuthHeaders(targetUrl),
        (o, from) => hybridStorage.ingest(o, { source: from, inbound: true }),
      )).catch(() => {});
  } finally { pulling = false; }
};
if (isServer && !GS.pullStarted) {
  GS.pullStarted = true;
  GS.pullCursors ??= {};
  loadPullCursors();
  void runRemovalPurge().catch((e) => console.warn('[HybridStorage] removal purge failed:', e));
  // The desktop announces its LAN proxy port — peers can't reach the
  // loopback Next port from the network.
  const announcePort = (process.env.DEMOS_DESKTOP === '1' || process.env.DEMOS_LAN_PROXY === '1')
    ? Number(process.env.DEMOS_LAN_PORT || 43180)
    : Number(process.env.PORT || 3000);
  startLanDiscovery(netSigner, announcePort);
  const PUSH_INTERVAL = 5000;
  const pullTimer: ReturnType<typeof setInterval> = setInterval(pull, PUSH_INTERVAL);
  (pullTimer as { unref?: () => void }).unref?.();
  // M4b: anonymous-voting duty runs on its own interval — it is a no-op
  // while no device is unlocked, so it is safe to arm here.
  import('./voting/duty').then(({ startVotingDuty }) => startVotingDuty())
    .catch((e) => console.warn('[HybridStorage] voting duty failed to start:', e));
  console.log(`[HybridStorage] Peer discovery enabled; pull interval ${PUSH_INTERVAL / 1000}s`);
}
console.log(
  `[HybridStorage] Real implementation, ${isServer ? 'FileAdapter (durable, .data/hybrid-storage.jsonl)' : 'InMemoryAdapter (session-only)'}`
);

// Facade matching the API existing callers use.
const hybridStorage = {
  /** The engine's reason for the last final (non-retryable) refusal of a
   *  record, for push responses; undefined when none is known. */
  engineRejectReason(cid: string): string | undefined {
    return finalRejects.get(cid);
  },

  /** Test/override hook: set a signing identity directly. Production
   * signing always prefers the unlocked device key. */
  async setNodeIdentity(identity: Identity) {
    GS.nodeIdentity = identity;
    await storage.setIdentity(identity);
  },

  /** M4b-4: the node's relay hop key — the active did:ethr signer
   *  (unlocked device, or the durable node identity when locked). */
  nodeRelayIdentity(): { privateKey: string; did: string } | null {
    const s = netSigner();
    return s ? { privateKey: s.privateKey, did: s.did } : null;
  },

  /**
   * Store data, wrapped in a SignedObject envelope signed by the unlocked
   * device key (or the test override). When `data.authorId` equals the
   * unlocked account's DID, `data.chainSeq` is stamped with the sigchain
   * head before signing. Throws DeviceLockedError when nobody can sign.
   */
  async store<T extends Record<string, unknown>>(
    data: T,
    _privateKey?: string,
    publicKey?: string,
    vectorClock?: Record<string, number>,
    previousCid?: string,
    signerOverride?: { privateKey: string; publicKey: string; did: string; accountId?: string },
  ): Promise<SignedObject<T>> {
    await deviceBoot();
    // Warm the duty-key cache so a locked session signs/derives it.
    await loadDutyKey().catch(() => null);
    let signer = signerOverride ?? activeSigner();
    if (!signer) throw new DeviceLockedError();
    // Test env: enforced writes need a did:demos account — provision lazily.
    if (!signer.accountId && ENGINE_ENFORCED_TYPES.has((data as any).type)) {
      if (await ensureTestAccount()) signer = activeSigner() ?? signer;
    }
    const payload = { ...data } as T & { type: string; authorId: string; chainSeq?: number };
    // M2: for engine-enforced types the signer IS the author — a route
    // claiming a different authorId is a bug; bind it rather than let
    // the engine reject it.
    if (signer.accountId && !engineOptedOut() && ENGINE_ENFORCED_TYPES.has((payload as any).type)) {
      payload.authorId = signer.accountId;
      // Creation owner is definitionally the signer (ADR 033); update
      // versions keep the stored ownerId.
      if (!previousCid && OWNED_DOCS.has((payload as any).type)) {
        (payload as any).ownerId = signer.accountId;
      }
    }
    // The legacy handoff collections still use peer authorship checks.
    if (payload.type === 'community-institution' || payload.type === 'community-submission') {
      payload.authorId = signer.accountId ?? signer.did;
    }
    if (signer.accountId && payload.authorId === signer.accountId) {
      payload.chainSeq = (await loadSigchain(signer.accountId)).headSeq;
    }
    const signed = await CryptoUtilsViem.createSignedObject(
      payload,
      signer.privateKey,
      signer.publicKey,
      vectorClock ?? {},
      previousCid
    );
    // M2: the shared engine gates local writes for enforced types BEFORE
    // anything is persisted.
    if (ENGINE_ENFORCED_TYPES.has(payload.type) && !engineOptedOut()) {
      const { withLocalWriteProjection } = await import('./records/envelopes');
      const verdict = await withLocalWriteProjection(() =>
        validateRecord(signed as SignedObject<any>, serverView, { local: true }));
      if (!verdict.ok) throw new RecordRejected(verdict.reason ?? "rejected");
    }

    // M3c (D39): a record scoped to a private community is sealed into a
    // private-envelope — the inner signed object travels inside the
    // ciphertext and the envelope is what hits the durable store. The
    // envelope goes through store() itself (stamping, validation, push);
    // it's in PLAINTEXT_INFRA so this never recurses.
    if (signer.accountId && !engineOptedOut()) {
      const { sealCommunityOf, sealSigned } = await import('./records/envelopes');
      if (await sealCommunityOf(signed.data)) {
        const envData = await sealSigned(
          signed as SignedObject<any>,
          { accountId: signer.accountId, privateKey: signer.privateKey, did: signer.did },
          (d) => hybridStorage.store(d),
        );
        const envSigned = await hybridStorage.store(envData);
        // Canonically won a raced same-id genesis — the losers' cids are
        // their envelopes' cids (projections carry the envelope cid).
        for (const cid of genesisReplacements.get(signed as SignedObject<any>) ?? []) {
          await storage.delete(cid).catch(() => false);
          invalidateServerView();
        }
        // Caller-facing shape keeps the inner data.id — the stored
        // object (cid, signature, receipt identity) is the envelope.
        return { ...envSigned, data: signed.data } as SignedObject<T>;
      }
    }

    await storage.put(signed);
    // Canonically won a raced same-id genesis — evict the losers (for
    // sealed communities the loser cid IS its envelope's cid).
    for (const cid of genesisReplacements.get(signed as SignedObject<any>) ?? []) {
      await storage.delete(cid).catch(() => false);
    }
    invalidateServerView();
    schedulePendingDrain();

    // Push-on-write: replicate to the configured peer immediately (the pull
    // loop covers gaps and other peers). Fire-and-forget — a dead peer must
    // never block or fail a local write.
    if (isServer && process.env.DEMOS_PEER_URL) {
      const peer = process.env.DEMOS_PEER_URL.replace(/\/+$/, '');
      void (async () => {
        try {
          await fetch(`${peer}/api/storage/sync`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(await hybridStorage.peerAuthHeaders(`${peer}/api/storage/sync`)),
            },
            body: JSON.stringify({ objects: [signed] }),
          });
        } catch {
          // Peer unreachable — queue for retry on the next pull tick.
          pendingPush.push(signed);
        }
      })();
    }
    return signed;
  },

  /**
   * M4b (ADR 037): store a record signed by a one-time BALLOT KEY —
   * anon-ballot / anon-reveal. No account stamping (authorId/chainSeq
   * stay absent), empty vectorClock, timestamp coarsened into the vote
   * window (reveals: coarsened past close, refused before end).
   * Engine-validated, never sealed, never auto-logged.
   */
  /**
   * M4b-4: sign + engine-validate an anon record WITHOUT storing it —
   * the voter's node relays the signed record through 2 hops and only
   * holds it once it comes back through normal sync.
   */
  async signAnon<T extends Record<string, unknown>>(
    data: T, ballotPrivateKey: string, previousCid?: string,
    timestampOverride?: number,
    extraObjects?: SignedObject<any>[],
  ): Promise<SignedObject<T>> {
    await deviceBoot();
    const d = data as { voteKind?: 'poll' | 'election'; voteId?: string };
    // ADR 046: gpoll-answer callers pass a coarse (10-min bucket) ts.
    let timestamp = timestampOverride ?? Date.now();
    if (d.voteKind && d.voteId) {
      const parent = await serverView.head(d.voteKind, d.voteId).catch(() => undefined);
      const pd = parent?.data;
      if (pd?.startDate && pd?.endDate && parent) {
        const { coarseTimestamp, revealTimestamp } = await import('../../lib/core/voting/anon');
        // Effective end includes a valid decision-close (5b/D).
        const { effectiveEnd } = await import('../../lib/core/governance/flow');
        const end = await effectiveEnd(serverView, parent);
        if ((data as { type?: string }).type === 'anon-reveal') {
          // A reveal clamps past close, never into the window — refuse to
          // publish one before end instead of letting it go out invalid.
          if (timestamp <= end) throw new RecordRejected('vote-open');
          timestamp = revealTimestamp(timestamp, end);
        } else if (pd.finality === 'sealed') {
          // 5b/E: sealed finality never clamps a late ballot into the
          // window — coarsen only, so inWindow refuses it honestly.
          // The floor can drop below startDate inside the first hour;
          // bound it at the open or the ballot is born invalid.
          timestamp = Math.max(
            Date.parse(pd.startDate),
            Math.floor(timestamp / 3600000) * 3600000);
        } else {
          timestamp = coarseTimestamp(timestamp, Date.parse(pd.startDate), end);
        }
      }
    }
    const account = privateKeyToAccount(ballotPrivateKey as `0x${string}`);
    const publicKey = account.address.toLowerCase();
    const objectToSign = { data, publicKey, timestamp, vectorClock: {}, previousCid };
    const cid = await CryptoUtilsViem.generateCID(objectToSign);
    const signature = await CryptoUtilsViem.signData(
      { ...objectToSign, cid } as never, ballotPrivateKey);
    const signed = { ...objectToSign, cid, signature } as SignedObject<T>;
    if (ENGINE_ENFORCED_TYPES.has((data as { type?: string }).type ?? '') && !engineOptedOut()) {
      // Records still travelling the relay outbox are never in the
      // store; a chained version still validates against its parent's
      // outbox copy when one is passed in.
      const validationView: typeof serverView = extraObjects?.length ? {
        ...serverView,
        getByCid: async (cid: string) =>
          extraObjects.find((o) => o.cid === cid) ?? serverView.getByCid(cid),
        versions: async (t: string, id: string) => [
          ...(await serverView.versions(t, id)),
          ...extraObjects.filter((o) => o.data?.type === t && o.data?.id === id),
        ],
      } : serverView;
      const verdict = await validateRecord(signed as SignedObject<any>, validationView, { local: true });
      if (!verdict.ok) throw new RecordRejected(verdict.reason ?? "rejected");
    }
    return signed;
  },

  async storeAnon<T extends Record<string, unknown>>(
    data: T, ballotPrivateKey: string, previousCid?: string
  ): Promise<SignedObject<T>> {
    const signed = await hybridStorage.signAnon(data, ballotPrivateKey, previousCid);
    await storage.put(signed);
    invalidateServerView();
    schedulePendingDrain();
    return signed;
  },

  /** Store an already-signed object verbatim. */
  async put<T>(signedObject: SignedObject<T>): Promise<string> {
    const cid = await storage.put(signedObject);
    invalidateServerView();
    return cid;
  },

  /** Store with automatic signing (requires an identity to be set). */
  async storeData<T extends { type: string; authorId: string }>(
    data: T,
    options: { sign?: boolean; vectorClock?: Record<string, number>; previousCid?: string } = { sign: true }
  ) {
    return storage.storeData(data, options);
  },

  async get<T>(cid: string): Promise<SignedObject<T> | undefined> {
    return storage.get<T>(cid);
  },

  /**
   * Query by type with optional field filters applied to the object data.
   * Signature kept compatible with existing callers: query(type, filters).
   */
  /** Raw durable query — no decrypt overlay. The engine's view (serverView)
   *  caches at this level; projections are signer-specific and must never
   *  be cached. */
  async queryRaw<T = unknown>(options: QueryOptions): Promise<SignedObject<T>[]> {
    return storage.query<T>(options) as Promise<SignedObject<T>[]>;
  },

  async query<T = unknown>(typeOrOptions: string | QueryOptions, filters: Record<string, unknown> = {}): Promise<SignedObject<T>[]> {
    const options: QueryOptions =
      typeof typeOrOptions === 'string' ? { type: typeOrOptions } : typeOrOptions;
    const extra = typeof typeOrOptions === 'string'
      ? filters
      : ((options as QueryOptions & { filters?: Record<string, unknown> }).filters ?? {});
    const results = await storage.query<T>(options);
    // M3c decrypt-on-read overlay (D39): when the unlocked account holds
    // a community-key wrap, held private-envelopes are projected as
    // plaintext versions of their inner records. No wrap → ciphertext
    // only. Lazy import breaks the serverView→facade module cycle.
    let merged = results as SignedObject<any>[];
    try {
      const { decryptOverlay } = await import('./records/envelopes');
      merged = await decryptOverlay((options as QueryOptions).type, [...merged]);
    } catch { /* overlay is best-effort; raw results still apply */ }
    const keys = Object.keys(extra);
    if (keys.length === 0) return merged as SignedObject<T>[];
    return (merged as SignedObject<T>[]).filter(r => {
      const data = (r.data ?? {}) as Record<string, unknown>;
      return keys.every(k => data[k] === extra[k]);
    });
  },

  async delete(cid: string): Promise<boolean> {
    return storage.delete(cid);
  },

  async clear() {
    return storage.clear();
  },

  async getStatus() {
    await deviceBoot();
    // Exercise the adapter rather than reporting a configured adapter as healthy.
    if (durableAdapter) await durableAdapter.query({ limit: 1 });
    const signer = netSigner();
    const { relayCounters } = await import('./relay/pool');
    return {
      adapters: isServer && !isTest ? ['FileAdapter', 'InMemoryAdapter'] : ['InMemoryAdapter'],
      persistent: isServer && !isTest,
      identity: signer?.did ?? null,
      sync: { ...syncStatus },
      relay: relayCounters(),
    };
  },

  /**
   * Staleness check: true if we already hold a newer-or-equal version of
   * the same logical object (same type + data.id), by vectorClock domination
   * when present, else timestamp. Prevents replay of old versions.
   */
  async isStaleObject(obj: SignedObject<unknown>): Promise<boolean> {
    return (await hybridStorage._classify(obj)) === 'stale';
  },

  /**
   * Sign the peer handshake challenge and return the auth headers a node
   * presents when pulling/pushing sync data. Empty object when no key is
   * unlocked.
   */
  async peerAuthHeaders(targetUrl: string): Promise<Record<string, string>> {
    await deviceBoot();
    // Warm the duty-key cache so a locked session signs peer auth with it.
    await loadDutyKey().catch(() => null);
    // ADR 085: requests to onion addresses carry the account-free network key.
    const { isOnionUrl, networkSigner } = await import('./network/network-key');
    const signer = isOnionUrl(targetUrl) ? networkSigner() : netSigner();
    if (!signer?.privateKey) return {};
    const ts = Date.now();
    const did = signer.did;
    const account = privateKeyToAccount(signer.privateKey as `0x${string}`);
    const signature = await account.signMessage({ message: PEER_AUTH_MESSAGE(did, ts, targetUrl) });
    return {
      'x-demos-node-did': did,
      'x-demos-node-timestamp': String(ts),
      'x-demos-node-signature': signature,
    };
  },

  async ingest(
    obj: SignedObject<unknown>,
    opts?: { source?: string; inbound?: boolean },
  ): Promise<'stored' | 'duplicate' | 'stale' | 'merged' | 'unauthorized' | 'pending' | 'purged' | 'peer-budget' | 'superseded'> {
    const data = obj.data as { type?: string; id?: string; authorId?: string; chainSeq?: number; accountId?: string } | undefined;

    // ADR 077 / 080: the published removal list and the global poll
    // restart. Terminal, like a purge: never stored, never retried.
    if (removedReason(obj as SignedObject<any>) || isPreResetAnswer(obj)) return 'purged';

    // M6d (ADR 024/043): refuse on ingest — this node never holds a
    // record whose fingerprint its own account has purged. Terminal
    // and non-retriable: 'purged' never parks in the pending queue.
    // Other accounts' purges do not compel this node (sovereignty).
    if (obj.cid) {
      const nodeAccount = hybridStorage.nodeAccountId();
      if (nodeAccount &&
          (await purgedCids(serverView, nodeAccount)).has(obj.cid)) {
        return 'purged';
      }
    }

    // Sigchain links are accepted on signature alone — their ordering and
    // authorization are decided by resolveSigchain, and they refresh the
    // cached chain so later records validate against the newest state.
    if (data?.type === 'sigchain-link') {
      const valid = await CryptoUtilsViem.verifySignedObject(
        obj as SignedObject<SigchainLinkData> as never
      ).catch(() => false);
      if (!valid) return 'unauthorized';
      const existing = await storage.get(obj.cid).catch(() => undefined);
      if (existing) return 'duplicate';
      await storage.put(obj);
      invalidateSigchainCache(data?.accountId as string | undefined);
      return 'stored';
    }

    // M2: enforced types are fully validated by the shared engine.
    const enforced = !engineOptedOut() && !!data?.type && ENGINE_ENFORCED_TYPES.has(data.type);
    if (enforced) {
      const existingEarly = await storage.get(obj.cid).catch(() => undefined);
      if (existingEarly) return 'duplicate';
      // ADR 046: a gpoll-answer costs a full ring verify and carries no
      // account to rate-limit — per-source failure budget instead. The
      // refusal is transient (never stored, never parked).
      if (data.type === 'gpoll-answer' && opts?.source &&
          !gpollVerifyBudget().allowed(opts.source)) {
        return 'peer-budget';
      }
      if (data.type === 'gpoll-answer' && opts?.inbound &&
          !gpollInboundBudget().allowed('inbound:*')) {
        return 'peer-budget';
      }
      // ADR 046: check-then-store must be atomic per (pollId, tag) — a
      // burst of concurrent valid answers for one seat otherwise costs N
      // ring verifies and stores N records. The key comes from unverified
      // data: forged tags just get their own lock and fail downstream.
      if (data.type === 'gpoll-answer' &&
          typeof (data as { pollId?: unknown }).pollId === 'string' &&
          typeof (data as { tag?: unknown }).tag === 'string') {
        const key = `${(data as { pollId: string }).pollId}|${(data as { tag: string }).tag}`;
        return gpollAnswerLock().run(key, () => ingestGpollAnswer(obj, opts));
      }
      const verdict = await validateRecord(obj as SignedObject<any>, serverView);
      if (data.type === 'gpoll-answer' && !verdict.ok && verdict.reason === 'bad-ring-sig') {
        if (opts?.source) gpollVerifyBudget().noteFailure(opts.source);
        if (opts?.inbound) gpollInboundBudget().noteFailure('inbound:*');
      }
      if (!verdict.ok) {
        // ADR 046: 'superseded' is terminal and cheap — never parked,
        // never budgeted, never retried; peers hear the reason back.
        if (verdict.reason === 'superseded') return 'superseded';
        if (verdict.retry) {
          pendingAdd(obj as SignedObject<any>);
          return 'pending';
        }
        // A final refusal is remembered (so a pusher can be told why and
        // stop re-sending) and logged once per record, not on every
        // re-delivery (owner's PC, 2026-12-19: one losing log-checkpoint
        // re-pushed and logged 634 times).
        if (!finalRejects.has(obj.cid)) {
          console.warn('[HybridStorage] Engine rejected object:', verdict.reason, (obj.data as { type?: string } | undefined)?.type, obj.cid);
        }
        noteFinalReject(obj.cid, verdict.reason);
        return 'unauthorized';
      }
      // Canonically won a raced same-id genesis: evict the losers and
      // store — skip the legacy vector-clock merge below (a merge record
      // would reintroduce a second head the canonical rule just removed).
      const replaced = genesisReplacements.get(obj as SignedObject<any>);
      if (replaced?.length) {
        await storage.put(obj);
        for (const cid of replaced) await storage.delete(cid).catch(() => false);
        invalidateServerView();
        schedulePendingDrain();
        return 'stored';
      }
    }

    // Author binding (legacy types only — the engine covers enforced ones).
    const authorId = data?.authorId;
    if (!enforced && authorId && authorId.startsWith('did:demos:')) {
      // Account-bound records: the signer must be a device authorized by
      // that account's sigchain at the record's chainSeq.
      try {
        const state = await loadSigchain(authorId);
        const auth = validateAuthorship(
          obj as SignedObject<{ authorId?: string; chainSeq?: number }>,
          state,
        );
        if (!auth.ok) return 'unauthorized';
      } catch {
        return 'unauthorized';
      }
    } else if (!enforced && authorId && (authorId.startsWith('did:') || /^0x[0-9a-fA-F]{40}$/.test(authorId))) {
      const pk = (obj.publicKey ?? '').toLowerCase();
      const ok = authorId.toLowerCase() === pk || authorId.toLowerCase() === `did:ethr:${pk}`;
      if (!ok) return 'unauthorized';
    } else if (!enforced) {
      // Legacy authorIds (UUIDs, 'system', missing): only our own node's
      // signed objects are trustworthy — anything else is unverifiable.
      const signer = activeSigner();
      const own = signer && obj.publicKey?.toLowerCase() === signer.publicKey.toLowerCase();
      if (!own) {
        console.warn('[HybridStorage] Rejected object with unverifiable legacy authorId', authorId);
        return 'unauthorized';
      }
    }

    const existing = await storage.get(obj.cid).catch(() => undefined);
    if (existing) return 'duplicate';

    if (!data?.type || !data?.id) {
      await storage.put(obj);
      return 'stored';
    }

    const versions = (await storage.query({ type: data.type }))
      .filter(e => (e.data as { id?: string } | undefined)?.id === data.id);

    let concurrent: SignedObject<unknown> | undefined;
    for (const e of versions) {
      const rel = compareClocks(obj.vectorClock, e.vectorClock);
      const resolved = rel === 'equal'
        ? ((obj.timestamp ?? 0) >= (e.timestamp ?? 0) ? 'dominates' : 'dominated')
        : rel;
      if (resolved === 'dominated') return 'stale';
      if (resolved === 'concurrent' && !concurrent) concurrent = e;
    }

    // Keep every version for audit; the merge record supersedes them for reads.
    await storage.put(obj);
    invalidateServerView();
    schedulePendingDrain();
    if (data.type === 'community-log-entry') await witnessLogHead(obj);
    void maybeRekeyAfterIngest(obj);
    if (!concurrent) return 'stored';
    // M4b: ballot-key records never merge — every version is a fresh
    // signed statement and a merge would carry account authorship.
    if (ANON_TYPES.has(data.type)) return 'stored';

    const mergedData = mergeData(concurrent, obj) as { type: string; authorId: string; mergeOf?: string[] };
    // The merge is authored by this node — bind authorId to the node DID
    // so peers' author-binding check accepts it. When both parents belong
    // to the unlocked account, keep that account as the author instead —
    // store() stamps a fresh chainSeq. (Third-party merge authorship is
    // redesigned in M3.)
    const signer = activeSigner();
    const a1 = (concurrent.data as { authorId?: string } | undefined)?.authorId;
    const a2 = (obj.data as { authorId?: string } | undefined)?.authorId;
    if (signer?.accountId && a1 === signer.accountId && a2 === signer.accountId) {
      mergedData.authorId = signer.accountId;
    } else if (signer) {
      mergedData.authorId = signer.did;
    }
    const mergedClock = mergeClocks(concurrent.vectorClock, obj.vectorClock);
    mergedData.mergeOf = [concurrent.cid, obj.cid];
    try {
      await hybridStorage.store(mergedData, undefined, undefined, mergedClock, concurrent.cid);
    } catch (e) {
      if (e instanceof RecordRejected) return 'stored'; // merge not permitted — keep the version
      throw e;
    }
    return 'merged';
  },

  /**
   * Classify an incoming object against held versions of the same logical
   * id without storing anything.
   */
  async _classify(
    obj: SignedObject<unknown>
  ): Promise<'new' | 'stale' | 'supersedes' | 'concurrent'> {
    const data = obj.data as { type?: string; id?: string } | undefined;
    if (!data?.type || !data?.id) return 'new';
    const versions = (await storage.query({ type: data.type }))
      .filter(e => (e.data as { id?: string } | undefined)?.id === data.id && e.cid !== obj.cid);
    let sawConcurrent = false;
    for (const e of versions) {
      const rel = compareClocks(obj.vectorClock, e.vectorClock);
      const resolved = rel === 'equal'
        ? ((obj.timestamp ?? 0) >= (e.timestamp ?? 0) ? 'dominates' : 'dominated')
        : rel;
      if (resolved === 'dominated') return 'stale';
      if (resolved === 'concurrent') sawConcurrent = true;
    }
    if (sawConcurrent) return 'concurrent';
    return versions.length > 0 ? 'supersedes' : 'new';
  },

  /** Cryptographically verify a SignedObject's signature + content CID. */
  async verifyData<T>(obj: SignedObject<T>): Promise<boolean> {
    return storage.verifyData(obj);
  },

  /** Whether a signing identity is available (for seeding gates). */
  hasSigner,

  /** M6d: the account operating this node — the sovereignty key for
   *  content-purge honoring. undefined while no did:demos account is
   *  unlocked (a locked node honors no purges). Under Jest the explicit
   *  test signer wins, matching who actually signs writes (ensureSigner). */
  nodeAccountId(): string | undefined {
    const ts = (GS.testSigner as { accountId?: string } | null);
    if (process.env.JEST_WORKER_ID && ts?.accountId) return ts.accountId;
    return netSigner()?.accountId;
  },

  /** Test hooks for the pull loop (mocked-fetch suites). */
  _pullTick: pull,
  _pullPeer: pullPeer,
  _loadPullCursors: loadPullCursors,
  _persistPullCursors: persistPullCursors,
  _runRemovalPurge: runRemovalPurge,

  async _waitForPendingDrainsForTests(): Promise<void> {
    while (pendingDrainsForTests.size > 0) {
      await Promise.all(pendingDrainsForTests);
    }
  },

  /** Underlying real instance for advanced use (identity, adapters, verify). */
  _impl: storage,
};

let pendingDrainRunning = false;
let pendingDrainAgain = false;

function schedulePendingDrain(): void {
  // Coalesce: every store() during a replay used to spawn a full
  // re-validation of the parked queue — hundreds of concurrent drains
  // wedged the event loop. One drain at a time; a call that lands
  // mid-drain just arms one re-run.
  if (pendingDrainRunning) { pendingDrainAgain = true; return; }
  pendingDrainRunning = true;
  const drain = (async () => {
    try {
      do {
        pendingDrainAgain = false;
        await drainPending();
      } while (pendingDrainAgain);
    } finally {
      pendingDrainRunning = false;
    }
  })();
  if (!isTest) return;

  // Let Jest wait for background validation before tearing down its modules.
  const tracked = drain.finally(() => { pendingDrainsForTests.delete(tracked); });
  pendingDrainsForTests.add(tracked);
}

/** Re-validate parked records and store the ones that now pass. Each
 *  accepted record is put INSIDE the drain loop (and the view cache
 *  invalidated) so the next parked record's validation sees it —
 *  batching the puts used to let two raced same-id roots both drain in
 *  one pass and coexist, splitting every derivation on top. */
async function drainPending() {
  // ADR 046: parked gpoll-answers drain per (pollId, tag) seat under the
  // keyed lock, best-first — pendingDrain never validates them, so a
  // parked same-seat set costs one ring verify, not one per record.
  const seats = pendingGpollSeats();
  // M6d: a parked record that became acceptable can still be purged —
  // the drain path bypasses ingest(), so check the honored set here.
  // Computed lazily on the first accepted record: an unguarded heads()
  // call races store() in tests (server-view's dynamic envelopes import
  // is signer-sensitive while provisioning).
  let purged: Set<string> | undefined;
  const ensurePurged = async () => {
    if (!purged) {
      const nodeAccount = hybridStorage.nodeAccountId();
      purged = nodeAccount ? await purgedCids(serverView, nodeAccount) : new Set<string>();
    }
    return purged;
  };
  const putAccepted = async (o: SignedObject<any>) => {
    if ((await ensurePurged()).has(o.cid)) return;
    await storage.put(o).catch(() => {});
    for (const cid of genesisReplacements.get(o) ?? []) {
      await storage.delete(cid).catch(() => false);
    }
    if (o?.data?.type === 'community-log-entry') await witnessLogHead(o);
    invalidateServerView();
  };
  const accepted = await pendingDrain(putAccepted);
  for (const seat of seats) {
    const done = await gpollAnswerLock().run(seat, async () =>
      drainGpollSeat(pendingGpollSeat(seat), await ensurePurged()));
    if (done.length) pendingGpollDrop(done);
  }
}

/**
 * ADR 046: drain one parked (pollId, tag) seat — always under
 * gpollAnswerLock. Best-first ordering (seq desc, cid desc): the first
 * valid entry stores and every later entry is a non-winner BY
 * CONSTRUCTION — dropped without a ring verify, but the (seq, cid)
 * comparison is checked in code rather than assumed. An over-budget
 * source is left parked without validating; a drain-time bad-ring-sig
 * is charged to the source the entry was parked with. Returns the cids
 * of resolved entries (the rest stay parked).
 */
async function drainGpollSeat(
  entries: ParkedGpoll[], purged: Set<string>,
): Promise<string[]> {
  const done: string[] = [];
  const sorted = [...entries].sort((a, b) => {
    const sa = gpollAnswerSeq(a.obj.data) ?? -1;
    const sb = gpollAnswerSeq(b.obj.data) ?? -1;
    if (sb !== sa) return sb - sa;
    return a.obj.cid < b.obj.cid ? 1 : a.obj.cid > b.obj.cid ? -1 : 0;
  });
  let winner: { seq: number; cid: string } | undefined;
  let seatBatch = 0;
  for (const e of sorted) {
    if (++seatBatch >= 24) { seatBatch = 0; await new Promise((r) => setImmediate(r)); }
    const eSeq = gpollAnswerSeq(e.obj.data);
    // Once a record stored, the sort puts every remaining entry below
    // it — drop them without a verify. Anything that somehow outranks
    // the stored one falls through and is validated normally.
    if (winner && eSeq !== undefined &&
        (eSeq < winner.seq || (eSeq === winner.seq && e.obj.cid < winner.cid))) {
      done.push(e.obj.cid);
      continue;
    }
    if (purged.has(e.obj.cid)) { done.push(e.obj.cid); continue; }
    if (await storage.get(e.obj.cid).catch(() => undefined)) {
      done.push(e.obj.cid);
      continue;
    }
    if (e.source && !gpollVerifyBudget().allowed(e.source)) continue;
    if (e.inbound && !gpollInboundBudget().allowed('inbound:*')) continue;
    let v;
    try {
      v = await validateRecord(e.obj as SignedObject<any>, serverView);
    } catch {
      continue; // stays parked — a throwing validator must not wedge it
    }
    if (!v.ok) {
      if (v.reason === 'bad-ring-sig') {
        if (e.source) gpollVerifyBudget().noteFailure(e.source);
        if (e.inbound) gpollInboundBudget().noteFailure('inbound:*');
      }
      if (!v.retry) done.push(e.obj.cid);
      // 'superseded' and other terminal verdicts are dropped — cheap,
      // no verify, never re-parked.
      continue;
    }
    await storage.put(e.obj).catch(() => {});
    for (const cid of genesisReplacements.get(e.obj as SignedObject<any>) ?? []) {
      await storage.delete(cid).catch(() => false);
    }
    done.push(e.obj.cid);
    invalidateServerView();
    await pruneNonWinningAnswers(e.obj);
    const wSeq = gpollAnswerSeq(e.obj.data);
    if (wSeq !== undefined) winner = { seq: wSeq, cid: e.obj.cid };
  }
  return done;
}

/**
 * ADR 046: gpoll-answer ingest under the (pollId, tag) keyed lock — the
 * superseded check, ring verify, store and prune are one atomic unit,
 * so a burst of concurrent valid answers for one seat costs one verify
 * and leaves one record. The record id embeds the ballotKey, so the
 * merge path never applies (same-id records are re-signed duplicates at
 * worst — the generic dominated/stale check is kept for parity).
 */
async function ingestGpollAnswer(
  obj: SignedObject<unknown>,
  opts?: { source?: string; inbound?: boolean },
): Promise<'stored' | 'duplicate' | 'stale' | 'unauthorized' | 'pending' | 'superseded' | 'peer-budget'> {
  const existingEarly = await storage.get(obj.cid).catch(() => undefined);
  if (existingEarly) return 'duplicate';
  const verdict = await validateRecord(obj as SignedObject<any>, serverView);
  if (!verdict.ok && verdict.reason === 'bad-ring-sig') {
    if (opts?.source) gpollVerifyBudget().noteFailure(opts.source);
    if (opts?.inbound) gpollInboundBudget().noteFailure('inbound:*');
  }
  if (!verdict.ok) {
    // 'superseded' is terminal and cheap — never parked, never budgeted,
    // never retried; peers hear the reason back.
    if (verdict.reason === 'superseded') return 'superseded';
    if (verdict.retry) {
      // The gpoll lane remembers { source, inbound } so the drain can
      // budget its verify; a full lane refuses transiently.
      return pendingAdd(obj as SignedObject<any>, opts) ? 'pending' : 'peer-budget';
    }
    console.warn('[HybridStorage] Engine rejected object:', verdict.reason, (obj.data as { type?: string } | undefined)?.type, obj.cid);
    return 'unauthorized';
  }
  const existing = await storage.get(obj.cid).catch(() => undefined);
  if (existing) return 'duplicate';
  const d = obj.data as { type?: string; id?: string } | undefined;
  const versions = (await storage.query({ type: d?.type }))
    .filter((e) => (e.data as { id?: string } | undefined)?.id === d?.id);
  for (const e of versions) {
    const rel = compareClocks(obj.vectorClock, e.vectorClock);
    const resolved = rel === 'equal'
      ? ((obj.timestamp ?? 0) >= (e.timestamp ?? 0) ? 'dominates' : 'dominated')
      : rel;
    if (resolved === 'dominated') return 'stale';
  }
  await storage.put(obj);
  invalidateServerView();
  await pruneNonWinningAnswers(obj);
  schedulePendingDrain();
  void maybeRekeyAfterIngest(obj);
  return 'stored';
}

/**
 * ADR 046: once a gpoll-answer is stored, delete every same-(poll, tag)
 * answer that is not the (seq, cid) winner — including the record just
 * stored when it loses. The tally seat is taken for good, so non-winners
 * are just verify+storage spend. Best-effort: a failed delete leaves a
 * stale record, not an inconsistent store.
 */
async function pruneNonWinningAnswers(obj: SignedObject<unknown>) {
  try {
    const cids = await nonWinningAnswerCids(serverView, obj as SignedObject<any>);
    for (const cid of cids) await storage.delete(cid).catch(() => {});
    if (cids.length) invalidateServerView();
  } catch { /* best-effort */ }
}

/**
 * M3a / ADR 038: when an ingested log entry is a current head, this node
 * co-signs the head set with a per-witness log-checkpoint (LWW record —
 * `${communityId}|${authorId}`, each attestation supersedes the last).
 * Best-effort: needs an unlocked did:demos account; failures are ignored.
 */
async function witnessLogHead(entry: SignedObject<unknown>) {
  try {
    const d = (entry.data ?? {}) as { communityId?: string };
    if (!d.communityId) return;
    const signer = activeSigner();
    if (!signer?.accountId) return;
    // ADR 038: only attest while the ingested entry is a current head —
    // attesting a superseded head would churn the witness's LWW record.
    const heads = await logHeads(serverView, d.communityId);
    if (!heads.length || !heads.some((h) => h.cid === entry.cid)) return;
    const headCids = [...new Set(heads.map((h) => h.cid))].sort();
    const id = `${d.communityId}|${signer.accountId}`;
    const current = await serverView.head('log-checkpoint', id);
    // Headless-but-versioned means the head is pending validation —
    // a fresh root here forks a second genesis (id-exists churn).
    if (!current && (await serverView.versions('log-checkpoint', id)).length) return;
    if (current &&
        JSON.stringify((current.data as any).headCids ?? []) === JSON.stringify(headCids)) return;
    await hybridStorage.store({
      type: 'log-checkpoint', id, communityId: d.communityId, headCids,
      headsHash: await headsHash(d.communityId, headCids),
      authorId: signer.accountId, createdAt: new Date().toISOString(),
    }, undefined, undefined, undefined, current?.cid);
  } catch { /* witnessing is best-effort */ }
}

/**
 * M3c rekey on sync: when a membership change lands for a private
 * community this node's unlocked account owns, issue the next
 * community-key (joined → same epoch re-wrap; left → new epoch + fresh
 * content key). A new community-key also invalidates the decrypt caches
 * on every node — a fresh wrap may unlock envelopes that were opaque.
 * Best-effort: failures are ignored like log witnessing.
 */
async function maybeRekeyAfterIngest(obj: SignedObject<unknown>) {
  try {
    const d = (obj.data ?? {}) as { type?: string; communityId?: string; status?: string };
    if (d.type !== 'membership' && d.type !== 'community-key') return;
    maybeResetPullState(obj);
    const signer = activeSigner();
    const { invalidateEnvelopeCache } = await import('./records/envelopes');
    if (d.type === 'community-key') {
      invalidateEnvelopeCache(d.communityId);
      return;
    }
    if (!signer?.accountId || (d.status !== 'joined' && d.status !== 'left')) return;
    const comm = await serverView.head('community', d.communityId!);
    if (comm?.data?.visibility !== 'private' || comm.data.ownerId !== signer.accountId) return;
    const { issueCommunityKey } = await import('./records/envelopes');
    await issueCommunityKey(
      serverView, d.communityId!,
      { accountId: signer.accountId, privateKey: signer.privateKey, did: signer.did },
      (data) => hybridStorage.store(data),
      { bumpEpoch: d.status === 'left' },
    );
    invalidateEnvelopeCache(d.communityId);
  } catch { /* rekey is best-effort */ }
}

export default hybridStorage;
