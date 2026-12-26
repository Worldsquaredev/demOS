/**
 * The mobile demOS node — M1c device-account model.
 *
 * Signs with the unlocked device key (src/node/account.ts); peer-auth
 * headers present `did:ethr:<device address>`. Sync pauses while locked.
 * Ingest rules are a port of the server facade (demos/app/lib/hybrid-storage.ts):
 * sigchain links first, validateAuthorship for did:demos authors, own-signer
 * only for legacy authorIds, `seen` only for terminal outcomes, and merges
 * keep account authorship when both parents are ours.
 */
import { createHybridStorage } from '../vendor/hybrid/storage/HybridStorage';
import { InMemoryAdapter } from '../vendor/hybrid/storage/InMemoryAdapter';
import { CryptoUtilsViem } from '../vendor/hybrid/crypto';
import type { SignedObject } from '../vendor/hybrid/storage/types';
import { compareClocks, mergeClocks, mergeData } from '../vendor/app/crdt-merge';
import { privateKeyToAccount } from 'viem/accounts';
import { generateDeviceKey } from '../vendor/core/identity';
import { groupShare, shareIndex } from '../vendor/core/records/sealed';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AsyncStorageAdapter } from './asyncStorageAdapter';
import {
  getUnlocked,
  getAccountStatus,
  invalidateSigchainCache,
  loadSigchain,
  onSigchainLinkStored,
  setBackupPeerProvider,
  setRestorePeerAdopter,
  _bindStorage,
} from './account';
import { validateAuthorship } from '../vendor/core/identity/sigchain';
import { deviceKeyFromPrivate } from '../vendor/core/identity/keys';
import { getDutyKey, getDutyKeySync } from './duty-key';
import type { SigchainLinkData } from '../vendor/core/identity/types';
import { validateRecord, KNOWN_TYPES } from '../vendor/core/records/engine';
import { createVerifyBudget } from '../vendor/core/records/verify-budget';
import { createKeyedLock } from '../vendor/core/records/keyed-lock';
import { ANON_TYPES } from '../vendor/core/records/validators';
import { nonWinningAnswerCids, gpollAnswerSeq, gpollAnswerSuperseded, isPreResetAnswer } from '../vendor/core/gpolls';
import { PEER_AUTH_MESSAGE } from '../vendor/core/records/peer-auth';
import { discoveryServices, lookupDiscoveryContacts, discoveryPageUrl, labDiscoveryOrigin,
  verifiedDiscoveryPage, type DiscoveryContact } from '../vendor/core/records/lab-discovery';
import { lookupRendezvous, rendezvousConfig } from '../vendor/core/records/rendezvous';
import type { ReplicaView } from '../vendor/core/records/types';
import { makeEngineView } from './engine-view';
import { mergePeerCandidates, mergeExchangedCandidate, attemptDue, recordCandidateAttempt, peerOrigin, contactOrigin, withStarterContacts, starterConfig, type PeerCandidate, type PeerSource } from '../vendor/core/records/peers';
import { iterativeFindNode, newChallenge, queryFindNode, verifySignedResponse, RESPONSE_CHALLENGE_HEADER, type DhtContact, type DhtNodeRecord, type OriginPolicy } from '../vendor/core/records/dht';
import { shouldHold, communityScopePending, scopeParentSkipped } from '../vendor/core/records/share';
import { removedReason } from '../vendor/core/records/removed';
import { purgeRemoved, removalPurgeDue } from '../vendor/core/records/removal-purge';
import { ingestRank } from '../vendor/core/records/order';
import { genesisReplacements } from '../vendor/core/records/validators';
import { purgedCids } from '../vendor/core/records/purge';
import {
  bindStoreRevision, invalidateEnvelopeCache, initEnvelopeResolvers,
  withLocalWriteProjection,
} from './envelopes';
import {
  fetchWithDeadline, abortExpiredFetches, mobileDataBlocked, _setUseMobileDataCache,
  peerSyncNetwork, type PeerSyncNetwork,
} from './deadlines';
import { getUseMobileData, setUseMobileDataListener } from './api/mutes';
import { setLinkPeerAdopter } from './link';
import { canPushDirectly, outboundBatch } from './outbound';
import { noteSuccessfulPull } from './gpoll-secrets';

/** ADR 084: deferred require (import() is unsupported under Hermes and Jest). */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const torModule = () => require('./tor') as typeof import('./tor');


const PEER_KEY = 'demos.node.v2.peerUrl';
/** Who configured PEER_KEY: 'user' via the Network screen, 'auto' via
 *  LAN/link/backup adoption. A stored peer with no source predates this
 *  key and counts as 'auto' — only auto peers may be demoted. */
const PEER_SOURCE_KEY = 'demos.node.v2.peerSource';
const SYNC_INTERVAL = 5000;
const CANDIDATES_KEY = 'demos.node.v2.candidates';
const CURSORS_KEY = 'demos.node.v2.pullCursors';
let candidates: PeerCandidate[] = [];
// Release builds know the shipped entry nodes; an explicitly empty
// EXPO_PUBLIC_DEMOS_STARTER_PEERS (labs) or a dev/test build has none.
let starterContacts = withStarterContacts([], starterConfig(
  process.env.EXPO_PUBLIC_DEMOS_STARTER_PEERS, process.env.NODE_ENV === 'production'));
const labDiscoveryServices = discoveryServices(process.env.EXPO_PUBLIC_DEMOS_LAB_DISCOVERY_SERVICES);
const rendezvous = rendezvousConfig(process.env.EXPO_PUBLIC_DEMOS_RENDEZVOUS_NODES,
  process.env.EXPO_PUBLIC_DEMOS_LAB_RENDEZVOUS_NODES);
const RENDEZVOUS_PREF_KEY = 'demos.network.rendezvous';
let rendezvousEnabled = false;
let rendezvousRevision = 0;
let lastRendezvousLookup = 0;
const rendezvousAvailable = () => rendezvousEnabled && rendezvous.services.length > 0;
let discoveryPeer: string | null = null;
// DHT client state. The phone walks the DHT but never offers its own
// record: it has no sync surface, so no node may route others to it.
let dhtLookupAt = 0;
let dhtSeedKey = '';
let dhtWalking: Promise<void> | null = null;
let dhtStatus: { lastLookup: string; queried: number; authenticated: number } | null = null;
/** Gossiped DHT origins must be volunteered HTTPS contacts; a lab build
 *  (EXPO_PUBLIC_DEMOS_LAB_DHT=1) also takes its loopback lab ports. */
const dhtOriginAllowed = (origin: string): boolean => contactOrigin(origin) === origin ||
  (process.env.EXPO_PUBLIC_DEMOS_LAB_DHT === '1' && labDiscoveryOrigin(origin) === origin);
let pullCursors: Record<string, { storeId: string; seq: number; pendingSeq?: number }> = {};
let pulling: Promise<void> | null = null;
let offset = 0;
/** ADR 046: per-source bad-ring-sig budget for gpoll-answer ingest —
 *  process-scoped like the pull cursors above. */
const gpollVerifyBudget = createVerifyBudget();
/** ADR 046: shared cap across ALL inbound gpoll-answer pushes — peer
 *  DIDs are free to mint in open mode, so a flooder rotating identities
 *  never trips a per-peer budget. Applies only where the sender pushed
 *  to us ('inbound:*' — relay delivery), never pulled records. */
const gpollInboundBudget = createVerifyBudget({ maxFailures: 500 });
/** ADR 046: per-(pollId, tag) serialization of answer check-then-store —
 *  one runtime, one writer; a burst of concurrent valid answers for one
 *  seat costs one ring verify and leaves one record, not N. */
const gpollAnswerLock = createKeyedLock();

export type Connectivity = 'not-configured' | 'waiting' | 'connected' | 'unreachable-or-rejected' | 'locked' |
  'mobile-data-off' | 'waiting-for-wifi' | 'offline';

export interface NodeStatus {
  did: string | null;
  /** ADR 084: Tor state and this device's onion address (null on builds without Tor). */
  tor?: { bootstrap: number; onion: string | null; running: boolean; error: string | null } | null;
  persistent: true;
  recordCount: number;
  peer: string | null;
  discoveryPeer?: string;
  connectivity: Connectivity;
  lastAttempt: string | null;
  lastSync: string | null;
  error: string | null;
  /** gpoll-answers deferred while backgrounded, awaiting verify. */
  gpollCatchingUp: number;
  /** Number of record-store mutations since process start. */
  dataRevision: number;
  /** Who configured the current peer — 'auto' when the device adopted
   *  it (or the record predates the source marker), 'user' when set by
   *  hand; null when there is no peer. */
  peerSource: 'user' | 'auto' | null;
  /** Consecutive failed pulls against the current peer. */
  peerFailures: number;
  /** The last demotion or adoption this session — evidence for why the
   *  peer changed while the owner was away. */
  lastPeerChange: { at: number; from: string | null; to: string | null } | null;
  /** Last DHT walk: nodes queried and how many proved their identity. */
  dht?: { lastLookup: string; queried: number; authenticated: number } | null;
}

// v2 record store: new prefix so v1 AsyncStorage data is left untouched
// and unused (start-fresh, no migration).
const durable = new AsyncStorageAdapter('demos.node.v2.');
const storage = createHybridStorage([durable, new InMemoryAdapter()], { debug: false });
/** Record-store revision, bumped at this single seam so every write
 *  path counts — local writes, ingest, purge and drain removals. It
 *  lets screens tell "new records landed" apart from yet another empty
 *  pull; reads never bump it. */
let dataRevision = 0;
{
  const rawPut = storage.put.bind(storage);
  const rawDelete = storage.delete.bind(storage);
  storage.put = async <T>(o: SignedObject<T>) => {
    const cid = await rawPut(o); dataRevision++;
    // Canonically won a raced same-id genesis (checkVersion) — evict the
    // losing records so every replica ends on the lowest cid only.
    for (const loser of genesisReplacements.get(o) ?? []) {
      await rawDelete(loser).catch(() => false);
    }
    return cid;
  };
  storage.delete = async (cid: string) => {
    const ok = await rawDelete(cid); if (ok) dataRevision++; return ok;
  };
}
// M4b-6: anon-reveal `sealedKey` resolution needs the object store for
// contentKeyFor — injected here to keep envelopes.ts import-cycle-free.
initEnvelopeResolvers(storage);
bindStoreRevision(() => dataRevision);

let peer: string | null = null;
let autoPeerDid = '';
let peerSelectionRevision = 0;
let peerPullFailures = 0;
let peerLastPullOkAt = 0;
/** Last peer switch this process saw — set by demotion and adoption. */
let lastPeerChange: { at: number; from: string | null; to: string | null } | null = null;
const AUTO_PEER_MAX_FAILURES = 3;
const AUTO_PEER_STALE_MS = 2 * 60_000;
const AUTO_PEER_SEEN_MS = 10 * 60_000;
const EXCHANGE_HINT_MAX_AGE = 24 * 60 * 60_000;
let connectivity: Connectivity = 'not-configured';
/** Last successful pull through a route other than the main peer while
 *  the main peer's route was paused (home PC on mobile data, via Tor). */
let altRouteOkAt = 0;
const ALT_ROUTE_FRESH_MS = 2 * 60_000;
let lastAttempt: string | null = null;
let lastSync: string | null = null;
let lastError: string | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let dutyTimer: ReturnType<typeof setInterval> | null = null;
const VOTE_DUTY_MS = 60_000;
const newPullHistory = () => ({ seen: new Set<string>(), retries: new Map<string, number>(), skippedIds: new Set<string>(),
  // Per-origin buffer of records fetched but not yet stored (retrying or
  // unprocessed when the pass budget ran out). The persisted cursor floors
  // at the first unprocessed recvSeq, so without this every pass re-fetched
  // the whole backlog just to validate the next 8 (lab 5d: 750-1350
  // records, 2-3 pages, 1.3-35 s per pass on the emulator).
  staged: new Map<string, { storeId: string; fetchedSeq: number; objects: SignedObject<unknown>[] }>() });
let pullHistory = newPullHistory();
const PULL_RETRY_MAX = 40;

/**
 * F2 late-join history: a 'joined' membership for this account widens
 * what shouldHold keeps — records skipped while the account was outside
 * the community must be re-served, so every pull cursor restarts at 0
 * and the seen/retry sets forget the skips (same rule as the desktop
 * pull). Runs on ingest and on local membership writes.
 */
function maybeResetPullState(data: { type?: string; accountId?: string; status?: string } | undefined): void {
  if (data?.type !== 'membership' || data.status !== 'joined') return;
  if (data.accountId !== netSigner()?.accountId) return;
  resetPullState();
}

/**
 * Unlock is the same capability boundary as a join: while locked the
 * envelope overlay projects nothing, so member records were skipped or
 * over-retried under the weaker view — forget those marks and re-serve.
 * An in-flight pull still finishing a pre-unlock pass writes into the
 * old history, not the replay (same rule as the join reset).
 */
export function resetPullState(): void {
  pullHistory = newPullHistory();
  for (const origin of Object.keys(pullCursors)) {
    const c = pullCursors[origin];
    // Rewind only as far as the earliest record this peer served that we
    // dropped or still owe a retry — not to 0. Records served after it
    // and already held are skipped cheaply on re-delivery (see the held
    // fast-path in pullPeer), so a post-unlock replay costs ~one storage
    // lookup per re-served record instead of verify+validate on each.
    const rewind = typeof c.pendingSeq === 'number' ? Math.min(c.seq, c.pendingSeq) : 0;
    // Keep the floor: a second reset before the replay lands (membership
    // fires on ingest AND local write) must rewind to the same point,
    // not fall back to a full re-pull.
    pullCursors[origin] = { storeId: c.storeId, seq: rewind, pendingSeq: c.pendingSeq };
  }
  void AsyncStorage.setItem(CURSORS_KEY, JSON.stringify(pullCursors));
}

/** Owner decision 2026-12-02: off-foreground the app defers the ring
 *  verify of pulled gpoll-answers (each costs real CPU) and catches up
 *  when opened — the "catching up" note reads this queue's length. */
const GPOLL_DEFERRED_KEY = 'demos.node.v2.gpollDeferred';
const GPOLL_DEFERRED_CAP = 2_000;
const GPOLL_DEFERRED_DRAIN = 5;
/** A parked entry retries on backoff (attempts → nextAt); one that has
 *  never verified after a week is dropped — only a redelivery can bring
 *  it back then. */
const GPOLL_DEFER_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
interface GpollDeferredEntry {
  obj: SignedObject<unknown>;
  source?: string;
  attempts?: number;
  firstAt?: number;
  nextAt?: number;
}
let gpollDeferred: GpollDeferredEntry[] | null = null;

export function deferGpollVerify(): boolean {
  // The native lifecycle flag is authoritative: AppState can still
  // report 'active' in the service-tick context (the R9 finding). A
  // missing/uncertain answer (null, no module, a throw — e.g. Jest or
  // an old build) falls back to the AppState check.
  try {
    const fg = expoModulesCore()
      ?.requireOptionalNativeModule<{ isForeground?(): boolean | null }>(
        'DemosBackgroundSync',
      )?.isForeground?.();
    if (typeof fg === 'boolean') return !fg;
  } catch { /* fall back below */ }
  return AppState.currentState !== 'active';
}

async function gpollDeferredList(): Promise<GpollDeferredEntry[]> {
  if (gpollDeferred === null) {
    const raw = await AsyncStorage.getItem(GPOLL_DEFERRED_KEY).catch(() => null);
    try { gpollDeferred = raw ? JSON.parse(raw) : []; } catch { gpollDeferred = []; }
    if (!Array.isArray(gpollDeferred)) gpollDeferred = [];
    // Entries persisted before firstAt existed start the week clock at
    // this load rather than aging out immediately.
    for (const e of gpollDeferred) {
      if (e && typeof e === 'object' && typeof e.firstAt !== 'number') e.firstAt = Date.now();
    }
  }
  return gpollDeferred;
}
const saveGpollDeferred = (list: GpollDeferredEntry[]) =>
  AsyncStorage.setItem(GPOLL_DEFERRED_KEY, JSON.stringify(list)).catch(() => {});

/** Park a gpoll-answer in the deferred queue — dedupe by cid, cap the
 *  queue; when full the caller's pull cursor floors at recvSeq−1 (NOT
 *  against any retry count) so the peer re-serves once there is room.
 *  Returns true when a new entry was appended. Shared by the background
 *  deferral and the retryable-refusal park: `attempts` is preset for a
 *  record already refused once in the pull loop, which also keeps it out
 *  of the "catching up" count. */
async function parkGpollAnswer(
  obj: SignedObject<unknown>, origin: string,
  floorCursor: (seq: number) => void, attempts = 0,
): Promise<boolean> {
  const deferred = await gpollDeferredList();
  if (deferred.some((e) => e.obj?.cid === obj.cid)) return false;
  if (deferred.length >= GPOLL_DEFERRED_CAP) {
    const s = (obj as { recvSeq?: number }).recvSeq;
    if (Number.isFinite(s)) floorCursor((s as number) - 1);
    return false;
  }
  deferred.push({ obj, source: origin, firstAt: Date.now(),
    ...(attempts > 0 ? { attempts, nextAt: Date.now() + 60_000 } : {}) });
  return true;
}

/** Remove by identity, never by a captured index: a racing drain pass
 *  shifts indices between an indexOf check and the splice, and a stale
 *  index silently drops an unprocessed entry (R11). */
function removeEntry(list: GpollDeferredEntry[], entry: GpollDeferredEntry): void {
  const idx = list.indexOf(entry);
  if (idx !== -1) list.splice(idx, 1);
}

/* Single-flight drain: the AppState→active kick and the pull-end kick
 * overlap on resume; unguarded they raced splices on the shared queue and
 * silently removed entries they never ingested. A concurrent caller joins
 * the running drain and arms one more pass for entries that landed or
 * were retried mid-run. */
let drainRunning: Promise<void> | null = null;
let drainAgain = false;
let drainPassCount = 0;

async function drainGpollDeferred(): Promise<void> {
  if (drainRunning) {
    drainAgain = true;
    return drainRunning;
  }
  const run = (async () => {
    do {
      drainAgain = false;
      await drainGpollDeferredPass();
    } while (drainAgain);
  })();
  drainRunning = run;
  try { await run; } finally { drainRunning = null; }
}

/** Foreground catch-up: ingest up to GPOLL_DEFERRED_DRAIN deferred
 *  answers per run — the same keyed lock, budgets and engine apply as a
 *  live pull. Best seat candidate first; a seat that already holds an
 *  equal-or-newer seq removes the entry with no verify. Retryable
 *  refusals park on a backoff (attempts → nextAt, 1, 2, 4 … minutes
 *  capped at an hour) and age out after GPOLL_DEFER_MAX_AGE_MS — an
 *  answer waits for its ring key/budget instead of vanishing (R9). */
async function drainGpollDeferredPass(): Promise<void> {
  drainPassCount++;
  if (deferGpollVerify()) return;
  const list = await gpollDeferredList();
  if (!list.length) return;
  const now = Date.now();
  const seatOf = (e: GpollDeferredEntry) => {
    const d = e.obj?.data as { pollId?: string; tag?: string } | undefined;
    return `${d?.pollId ?? ''}|${d?.tag ?? ''}`;
  };
  const seqOf = (e: GpollDeferredEntry) => gpollAnswerSeq(e.obj?.data) ?? 0;
  const ordered = [...list].sort((a, b) =>
    seatOf(a).localeCompare(seatOf(b)) || seqOf(b) - seqOf(a) ||
    String(a.obj?.cid ?? '').localeCompare(String(b.obj?.cid ?? '')));
  let ingested = 0, changed = false;
  for (const entry of ordered) {
    if (list.indexOf(entry) === -1) continue;
    if (now - (entry.firstAt ?? now) > GPOLL_DEFER_MAX_AGE_MS) {
      removeEntry(list, entry); changed = true; continue;
    }
    if (typeof entry.nextAt === 'number' && entry.nextAt > now) continue; // parked — not due
    if (ingested >= GPOLL_DEFERRED_DRAIN) break;
    if (await gpollAnswerSuperseded(validationView(), entry.obj?.data, entry.obj?.cid)
        .catch(() => false)) {
      removeEntry(list, entry); changed = true; continue;
    }
    ingested++;
    const result = await ingest(entry.obj, { source: entry.source }).catch(() => 'unauthorized' as const);
    if (result === 'stored' || result === 'duplicate' || result === 'merged' ||
        result === 'stale' || result === 'rejected') {
      removeEntry(list, entry); changed = true;
    } else {
      entry.attempts = (entry.attempts ?? 0) + 1;
      entry.nextAt = now + Math.min(60_000 * 2 ** (entry.attempts - 1), 3_600_000);
      changed = true;
    }
  }
  if (changed) { await saveGpollDeferred(list); notify(); }
}

/** One drain kick on the foreground transition — the per-pullOnce drain
 *  covers steady state. */
let appStateSub: { remove(): void } | null = null;
function ensureAppStateDrain(): void {
  if (appStateSub) return;
  try {
    appStateSub = AppState.addEventListener('change', (st) => {
      if (st === 'active') void drainGpollDeferred();
    });
  } catch { /* no AppState (tests) */ }
}
const pendingPush = new Map<string, SignedObject<unknown>>();
let pushRound = 0;
const OUTBOUND_PREFIX = 'demos.node.v2.outbound:';
const PROFILE_REISSUE_MIGRATION = 'demos.node.v2.migrated.profile-reissue';
// Profile roots (previousCid-less versions) re-issued by pre-fix
// restores/links beside the root the network already holds — peers
// reject the later roots id-exists forever, so they are never queued
// again. A single root is never superseded: an edit chain does not
// make the original root stale.
const supersededProfiles = new Set<string>();
const peerExchanges = new Map<string, number>();
let pushError: string | null = null;
const listeners = new Set<() => void>();

const REMOVAL_PURGE_KEY = 'demos.node.v2.removalPurge';
/** ADR 077 / 080: the one-time purge on the first 0.1.6 start (again only
 *  when the list version or the global poll cutoff changes). */
async function runRemovalPurge(): Promise<{ count: number } | null> {
  let prev: unknown = null;
  try { prev = JSON.parse((await AsyncStorage.getItem(REMOVAL_PURGE_KEY)) ?? 'null'); } catch { /* first run */ }
  if (!removalPurgeDue(prev as never)) return null;
  const next = await purgeRemoved(
    () => storage.query({} as never) as Promise<SignedObject<any>[]>,
    (cid) => storage.delete(cid),
  );
  await AsyncStorage.setItem(REMOVAL_PURGE_KEY, JSON.stringify(next));
  console.log(`[node] Removal list ${next.list}: purged ${next.count} record(s)`);
  return next;
}
export const _runRemovalPurgeForTests = runRemovalPurge;

const ready: Promise<void> = (async () => {
  try {
    const saved = JSON.parse(await AsyncStorage.getItem(CANDIDATES_KEY) || '[]');
    if (Array.isArray(saved)) for (const p of saved) {
      // Same 7-day staleness prune as each pullOnce — dead candidates
      // never earn a retry forever.
      if (typeof p?.origin === 'string' && typeof p?.did === 'string' && Number.isFinite(p.lastSeen) &&
          p.lastSeen >= Date.now() - 7 * 24 * 60 * 60 * 1000)
        candidates = mergePeerCandidates(candidates, p);
    }
    const cursors = JSON.parse(await AsyncStorage.getItem(CURSORS_KEY) || '{}');
    for (const [origin, cursor] of Object.entries(cursors))
      // {storeId, seq} objects only — legacy numeric cursors restart at 0.
      if (cursor && typeof (cursor as any).seq === 'number' &&
          Number.isFinite((cursor as any).seq) && (cursor as any).seq >= 0 &&
          typeof (cursor as any).storeId === 'string')
        pullCursors[origin] = cursor as { storeId: string; seq: number };
  } catch { /* Corrupt discovery hints are disposable, unlike identity data. */ }
  for (const key of await AsyncStorage.getAllKeys()) {
    if (!key.startsWith(OUTBOUND_PREFIX)) continue;
    const object = await storage.get(key.slice(OUTBOUND_PREFIX.length));
    if (object && canPushDirectly(object)) pendingPush.set(object.cid, object);
  }
  await cleanupSupersededProfiles();
  await runRemovalPurge().catch((e) => console.warn('[node] removal purge failed:', e));
  _setUseMobileDataCache(await getUseMobileData());
  setUseMobileDataListener(notify);
  rendezvousEnabled = await AsyncStorage.getItem(RENDEZVOUS_PREF_KEY).then(value => value !== '0', () => false);
  const savedPeer = await AsyncStorage.getItem(PEER_KEY);
  if (savedPeer) {
    const savedSource = await AsyncStorage.getItem(PEER_SOURCE_KEY);
    await setPeerUrl(savedPeer, savedSource === 'user' ? 'user' : 'auto');
  } else {
    // ADR 084: every phone runs the sync loop, with or without a peer or
    // built-in contacts: it publishes its onion route and syncs with the
    // devices whose routes reach it.
    if (candidates.length || starterContacts.length || labDiscoveryServices.length || rendezvousAvailable()) {
      connectivity = 'waiting';
    }
    startConfiguredSync();
  }
})();

/** Tell screens that something changed (invites, decisions). */
export function notifyChange(): void { notify(); }

const passHooks = new Set<() => Promise<void>>();
/** Run `fn` after every sync pass (e.g. re-sending join requests). */
export function onSyncPass(fn: () => Promise<void>): () => void {
  passHooks.add(fn);
  return () => { passHooks.delete(fn); };
}

function notify() {
  for (const fn of listeners) fn();
}

/** Pre-fix restores/links could queue a SECOND previousCid-less profile
 *  root for an id the network already has a root for; peers reject it
 *  id-exists forever. For each id with multiple roots, only the earliest
 *  (lowest signed timestamp, tie-break lowest cid) stays pushable. The
 *  skip-set repopulates every startup so enqueuePush (baseline) never
 *  re-marks a superseded root; the marker/pendingPush cleanup runs once. */
export async function cleanupSupersededProfiles(): Promise<void> {
  try {
    const profiles = (await storage.query({ type: 'profile' } as never)) as SignedObject<{ id?: string }>[];
    const rootsById = new Map<string, SignedObject<{ id?: string }>[]>();
    for (const p of profiles) {
      if (p.previousCid || typeof p.data?.id !== 'string') continue;
      const roots = rootsById.get(p.data.id) ?? [];
      roots.push(p);
      rootsById.set(p.data.id, roots);
    }
    for (const roots of rootsById.values()) {
      if (roots.length < 2) continue;
      roots.sort((a, b) => a.timestamp - b.timestamp || (a.cid < b.cid ? -1 : a.cid > b.cid ? 1 : 0));
      for (const root of roots.slice(1)) supersededProfiles.add(root.cid);
    }
    if (!(await AsyncStorage.getItem(PROFILE_REISSUE_MIGRATION))) {
      for (const cid of supersededProfiles) {
        await AsyncStorage.removeItem(`${OUTBOUND_PREFIX}${cid}`);
        pendingPush.delete(cid);
      }
      await AsyncStorage.setItem(PROFILE_REISSUE_MIGRATION, '1');
    }
  } catch { /* outbound cleanup is best-effort */ }
}

/** A record delivered to this phone as the relay's final hop must keep
 *  moving: phones are never pulled, so a delivery that only lands here
 *  is stranded. Pushable records join pendingPush; anon types (never
 *  pushed directly) join the persisted forward queue — re-wrapped in a
 *  fresh onion on each retry until sync proves a peer holds it. */
async function propagateDelivery(object: SignedObject<unknown>): Promise<void> {
  if (canPushDirectly(object)) {
    await enqueuePush(object);
    return;
  }
  const { enqueueForward } = await import('./forward-queue');
  await enqueueForward(object as SignedObject<any>);
}

/** One wire attempt for a queued re-share: fresh route, fresh onion —
 *  never through another device of this account. */
async function sendViaOnion(object: SignedObject<unknown>): Promise<{ ok: boolean; status?: number }> {
  const me = netSigner();
  if (!me) return { ok: false };
  const { boundDeviceDids } = await import('./envelopes');
  const { pickRoute, postOnion } = await import('./relay');
  const { buildOnion } = await import('../vendor/core/relay/onion');
  const { listDevices } = await import('./account');
  const boundDids = (deviceDid: string) =>
    boundDeviceDids(validationView(), deviceDid).catch(() => [deviceDid.toLowerCase()]);
  const ownDeviceDids = (await listDevices().catch(() => []))
    .map((d) => `did:ethr:${d.entry.address}`);
  const ownDids = new Set(ownDeviceDids);
  for (const d of ownDeviceDids) for (const b of await boundDids(d)) ownDids.add(b);
  const route = await pickRoute(me.did, undefined, ownDids, boundDids).catch(() => null);
  if (!route) return { ok: false };
  const msg = buildOnion(object as never, route, Date.now());
  const headers = await peerAuthHeaders(`${route[0].origin}/api/relay/onion`).catch(() => ({}));
  return postOnion(route[0].origin, msg, headers).catch(() => ({ ok: false }));
}

async function enqueuePush(object: SignedObject<unknown>): Promise<void> {
  if (!canPushDirectly(object)) return;
  if (supersededProfiles.has(object.cid)) return;
  await AsyncStorage.setItem(`${OUTBOUND_PREFIX}${object.cid}`, '1');
  pendingPush.set(object.cid, object);
}

async function enqueueBaseline(): Promise<void> {
  const purged = await purgedCids(validationView(), netSigner()?.accountId);
  for (const object of await storage.query({})) {
    if (!purged.has(object.cid)) await enqueuePush(object);
  }
}

const healedLinks = new Set<string>();

/**
 * Where this phone may hand its own records: its main peer, or an entry
 * node while the main peer cannot carry them (none set, a home PC while on
 * mobile data, or a peer that keeps failing). The outbound queue clears on
 * the first delivery; the home PC later gets them from the entry node.
 */
function pushTarget(origin: string): boolean {
  if (origin === peer) return true;
  // ADR 084: other phones reached over Tor carry records too.
  const carrier = starterContacts.some((p) => p.origin === origin) || torModule().isOnionOrigin(origin);
  if (!carrier) return false;
  return !peer || peerRoutePaused(peer, observePeerNetwork()) || peerPullFailures >= 2;
}

async function flushOutbound(origin: string, canContinue: () => boolean): Promise<void> {
  // Links stored before this hook existed (or while locked) carry no
  // outbound marker — re-marking is idempotent; the peer acks duplicates.
  const ownAccount = netSigner()?.accountId;
  if (ownAccount) {
    for (const link of await storage.query<SigchainLinkData>({ type: 'sigchain-link' } as never)) {
      if (link.data?.accountId !== ownAccount || healedLinks.has(link.cid)) continue;
      healedLinks.add(link.cid);
      await enqueuePush(link as SignedObject<unknown>);
    }
  }
  const purged = await purgedCids(validationView(), netSigner()?.accountId);
  for (const cid of pendingPush.keys()) if (purged.has(cid)) {
    await AsyncStorage.removeItem(`${OUTBOUND_PREFIX}${cid}`);
    pendingPush.delete(cid);
  }
  if (!pendingPush.size) { pushError = null; return; }
  const objects = outboundBatch([...pendingPush.values()], undefined, pushRound++, netSigner()?.accountId);
  if (!objects.length) throw new Error('Outgoing record exceeds the transfer limit');
  const url = `${origin}/api/storage/sync`;
  const headers = await peerAuthHeaders(url);
  if (!canContinue() || !pushTarget(origin)) return;
  const res = await fetchWithDeadline(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ objects }),
  }, 10_000);
  if (!res.ok) throw new Error(`Outgoing peer returned HTTP ${res.status}`);
  const result = await res.json();
  // The peer returns `rejected` cids; everything else it received —
  // stored, merged, or already held ('duplicate') — is delivered.
  // `stored` is a count on the server side, not a cid list, so a
  // record can never be re-acked once the peer holds it.
  const rejected = new Set<string>(Array.isArray(result.rejected) ? result.rejected : []);
  const reasons: Record<string, string> =
    result.rejectedReasons && typeof result.rejectedReasons === 'object' ? result.rejectedReasons : {};
  if (!canContinue() || !pushTarget(origin)) return;
  for (const object of objects) {
    // 'stale'/'purged'/'superseded'/'id-exists' are terminal — a sibling
    // version already won at the peer (a canonically lower cid of ours
    // would have been accepted, not refused), the fingerprint is honored
    // (ADR 043), or a newer-seq gpoll-answer holds the (poll, tag) seat —
    // so the record is delivered-as-rejected and leaves the queue.
    // 'unauthorized' and every other reason stay retryable (a missing
    // sigchain link heals), as do responses without rejectedReasons
    // (older peers).
    // 'conflicting-*' is the immutable-type form of a lost race.
    if (rejected.has(object.cid) &&
        reasons[object.cid] !== 'stale' && reasons[object.cid] !== 'purged' &&
        reasons[object.cid] !== 'superseded' && reasons[object.cid] !== 'id-exists' &&
        !String(reasons[object.cid] ?? '').startsWith('conflicting-')) continue;
    await AsyncStorage.removeItem(`${OUTBOUND_PREFIX}${object.cid}`);
    pendingPush.delete(object.cid);
  }
  pushError = pendingPush.size ? `${pendingPush.size} outgoing records await peer acceptance` : null;
}

function signer() {
  const u = getUnlocked();
  return u ? { privateKey: u.device.privateKey, publicKey: u.device.address, did: u.device.did, accountId: u.accountId } : null;
}

/** ADR 075/076: the NETWORK signing identity — unlocked device key,
 *  else the duty key once its cache is warm. Record writes still go
 *  through signer()/writeRecord's explicit signer; this is only for
 *  peer auth, discovery and relay identity. */
function netSigner() {
  const u = signer();
  if (u) return u;
  const dk = getDutyKeySync();
  return dk ? {
    privateKey: dk.privateKey, publicKey: dk.address,
    did: dk.did, accountId: dk.accountId,
  } : null;
}

export async function peerAuthHeaders(targetUrl: string): Promise<Record<string, string>> {
  // Warm the duty-key cache so a locked session signs peer auth with it.
  await getDutyKey().catch(() => null);
  // ADR 085: over Tor, the account-free network key.
  const s = torModule().isOnionOrigin(targetUrl) ? await networkSigner() : netSigner();
  if (!s) return {};
  const ts = Date.now();
  const account = privateKeyToAccount(s.privateKey as `0x${string}`);
  const signature = await account.signMessage({ message: PEER_AUTH_MESSAGE(s.did, ts, targetUrl) });
  return {
    'x-demos-node-did': s.did,
    'x-demos-node-timestamp': String(ts),
    'x-demos-node-signature': signature,
  };
}

export class DeviceLockedError extends Error {
  readonly code = 'device-locked';
  constructor() {
    super('No device key is unlocked');
    this.name = 'DeviceLockedError';
  }
}

/** Store data signed by the unlocked device; stamps chainSeq for
    account-authored records. Throws DeviceLockedError when locked. */
export async function store<T extends Record<string, unknown>>(
  data: T,
  vectorClock?: Record<string, number>,
  previousCid?: string,
): Promise<SignedObject<T>> {
  const signed = await signLocal(data, vectorClock, previousCid);
  await persistSigned(signed);
  return signed;
}

/** Sign `data` with the unlocked device key WITHOUT persisting —
 *  write.ts validates (and possibly seals) before anything is stored.
 *  ADR 076: `signerOverride` signs with an explicit non-device key (the
 *  duty key) — only reachable for DUTY_TYPES records. */
export async function signLocal<T extends Record<string, unknown>>(
  data: T,
  vectorClock?: Record<string, number>,
  previousCid?: string,
  signerOverride?: { privateKey: string; publicKey?: string; did?: string; accountId?: string },
): Promise<SignedObject<T>> {
  const s = signerOverride
    ? {
        ...signerOverride,
        publicKey: signerOverride.publicKey ??
          deviceKeyFromPrivate(signerOverride.privateKey).address,
        did: signerOverride.did ??
          `did:ethr:${signerOverride.publicKey ??
            deviceKeyFromPrivate(signerOverride.privateKey).address}`,
      }
    : signer();
  if (!s) throw new DeviceLockedError();
  const payload = { ...data } as T & { authorId?: string; chainSeq?: number };
  if (payload.authorId && payload.authorId === s.accountId) {
    payload.chainSeq = (await loadSigchain(s.accountId)).headSeq;
  }
  return CryptoUtilsViem.createSignedObject(
    payload as T & { type: string; authorId: string },
    s.privateKey,
    s.publicKey,
    vectorClock ?? {},
    previousCid,
  ) as Promise<SignedObject<T>>;
}

/** Put an already-signed record and push-on-write to the configured
 *  peer (fire-and-forget; the pull loop covers gaps). Anon records must
 *  NEVER go through here from the voting duty — they travel the relay
 *  outbox only. */
export async function persistSigned<T>(signed: SignedObject<T>): Promise<void> {
  await storage.put(signed);
  maybeResetPullState(signed.data as { type?: string; accountId?: string; status?: string });
  await enqueuePush(signed);
  notify();
}

/**
 * M4b (ADR 037): store a record signed by a one-time BALLOT KEY —
 * anon-ballot / anon-reveal. No account stamping (authorId/chainSeq
 * stay absent), empty vectorClock, coarse timestamp inside the vote
 * window when the parent is held. Engine-validated by the caller's
 * ingest rules the same way store() records are.
 */
export async function storeAnon<T extends Record<string, unknown>>(
  data: T,
  ballotPrivateKey: string,
  previousCid?: string,
): Promise<SignedObject<T>> {
  const signed = await signAnon(data, ballotPrivateKey, previousCid);
  await storage.put(signed);
  return signed;
}

/**
 * M4b-6: sign + engine-validate an anon record WITHOUT storing it —
 * the voter's node relays the signed record through 2 hops and only
 * holds it once it comes back through normal sync (same split as the
 * app's hybridStorage.signAnon/storeAnon in M4b-4).
 */
export async function signAnon<T extends Record<string, unknown>>(
  data: T,
  ballotPrivateKey: string,
  previousCid?: string,
  timestampOverride?: number,
  extraObjects?: SignedObject<any>[],
): Promise<SignedObject<T>> {
  const d = data as { voteKind?: 'poll' | 'election'; voteId?: string };
  // ADR 046: gpoll-answer callers pass a coarse (10-min bucket) ts.
  let timestamp = timestampOverride ?? Date.now();
  if (d.voteKind && d.voteId) {
    const parent = await engineView().head(d.voteKind, d.voteId).catch(() => undefined);
    const pd = parent?.data;
    if (pd?.startDate && pd?.endDate && parent) {
      // require, not import(): Hermes/Jest run CJS — a dynamic import()
      // throws "dynamic import callback ... --experimental-vm-modules".
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { coarseTimestamp, revealTimestamp } = require('../vendor/core/voting/anon') as typeof import('../vendor/core/voting/anon');
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { effectiveEnd } = require('../vendor/core/governance/flow') as typeof import('../vendor/core/governance/flow');
      // Effective end includes a valid decision-close (5b/D).
      const end = await effectiveEnd(engineView(), parent);
      if ((data as { type?: string }).type === 'anon-reveal') {
        // Refuse to publish an early reveal — it would go out invalid.
        if (timestamp <= end) throw new Error('vote-open');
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
  const signature = await CryptoUtilsViem.signData({ ...objectToSign, cid } as never, ballotPrivateKey);
  const signed = { ...objectToSign, cid, signature } as SignedObject<T>;
  if (KNOWN_TYPES.has((data as { type?: string }).type ?? '')) {
    // Records still travelling the relay outbox are never in the
    // store; a chained version still validates against its parent's
    // outbox copy when one is passed in.
    const base = validationView();
    const view = extraObjects?.length ? {
      ...base,
      getByCid: async (cid: string) =>
        extraObjects.find((o) => o.cid === cid) ?? base.getByCid(cid),
      versions: async (t: string, id: string) => [
        ...(await base.versions(t, id)),
        ...extraObjects.filter((o) => o.data?.type === t && o.data?.id === id),
      ],
    } : base;
    const verdict = await withLocalWriteProjection(() => validateRecord(signed, view, { local: true }));
    if (!verdict.ok) throw new Error(verdict.reason ?? 'rejected');
  }
  return signed;
}

_bindStorage({
  put: (o) => storage.put(o as never) as Promise<unknown>,
  store: (o) => store(o),
  query: <T,>(type: string, filters: Record<string, unknown> = {}) =>
    storage.query<T>({ type } as never).then((rs) =>
      rs.filter((r) => {
        const d = (r.data ?? {}) as Record<string, unknown>;
        return Object.keys(filters).every((k) => d[k] === filters[k]);
      }) as SignedObject<T>[],
    ),
});
onSigchainLinkStored((l) => enqueuePush(l));

// Shared validation engine view — every node checks every record against
// the same rules (M2c). Created lazily so storage is always bound first.
let _view: ReplicaView | undefined;
export const engineView = () => (_view ??= makeEngineView(storage));

/** Validation view for locally-signed and ingested records — the
 *  overlay view, matching the app where hybridStorage validates against
 *  serverView: sealed parents only exist as projections. Deferred
 *  require (node-view imports this module). */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const validationView = (): ReplicaView =>
  (require('./node-view') as typeof import('./node-view')).nodeView();

/** M4b-6: relay route selection reads the discovery candidates. */
export function listCandidates(): PeerCandidate[] { return candidates; }

/** ADR 039/012: the phone is a relay hop and discovers desktops on the
 *  LAN — but only while the node is unlocked. Called from the pull tick
 *  and getStatus so lock/unlock transitions are picked up without a
 *  dedicated watcher. */
let lanRelayStarting: Promise<void> | null = null;
async function syncLanRelayState(): Promise<void> {
  await getDutyKey().catch(() => null);
  const s = netSigner();
  if (s) {
    if (!lanRelayStarting) {
      lanRelayStarting = (async () => {
        const relay = await import('./relay-server');
        const lan = await import('./lan');
        await relay.startRelay({
          identity: netSigner, authHeaders: peerAuthHeaders, ingest, delivered: propagateDelivery,
          sync: { page: serveSyncPage, receive: receiveSyncPush, peers: servePeers },
          networkIdentity: networkSigner,
          // Group invites: a join request for a link this phone made.
          invites: (body: unknown) => (require('./invites') as typeof import('./invites')).handleInviteRequest(body),
        });
        // ADR 084: Tor always on; it publishes the relay/sync server as this
        // device's onion service.
        void supportPublishes().then((publish) => torModule().startTor(publish)).catch(() => {});
        await lan.startLan({
          identity: netSigner,
          mergeCandidates: (c) => {
            if (c.origin === peer && !autoPeerDid) autoPeerDid = c.did;
            candidates = mergePeerCandidates(candidates, c);
          },
          persistCandidates: () => {
            void AsyncStorage.setItem(CANDIDATES_KEY, JSON.stringify(candidates)).catch(() => {});
          },
          adoptPeer: (origins, did, source) => adoptLinkPeerHosts(origins, did, source),
          unicastHosts: () => lanUnicastHosts(),
        });
      })().catch(() => {}).finally(() => { lanRelayStarting = null; });
    }
    await lanRelayStarting;
  } else if (lanRelayStarted()) {
    const relay = await import('./relay-server');
    const lan = await import('./lan');
    await Promise.all([relay.stopRelay(), lan.stopLan()]).catch(() => {});
  }
}
/** Routers commonly drop wireless→wired broadcast, so each announce tick
 *  also unicasts to UDP 43181 on the configured peer's host and every
 *  non-relayOnly candidate seen in the last 24 h (deduped, capped at 32). */
function lanUnicastHosts(): string[] {
  const hosts = new Set<string>();
  const add = (origin: string) => {
    try { hosts.add(new URL(origin).hostname); } catch { /* not an origin */ }
  };
  if (peer && !starterContacts.some(p => p.origin === peer) && !candidates.some(p => p.origin === peer && p.contact)) add(peer);
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  // Candidates in backoff are dead — unicasting to them just ARP-storms.
  for (const c of candidates) if (!c.relayOnly && !c.contact && !starterContacts.some(p => p.origin === c.origin) &&
      (c.failures ?? 0) < 3 && c.lastSeen >= cutoff) add(c.origin);
  return [...hosts].slice(0, 32);
}
function lanRelayStarted(): boolean {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const r = require('./relay-server') as typeof import('./relay-server');
    return r.relayRunning();
  } catch { return false; }
}

/** Test-only: the deduped unicast host list (JEST_WORKER_ID required). */
export function _lanUnicastHostsForTests(): string[] {
  if (!process.env.JEST_WORKER_ID) return [];
  return lanUnicastHosts();
}

/* -------- ADR 084: this phone serves sync, publishes and learns routes -------- */

/** One page of what this phone may serve to any authenticated peer: the
 *  same set it pushes (no private plaintext, no excluded types), minus
 *  records its own account purged. Receive order, like a desktop. */
export async function serveSyncPage(afterSeq: number, limit: number) {
  const page = await storage.listSince(afterSeq, limit);
  const purged = await purgedCids(validationView(), netSigner()?.accountId);
  const data = page.records
    .map((o, i) => ({ ...o, recvSeq: page.seqs[i] }))
    .filter((o) => canPushDirectly(o as SignedObject<unknown>) && !purged.has(o.cid));
  return {
    data, nextSeq: page.nextSeq, headSeq: await storage.headSeq(), storeId: await storage.storeId(),
    nodeTime: Date.now(), count: data.length,
  };
}

/** Records another device pushed here: verified, then ingested like a pull. */
export async function receiveSyncPush(objects: unknown[], source: string) {
  const rejected: string[] = [];
  const rejectedReasons: Record<string, string> = {};
  let stored = 0;
  for (const raw of objects) {
    const obj = raw as SignedObject<unknown>;
    if (!obj || typeof obj.cid !== 'string') { rejected.push('malformed'); continue; }
    const valid = await storage.verifyData(obj).catch(() => false);
    if (!valid) { rejected.push(obj.cid); rejectedReasons[obj.cid] = 'bad-signature'; continue; }
    const result = await ingest(obj, { source, inbound: true }).catch(() => 'rejected' as const);
    if (result === 'stored' || result === 'merged') { stored++; await noteOwnProfile(obj); }
    else if (result !== 'duplicate') { rejected.push(obj.cid); rejectedReasons[obj.cid] = result; }
  }
  if (stored) notify();
  return { stored, rejected, rejectedReasons };
}

/** Peer exchange: the candidates this phone knows, and itself by onion
 *  address under its account-free network key (ADR 085). */
export async function servePeers(_withContacts: boolean) {
  const me = (await networkSigner()).did;
  const out: Array<{ did: string; origin: string; lastSeen: number; relayOnly?: boolean }> = candidates
    .filter((p) => p.did && !p.relayOnly && !p.contact && p.did.toLowerCase() !== me)
    .map(({ did, origin, lastSeen }) => ({ did, origin, lastSeen }));
  const tor = await torModule().torStatus().catch(() => null);
  if (tor?.onion && (await supportPublishes())) out.unshift({ did: me, origin: tor.onion, lastSeen: Date.now() });
  return out;
}

/* ADR 085: the account-free network key. A plain key in no sigchain; it
 * signs everything this phone does over Tor, so its onion address says
 * nothing about whose phone it is. Created on first use. */
const NETWORK_KEY = 'demos.network.key.v1';
let networkKey: { privateKey: string; did: string } | null = null;
export async function networkSigner(): Promise<{ privateKey: string; did: string }> {
  if (networkKey) return networkKey;
  const saved = await AsyncStorage.getItem(NETWORK_KEY).catch(() => null);
  let privateKey: string;
  if (saved && /^0x[0-9a-f]{64}$/i.test(saved)) privateKey = saved;
  else {
    privateKey = generateDeviceKey().privateKey;
    await AsyncStorage.setItem(NETWORK_KEY, privateKey);
  }
  return networkKey = { privateKey, did: `did:ethr:${privateKeyToAccount(privateKey as `0x${string}`).address.toLowerCase()}` };
}

/** A name change made on another of this account's devices: the newest
 *  profile version becomes the name this phone shows ("Hello, ..."). */
async function noteOwnProfile(obj: SignedObject<unknown>): Promise<void> {
  const d = obj.data as { type?: string; id?: string } | undefined;
  const u = getUnlocked();
  if (d?.type !== 'profile' || !u || d.id !== u.accountId) return;
  const head = await validationView().head('profile', u.accountId).catch(() => undefined) as
    SignedObject<{ name?: unknown }> | undefined;
  const name = typeof head?.data?.name === 'string' ? head.data.name.trim() : '';
  if (name && name !== u.displayName) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    await (require('./account') as typeof import('./account')).cacheDisplayName(name).catch(() => {});
    notify();
  }
}

/** ADR 085: candidates whose share holds one of this account's groups. */
async function groupHolders(available: PeerCandidate[]): Promise<PeerCandidate[]> {
  const accountId = signer()?.accountId;
  if (!accountId || !available.length) return [];
  const memberships = (await storage.query({ type: 'membership' } as never).catch(() => [])) as SignedObject<any>[];
  const shares = new Set<number>();
  for (const m of memberships) {
    const d = m.data ?? {};
    if (d.accountId === accountId && d.status === 'joined' && typeof d.communityId === 'string' && d.communityId !== 'global') {
      shares.add(groupShare(d.communityId));
    }
  }
  if (!shares.size) return [];
  return available.filter(p => p.did && shares.has(shareIndex(p.did)));
}

/* -------- ADR 085: "Support the network" and its mobile-data choice -------- */
const SUPPORT_KEY = 'demos.network.support';
const SUPPORT_MOBILE_KEY = 'demos.network.supportMobile';

export interface NetworkSupport { support: boolean; mobileData: boolean }

export async function getNetworkSupport(): Promise<NetworkSupport> {
  const [s, m] = await Promise.all([
    AsyncStorage.getItem(SUPPORT_KEY).catch(() => null),
    AsyncStorage.getItem(SUPPORT_MOBILE_KEY).catch(() => null),
  ]);
  return { support: s !== 'false', mobileData: m !== 'false' };
}

export async function setNetworkSupport(next: Partial<NetworkSupport>): Promise<NetworkSupport> {
  if (next.support !== undefined) await AsyncStorage.setItem(SUPPORT_KEY, String(next.support));
  if (next.mobileData !== undefined) await AsyncStorage.setItem(SUPPORT_MOBILE_KEY, String(next.mobileData));
  await torModule().ensureTor(await supportPublishes()).catch(() => {});
  notify();
  return getNetworkSupport();
}

/** Whether this device is reachable for others right now. */
async function supportPublishes(): Promise<boolean> {
  const { support, mobileData } = await getNetworkSupport();
  return support && (mobileData || observePeerNetwork() !== 'cellular');
}

/** ADR 084: the text a person shares so another phone can reach this one. */
export function connectionLinkText(onion: string): string {
  return `Connect with me on demOS: demos-connect:${new URL(onion).hostname}`;
}

/** Add the device in someone's connection link as a sync contact (not the
 *  main peer). Accepts the shared message, the link, or a bare onion
 *  address. Returns the origin, or null when the text holds no address. */
export async function addConnectionLink(text: string): Promise<string | null> {
  await ready;
  const host = /([a-z2-7]{56})\.onion/i.exec(text)?.[1]?.toLowerCase();
  if (!host) return null;
  const origin = `http://${host}.onion`;
  const mine = await torModule().torStatus().catch(() => null);
  if (mine?.onion === origin) return null;
  candidates = mergePeerCandidates(candidates, { origin, did: '', source: 'configured', lastSeen: Date.now() });
  await AsyncStorage.setItem(CANDIDATES_KEY, JSON.stringify(candidates)).catch(() => {});
  startConfiguredSync();
  notify();
  return origin;
}

/** Test-only: the group-holder preference (JEST_WORKER_ID required). */
export function _groupHoldersForTests(available: PeerCandidate[]): Promise<PeerCandidate[]> {
  return process.env.JEST_WORKER_ID ? groupHolders(available) : Promise.resolve([]);
}

/** Test-only: queue a record for outbound delivery (JEST_WORKER_ID required). */
export async function _enqueuePushForTests(object: SignedObject<unknown>): Promise<void> {
  if (!process.env.JEST_WORKER_ID) return;
  pendingPush.set(object.cid, object);
}

/** Test-only: inject a discovery candidate (JEST_WORKER_ID required). */
export function _addCandidateForTests(p: PeerCandidate): void {
  if (!process.env.JEST_WORKER_ID) return;
  candidates = mergePeerCandidates(candidates, p);
}

export function _drainGpollDeferredForTests(): Promise<void> {
  return drainGpollDeferred();
}
export function _drainPassCountForTests(): number {
  return drainPassCount;
}
/** Test-only: the deferred gpoll-answer queue (JEST_WORKER_ID required). */
export async function _gpollDeferredForTests(): Promise<{ obj: SignedObject<unknown>; source?: string; attempts?: number }[]> {
  if (!process.env.JEST_WORKER_ID) return [];
  return gpollDeferredList();
}

/** Test-only: drop the in-memory queue copy so the next read re-loads
 *  the persisted doc — a module "reload" without jest.resetModules. */
export function _resetGpollDeferredForTests(): void {
  if (!process.env.JEST_WORKER_ID) return;
  gpollDeferred = null;
}

/** Test-only: the pull-retry counter for a cid (JEST_WORKER_ID required). */
export function _pullRetryCountForTests(cid: string): number {
  if (!process.env.JEST_WORKER_ID) return 0;
  return pullHistory.retries.get(cid) ?? 0;
}

/**
 * ADR 046: once a gpoll-answer is stored, delete every same-(poll, tag)
 * answer that is not the (seq, cid) winner — including the record just
 * stored when it loses. Best-effort: a failed delete leaves a stale
 * record, not an inconsistent store.
 */
async function pruneNonWinningAnswers(obj: SignedObject<unknown>) {
  try {
    const cids = await nonWinningAnswerCids(validationView(), obj as SignedObject<any>);
    for (const cid of cids) await storage.delete(cid).catch(() => {});
  } catch { /* best-effort */ }
}

/**
 * ADR 046: gpoll-answer ingest under the (pollId, tag) keyed lock — the
 * superseded check, ring verify, store and prune are one atomic unit,
 * so a burst of concurrent valid answers for one seat costs one verify
 * and leaves one record. The record id embeds the ballotKey, so the
 * merge path never applies (the dominated/stale check is kept for parity
 * with the desktop path).
 */
async function ingestGpollAnswer(
  obj: SignedObject<unknown>,
  opts?: { source?: string; inbound?: boolean },
): Promise<'stored' | 'duplicate' | 'stale' | 'unauthorized' | 'rejected'> {
  const existingEarly = await storage.get(obj.cid).catch(() => undefined);
  if (existingEarly) return 'duplicate';
  const verdict = await validateRecord(obj, validationView()).catch(() => undefined);
  // An anonymous answer has no author binding to fall back on: a thrown
  // validator must refuse (retryable), never store unverified.
  if (!verdict) return 'unauthorized';
  if (!verdict.ok) {
    if (verdict.reason === 'bad-ring-sig') {
      if (opts?.source) gpollVerifyBudget.noteFailure(opts.source);
      if (opts?.inbound) gpollInboundBudget.noteFailure('inbound:*');
    }
    return verdict.retry ? 'unauthorized' : 'rejected';
  }
  const existing = await storage.get(obj.cid).catch(() => undefined);
  if (existing) return 'duplicate';
  const d = obj.data as { type?: string; id?: string } | undefined;
  const versions = (await storage.query({ type: d?.type })).filter(
    (e) => (e.data as { id?: string } | undefined)?.id === d?.id,
  );
  for (const e of versions) {
    const rel = compareClocks(obj.vectorClock, e.vectorClock);
    const resolved =
      rel === 'equal'
        ? (obj.timestamp ?? 0) >= (e.timestamp ?? 0)
          ? 'dominates'
          : 'dominated'
        : rel;
    if (resolved === 'dominated') return 'stale';
  }
  await storage.put(obj);
  await pruneNonWinningAnswers(obj);
  return 'stored';
}

/** Port of the server facade's author-binding + CRDT ingest (M1b), now
 *  fronted by the shared validation engine for engine-known types (M2c). */
export async function ingest(
  obj: SignedObject<unknown>,
  opts?: { source?: string; inbound?: boolean },
): Promise<'stored' | 'duplicate' | 'stale' | 'merged' | 'unauthorized' | 'rejected' | 'peer-budget'> {
  const data = obj.data as
    | { type?: string; id?: string; authorId?: string; chainSeq?: number; accountId?: string }
    | undefined;

  // ADR 077 / 080: the published removal list and the global poll
  // restart. Terminal: never stored.
  if (removedReason(obj as SignedObject<any>) || isPreResetAnswer(obj)) return 'rejected';

  // M6d (ADR 024/043): refuse on ingest — this node never holds a record
  // whose fingerprint its own account purged. Terminal: 'rejected' marks
  // the cid seen, never retried. Other accounts' purges do not compel.
  if (obj.cid) {
    const accountId = netSigner()?.accountId;
    if (accountId && (await purgedCids(validationView(), accountId)).has(obj.cid)) {
      return 'rejected';
    }
  }

  if (data?.type === 'sigchain-link') {
    const valid = await CryptoUtilsViem.verifySignedObject(obj as never).catch(() => false);
    if (!valid) return 'unauthorized';
    const existing = await storage.get(obj.cid).catch(() => undefined);
    if (existing) return 'duplicate';
    await storage.put(obj);
    invalidateSigchainCache(data.accountId);
    return 'stored';
  }

  // Engine-known types: the shared rules judge them (signature,
  // authorship, versions, membership, eligibility, rate limits).
  const enforced = !!data?.type && KNOWN_TYPES.has(data.type);
  if (enforced) {
    // Same-cid re-delivery is a duplicate, not a verdict — skipping the
    // dedupe-first check let re-served checkpoint roots hit id-exists
    // against their own held copy and flood the retry loop.
    const existingEarly = await storage.get(obj.cid).catch(() => undefined);
    if (existingEarly) return 'duplicate';
    // ADR 046: a gpoll-answer costs a full ring verify and carries no
    // account to rate-limit — per-source failure budget instead. The
    // refusal is transient (never stored, never parked).
    if (data.type === 'gpoll-answer' && opts?.source &&
        !gpollVerifyBudget.allowed(opts.source)) {
      return 'peer-budget';
    }
    if (data.type === 'gpoll-answer' && opts?.inbound &&
        !gpollInboundBudget.allowed('inbound:*')) {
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
      return gpollAnswerLock.run(key, () => ingestGpollAnswer(obj, opts));
    }
    const verdict = await validateRecord(obj, validationView()).catch(() => undefined);
    // Fail closed: a thrown validator refuses the record (retryable, so a
    // later pull tries again) instead of storing it unverified.
    if (!verdict) return 'unauthorized';
    if (!verdict.ok) {
      if (data.type === 'gpoll-answer' && verdict.reason === 'bad-ring-sig') {
        if (opts?.source) gpollVerifyBudget.noteFailure(opts.source);
        if (opts?.inbound) gpollInboundBudget.noteFailure('inbound:*');
      }
      // Same line the desktop pull logs — without it a terminal refusal
      // is indistinguishable from a share skip in the field.
      console.warn(`[node] Engine rejected object: ${verdict.reason}`, data?.type, obj.cid);
      return verdict.retry ? 'unauthorized' : 'rejected';
    }
  }

  // Author binding (legacy types only — the engine covers enforced ones;
  // ballot-key records carry no authorId and would fail this check).
  const authorId = data?.authorId;
  if (!enforced && authorId && authorId.startsWith('did:demos:')) {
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
    const s = signer();
    const own = s && obj.publicKey?.toLowerCase() === s.publicKey.toLowerCase();
    if (!own) return 'unauthorized';
  }

  const existing = await storage.get(obj.cid).catch(() => undefined);
  if (existing) return 'duplicate';
  if (!data?.type || !data?.id) {
    await storage.put(obj);
    return 'stored';
  }

  const versions = (await storage.query({ type: data.type })).filter(
    (e) => (e.data as { id?: string } | undefined)?.id === data.id,
  );
  let concurrent: SignedObject<unknown> | undefined;
  for (const e of versions) {
    const rel = compareClocks(obj.vectorClock, e.vectorClock);
    const resolved =
      rel === 'equal'
        ? (obj.timestamp ?? 0) >= (e.timestamp ?? 0)
          ? 'dominates'
          : 'dominated'
        : rel;
    if (resolved === 'dominated') return 'stale';
    if (resolved === 'concurrent' && !concurrent) concurrent = e;
  }
  await storage.put(obj);
  maybeResetPullState(data);
  if (!concurrent) return 'stored';
  // M4b: ballot-key records never merge — every version is a fresh
  // signed statement and a merge would carry account authorship.
  if (ANON_TYPES.has(data.type)) return 'stored';

  const merged = mergeData(concurrent, obj) as { type: string; authorId: string };
  const s = signer();
  const a1 = (concurrent.data as { authorId?: string } | undefined)?.authorId;
  const a2 = (obj.data as { authorId?: string } | undefined)?.authorId;
  if (s?.accountId && a1 === s.accountId && a2 === s.accountId) {
    merged.authorId = s.accountId;
  } else if (s) {
    merged.authorId = s.did;
  }
  (merged as { mergeOf?: string[] }).mergeOf = [concurrent.cid, obj.cid];
  const mergedClock = mergeClocks(concurrent.vectorClock, obj.vectorClock);
  await store(merged, mergedClock, concurrent.cid);
  return 'merged';
}

function isLanPeer(origin: string): boolean {
  if (candidates.some((p) => p.origin === origin && (p.source === 'lan' || p.source === 'link'))) return true;
  try {
    const host = new URL(origin).hostname.toLowerCase().replace(/\.$/, '');
    if (host.startsWith('[')) return /^\[(?:::1\]|f[cd][0-9a-f]{2}:|fe[89ab][0-9a-f]:)/.test(host);
    return !host.includes('.') || host.endsWith('.local') ||
      /^(?:(?:10|127)\.\d+|192\.168|169\.254|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+$/.test(host);
  } catch { return false; }
}

let observedNetwork: PeerSyncNetwork = 'unknown';
let networkRevision = 0;
let pullNetworkRevision = 0;
function observePeerNetwork(): PeerSyncNetwork {
  const network = peerSyncNetwork();
  if (network !== observedNetwork) {
    observedNetwork = network;
    networkRevision++;
    altRouteOkAt = 0;
  }
  return network;
}

function peerRoutePaused(origin: string, network: PeerSyncNetwork): boolean {
  return network === 'offline' || (network === 'cellular' && isLanPeer(origin));
}

function beginPeerAttempt(origin: string): () => boolean {
  observePeerNetwork();
  const revision = networkRevision;
  const selection = peerSelectionRevision;
  return () => {
    const network = observePeerNetwork();
    return revision === networkRevision && selection === peerSelectionRevision &&
      !!netSigner() && !mobileDataBlocked() && !peerRoutePaused(origin, network);
  };
}

/** `expectDid`: a DHT-found peer must sign each page for this DID. */
async function pullPeer(origin: string, contact?: DiscoveryContact, expectDid?: string, active = () => true): Promise<boolean> {
  const history = pullHistory;
  const { seen, retries, skippedIds } = history;
  let pullCursor = pullCursors[origin]?.seq ?? 0;
  const startSeq = pullCursor;
  let storeReset = false;
  let peerStoreId = pullCursors[origin]?.storeId;
  await getDutyKey().catch(() => null);
  if (!netSigner()) {
    connectivity = 'locked';
    return false;
  }
  const discoverySigner = contact ? netSigner()?.did : undefined;
  const currentAttempt = beginPeerAttempt(origin);
  const canContinue = () => active() && currentAttempt();
  if (!canContinue()) return false;
  lastAttempt = new Date().toISOString();
  if (pushTarget(origin)) {
    try {
      await flushOutbound(origin, canContinue);
    } catch (error) {
      if (!canContinue()) return false;
      /* pull convergence covers it */
      pushError = error instanceof Error ? error.message : String(error);
    }
  }
  try {
    // Page forward by the peer's local RECEIVE sequence — a record it
    // stored late (relayed, coarse anonymous timestamp) still arrives
    // even though our cursor already passed its timestamp.
    const data: SignedObject<unknown>[] = [];
    // Resume from the staged backlog: the persisted cursor is floored
    // below what we owe the peer, but the fetch cursor only needs what
    // was never served. Same store, nothing rewound — reuse it.
    const stage = history.staged.get(origin);
    let fetchCursor = pullCursor;
    if (stage && stage.storeId === (peerStoreId ?? '') && stage.fetchedSeq >= pullCursor) {
      data.push(...stage.objects);
      fetchCursor = stage.fetchedSeq;
    }
    for (let page = 0; page < 20; page++) {
      const route = `${origin}/api/storage/sync`;
      const headers = await peerAuthHeaders(route);
      if (!canContinue()) return false;
      const pageUrl = `${route}?limit=500&afterSeq=${fetchCursor}`;
      const url = contact ? discoveryPageUrl(pageUrl) : pageUrl;
      const challenge = expectDid && !contact ? newChallenge() : undefined;
      const res = await fetchWithDeadline(url, {
        headers: challenge ? { ...headers, [RESPONSE_CHALLENGE_HEADER]: challenge } : headers,
        ...(contact || challenge ? { redirect: 'error' as const } : {}),
      }, 15_000);
      if (!res.ok) throw new Error(`Peer returned HTTP ${res.status}`);
      let json: any;
      if (challenge) {
        const text = await res.text();
        if (!(await verifySignedResponse(expectDid!, url, challenge, text, res.headers))) {
          throw new Error('Peer did not prove its discovered identity');
        }
        json = JSON.parse(text);
      } else json = await res.json();
      const body = contact ? await verifiedDiscoveryPage(contact, url, json) : json;
      if (!canContinue()) return false;
      if (!Array.isArray(body?.data)) throw new Error('Invalid peer sync response');
      // Store reset: new storeId, or a head behind our cursor — restart.
      if ((typeof body.storeId === 'string' && peerStoreId !== undefined &&
            body.storeId !== peerStoreId) ||
          (typeof body.headSeq === 'number' && body.headSeq < fetchCursor)) {
        data.length = 0;
        history.staged.delete(origin);
        pullCursor = 0;
        fetchCursor = 0;
        page = -1;
        storeReset = true;
        if (origin === peer) await enqueueBaseline();
        if (typeof body.storeId === 'string') peerStoreId = body.storeId;
        continue;
      }
      if (typeof body.storeId === 'string') peerStoreId = body.storeId;
      data.push(...body.data);
      if (typeof body.nextSeq === 'number') fetchCursor = Math.max(fetchCursor, body.nextSeq);
      if (typeof body.headSeq !== 'number' || fetchCursor >= body.headSeq) break;
    }
    if (contact && (!discoverySigner || netSigner()?.did !== discoverySigner || contact.expires <= Date.now())) {
      throw new Error('Discovery exchange is no longer current');
    }
    // Fresh records go before ones already being retried: a pass spends at
    // most EXPENSIVE_CAP validations, and refused records re-run every pass
    // for up to PULL_RETRY_MAX passes — first in line, they starved every
    // valid record behind them (lab 5d13: zero progress for minutes).
    // Retries still hold the cursor back, so nothing is skipped.
    const retrying = (o: any) => (retries.has(o?.cid) ? 1 : 0);
    const ordered = [...data].sort((a, b) =>
      retrying(a) - retrying(b)
        || ingestRank(a) - ingestRank(b)
        || (((a?.data as { seq?: number } | undefined)?.seq ?? 0)
          - ((b?.data as { seq?: number } | undefined)?.seq ?? 0)),
    );
    const s0 = signer();
    // M6d: don't even fetch into the store what this node purged — the
    // honored fingerprint set is computed once per pull (new purges land
    // through this very loop, so a mid-pull purge applies next round).
    const purged = await purgedCids(validationView(), s0?.accountId);
    // Lowest receive seq among records that failed transiently this
    // round — the persisted cursor must not advance past it, or a
    // record that failed before its dependencies arrived is never
    // re-served (the serve filter is seq > cursor). Same rule as the
    // desktop pull.
    let minRetrySeq = Infinity;
    // Running rewind floor for unlock/join resets (see resetPullState):
    // the lowest receive-seq of anything this peer served that we did
    // not store — retried or skipped. Persisted on the cursor entry.
    let minPendingSeq = pullCursors[origin]?.pendingSeq ?? Infinity;
    let pendingSeqMissing = false;
    const notePending = (obj: SignedObject<unknown>): void => {
      const s = (obj as { recvSeq?: number }).recvSeq;
      if (Number.isFinite(s)) minPendingSeq = Math.min(minPendingSeq, (s as number) - 1);
      else pendingSeqMissing = true;
    };
    let deferredDirty = false;
    const parked = new Set<string>();
    const retryOrDrop = (obj: SignedObject<unknown>): boolean => {
      notePending(obj);
      const n = (retries.get(obj.cid) ?? 0) + 1;
      if (n > PULL_RETRY_MAX) {
        seen.add(obj.cid);
        const id = (obj.data as { id?: unknown } | undefined)?.id;
        if (typeof id === 'string') skippedIds.add(id);
        return true;
      }
      retries.set(obj.cid, n);
      const s = (obj as { recvSeq?: number }).recvSeq;
      if (Number.isFinite(s)) minRetrySeq = Math.min(minRetrySeq, (s as number) - 1);
      return false;
    };
    let batchUsed = 0;
    let expensiveUsed = 0;
    const EXPENSIVE_CAP = 8;
    const passStart = Date.now();
    for (let at = 0; at < ordered.length; at++) {
      const obj = ordered[at];
      // Yield in bounded slices — a post-unlock replay can re-serve
      // thousands of records; one unbroken run starves the JS thread and
      // freezes the UI (measured >20 min at ~100% CPU pre-throttle).
      if (++batchUsed >= 24) { batchUsed = 0; await new Promise((r) => setTimeout(r, 0)); }
      if (!obj?.cid || seen.has(obj.cid)) continue;
      // Held fast-path: a re-served record we already store needs no
      // re-validation — the replay only pays full ingest for records
      // actually dropped or pending.
      if (await durable.has(obj.cid).catch(() => false)) {
        seen.add(obj.cid);
        continue;
      }
      // Cap expensive records per pass: a full-backlog pass was a
      // ~20min CPU storm (unlock replay on the phone — ANR). Eight a
      // pass drains over successive ticks and keeps the UI live; the
      // cursor floors at the first unprocessed record.
      if (expensiveUsed >= EXPENSIVE_CAP || Date.now() - passStart > 1500) {
        // Floor below EVERY record left unprocessed: ingest order is by
        // dependency rank, so later entries can carry lower receive seqs.
        for (let rest = at; rest < ordered.length; rest++) {
          const r = ordered[rest];
          if (!r?.cid || seen.has(r.cid)) continue;
          const s = (r as { recvSeq?: number }).recvSeq;
          if (Number.isFinite(s)) minRetrySeq = Math.min(minRetrySeq, (s as number) - 1);
        }
        break;
      }
      expensiveUsed++;
      if (purged.has(obj.cid) || removedReason(obj) || isPreResetAnswer(obj)) {
        seen.add(obj.cid);
        const id = (obj.data as { id?: unknown } | undefined)?.id;
        if (typeof id === 'string') skippedIds.add(id);
        continue;
      }
      const valid = await storage.verifyData(obj).catch(() => false);
      if (!valid) {
        if (retryOrDrop(obj)) continue;
        console.warn(`[node] Rejected unverifiable peer object ${obj.cid}`);
        continue;
      }
      // M3c minimal share (D31): same hold rule as the server pull —
      // own/member/spine records in full, foreign records on share only.
      // Must use validationView (envelope overlay): with the raw
      // engineView, communityIdOf can't see through private-envelopes,
      // so member-community records (e.g. anon-ballots) would fall
      // through to the share filter and be permanently skipped.
      if (s0 && (scopeParentSkipped(obj.data, skippedIds) ||
          !(await shouldHold(obj, validationView(), { did: s0.did, accountId: s0.accountId, shareDid: (await networkSigner()).did })))) {
        // An unresolved scope reference (parent envelope still sealed —
        // e.g. a community-key wrap served after the records it unlocks)
        // is not a final verdict: retry rather than permanently skip.
        if (await communityScopePending(validationView(), obj.data, skippedIds).catch(() => false)) {
          // Locked: member-community scopes cannot resolve until unlock,
          // and unlock's pull reset re-serves the pending floor — park
          // rather than re-validating them on every pass at full CPU.
          if (!getUnlocked()) {
            notePending(obj);
            seen.add(obj.cid);
            continue;
          }
          retryOrDrop(obj);
          continue;
        }
        notePending(obj);
        seen.add(obj.cid);
        const id = (obj.data as { id?: unknown } | undefined)?.id;
        if (typeof id === 'string') skippedIds.add(id);
        continue;
      }
      // Owner decision 2026-12-02: while not foregrounded, queue
      // gpoll-answers instead of paying their ring verify — the pull
      // cursor still advances (no re-download) and the foreground drain
      // catches up. Not marked seen: the queue IS the receipt. A full
      // queue floors the cursor instead (no retry-count cost) so the
      // peer re-serves once there is room.
      if ((obj.data as { type?: string } | undefined)?.type === 'gpoll-answer' && deferGpollVerify()) {
        if (await parkGpollAnswer(obj, origin,
            (s) => { minRetrySeq = Math.min(minRetrySeq, s); })) {
          deferredDirty = true;
          parked.add(obj.cid);
        }
        continue;
      }
      const result = await ingest(obj, { source: origin });
      if (result === 'stored' || result === 'merged') await noteOwnProfile(obj);
      if (obj?.data?.type === 'community-key') invalidateEnvelopeCache();
      if (result === 'rejected') {
        // A terminal-seeming refusal can still be an artifact of an
        // incomplete view mid-convergence (memberships, raced geneses,
        // derived electorates all move while pulls land). Bounded retry —
        // only after the budget is spent is the record truly skipped.
        if (retryOrDrop(obj)) {
          const id = (obj.data as { id?: unknown } | undefined)?.id;
          if (typeof id === 'string') skippedIds.add(id);
        }
      } else if (result === 'stored' || result === 'duplicate' || result === 'merged' || result === 'stale') {
        seen.add(obj.cid);
        // The peer just offered this record — a queued re-share of it
        // already did its job.
        void import('./forward-queue').then((m) => m.confirmForwarded(obj.cid)).catch(() => {});
      } else if (result === 'unauthorized' || result === 'peer-budget') {
        if ((obj.data as { type?: string } | undefined)?.type === 'gpoll-answer') {
          // Park, don't drop: a retryable refusal (missing ring key, a
          // spent verify budget) heals later in the drain — the R9 build
          // dropped these after 40 pulls and they never came back. The
          // refusal already happened, so the entry starts at attempts=1.
          if (await parkGpollAnswer(obj, origin,
              (s) => { minRetrySeq = Math.min(minRetrySeq, s); }, 1)) {
            deferredDirty = true;
            parked.add(obj.cid);
          }
        } else {
          // Transient — a missing sigchain link heals, a 'peer-budget'
          // refusal recovers inside the window: hold the cursor back so
          // the peer re-serves it on the next pull (bounded by
          // PULL_RETRY_MAX).
          retryOrDrop(obj);
        }
      }
    }
    // The staged backlog joins this pass's leftovers: retrying records and
    // whatever the budget break never reached. Next pass reuses them
    // instead of re-fetching the floored range; a reset or fresh process
    // (empty history) just re-fetches from the persisted floor, so nothing
    // is lost either way. Over 5000 objects the re-fetch is cheaper than
    // the memory — drop the stage and fall back to today's behaviour.
    if (history === pullHistory) {
      const keep = new Map<string, SignedObject<unknown>>();
      for (const obj of data) {
        if (!obj?.cid || seen.has(obj.cid) || parked.has(obj.cid)) continue;
        if (await durable.has(obj.cid).catch(() => false)) continue;
        keep.set(obj.cid, obj);
      }
      if (keep.size > 5000) history.staged.delete(origin);
      else history.staged.set(origin, { storeId: peerStoreId ?? '', fetchedSeq: fetchCursor, objects: [...keep.values()] });
    }
    pullCursor = Math.max(pullCursor, fetchCursor);
    if (minRetrySeq !== Infinity) pullCursor = Math.min(pullCursor, minRetrySeq);
    // A join reset during this pass wins: keep seq 0 so the next pull
    // re-serves the records this pass may have skipped pre-membership.
    pullCursors[origin] = {
      storeId: peerStoreId ?? '',
      seq: history !== pullHistory ? 0 : pullCursor,
      // pendingSeq is a monotonic floor: a skipped record sits behind
      // the cursor and is never re-served, so later passes can't see it
      // — keep the earliest position this peer has ever owed us. It
      // clears once a pass that started at or below the floor (or a
      // store reset that re-served everything) saw nothing pending.
      pendingSeq: pendingSeqMissing ? 0 : (minPendingSeq !== Infinity
        ? minPendingSeq
        : storeReset || startSeq <= (pullCursors[origin]?.pendingSeq ?? -1)
          ? undefined : pullCursors[origin]?.pendingSeq),
    };
    await AsyncStorage.setItem(CURSORS_KEY, JSON.stringify(pullCursors));
    if (deferredDirty) {
      await saveGpollDeferred(await gpollDeferredList());
      notify();
    }
    if (!contact && Date.now() - (peerExchanges.get(origin) ?? 0) >= 60_000) {
      try {
        const url = `${origin}/api/storage/peers`;
        const headers = await peerAuthHeaders(url);
        if (!canContinue()) return false;
        peerExchanges.set(origin, Date.now());
        const response = await fetchWithDeadline(url, { headers: { ...headers, 'x-demos-peer-contacts': '1' } }, 10_000);
        if (response.ok) {
          const peers = await response.json();
          if (!canContinue()) return false;
          if (Array.isArray(peers)) for (const p of peers.slice(0, 256)) {
            if (typeof p?.origin === 'string' && typeof p?.did === 'string')
              candidates = mergeExchangedCandidate(candidates, { origin: p.origin, did: p.did,
                lastSeen: typeof p.lastSeen === 'number' ? p.lastSeen : NaN,
                relayOnly: p.relayOnly === true, contact: p.contact === true ? true : undefined });
          }
          await AsyncStorage.setItem(CANDIDATES_KEY, JSON.stringify(candidates));
        }
      } catch { /* Older peers may not support exchange. */ }
    }
    if (!canContinue()) return false;
    if (!peer && starterContacts.some(p => p.origin === origin)) {
      await setPeerUrl(origin, 'auto');
      lastPeerChange = { at: Date.now(), from: null, to: origin };
    }
    starterContacts = recordCandidateAttempt(starterContacts, origin, true);
    // Connectivity and error describe the main peer; other candidates
    // only speak for themselves when no main peer is set (R17: a dead
    // candidate's failure left a healthy peer shown as unreachable).
    // While the main peer's route is paused (a home PC on mobile data),
    // another route that synced (Tor) speaks for connectivity too.
    const altRoute = !!peer && origin !== peer && peerRoutePaused(peer, observePeerNetwork());
    if (altRoute) altRouteOkAt = Date.now();
    const speaks = origin === peer || !peer || altRoute;
    if (speaks) { connectivity = 'connected'; lastError = pushError; }
    lastSync = new Date().toISOString();
    // ADR 046: the custody tick counts successful pulls since unlock —
    // a non-sole device may create its poll-key head only after one.
    noteSuccessfulPull();
    if (origin === peer) { peerPullFailures = 0; peerLastPullOkAt = Date.now(); }
    // Liveness for relay route selection (M4b-6): a peer we just pulled
    // from counts as a fresh candidate even if it never exchanged peers.
    // The merge is a liveness stamp, not provenance — a candidate learned
    // by link/lan keeps its source; 'exchange' only tags new entries.
    if (!contact) {
      candidates = recordCandidateAttempt(candidates, origin, true);
      candidates = mergePeerCandidates(candidates,
        { origin, did: '', source: candidates.find((p) => p.origin === origin)?.source ?? 'exchange',
          lastSeen: Date.now() });
      await AsyncStorage.setItem(CANDIDATES_KEY, JSON.stringify(candidates));
    }
    if (!contact) notify();
    return true;
  } catch (e) {
    if (!canContinue()) return false;
    if (origin === peer || !peer) {
      connectivity = 'unreachable-or-rejected';
      lastError = e instanceof Error ? e.message : String(e);
    }
    starterContacts = recordCandidateAttempt(starterContacts, origin, false);
    const after = recordCandidateAttempt(candidates, origin, false);
    if (after !== candidates) {
      candidates = after;
      await AsyncStorage.setItem(CANDIDATES_KEY, JSON.stringify(candidates)).catch(() => {});
    }
    if (origin === peer && canContinue()) {
      peerPullFailures++;
      await maybeDemoteAutoPeer(origin, canContinue);
    }
  }
  if (!contact) notify();
  return false;
}

/** A peer the phone adopted itself gets replaced when it keeps failing;
 *  a peer the user set is never demoted. The demoted origin stays a
 *  normal candidate with the backoff this failure just recorded. */
async function maybeDemoteAutoPeer(origin: string, canContinue: () => boolean): Promise<void> {
  if (origin !== peer) return;
  // Only 'user' is protected. A peer stored before the source key
  // existed has no marker and counts as adopted — the phone may replace
  // what it chose itself.
  const source = await AsyncStorage.getItem(PEER_SOURCE_KEY);
  if (source === 'user' || origin !== peer || !canContinue()) return;
  if (peerPullFailures < AUTO_PEER_MAX_FAILURES) return;
  if (peerLastPullOkAt !== 0 && Date.now() - peerLastPullOkAt < AUTO_PEER_STALE_MS) return;
  const now = Date.now();
  const preferredDid = autoPeerDid;
  const live = candidates
    .filter((p) => !p.relayOnly && p.origin !== origin &&
      p.did !== netSigner()?.did && attemptDue(p) &&
      p.lastSeen >= now - AUTO_PEER_SEEN_MS && !peerRoutePaused(p.origin, observedNetwork))
    .sort((a, b) => Number(b.source === 'lan' && !!preferredDid && b.did === preferredDid) -
      Number(a.source === 'lan' && !!preferredDid && a.did === preferredDid))
    .map((p) => p.origin);
  await setPeerUrl(null);
  const adopted = await adoptSyncPeer(live);
  lastPeerChange = { at: now, from: origin, to: adopted };
}

let nodeTickSub: { remove(): void } | null = null;

/** expo-modules-core throws under Jest without the RN bridge — resolve
 *  lazily so suites that don't mock it keep working. */
function expoModulesCore(): typeof import('expo-modules-core') | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const modules = require('expo-modules-core') as typeof import('expo-modules-core');
    return typeof modules?.requireOptionalNativeModule === 'function' ? modules : null;
  } catch { return null; }
}

/** DemosNodeService emits `onNodeTick` every 15 s while it runs — RN
 *  suspends JS timers while backgrounded/locked, so each tick drives the
 *  same work the timers do. Every callee is in-flight-guarded, so a
 *  timer run still in flight simply coalesces with the tick. */
function ensureNodeTick(): void {
  if (nodeTickSub) return;
  const emc = expoModulesCore();
  const native = emc?.requireOptionalNativeModule<Record<string, unknown>>('DemosBackgroundSync');
  if (!emc || !native) return;
  nodeTickSub = (new emc.EventEmitter(native as never) as unknown as {
    addListener(e: string, f: () => void): { remove(): void };
  }).addListener('onNodeTick', () => { void onNodeTick(); });
}

const serviceTickFns = new Set<() => void | Promise<void>>();
/** Modules that want the background service's 15 s tick (e.g. the update
 *  scheduler) register here; errors are swallowed. Returns unregister. */
export function onServiceTick(fn: () => void | Promise<void>): () => void {
  serviceTickFns.add(fn);
  return () => { serviceTickFns.delete(fn); };
}

async function onNodeTick(): Promise<void> {
  // Sweep first: a fetch that hung into device-lock never aborts on its
  // own (JS timers are suspended), and an unsettled pull wedges `pulling`.
  abortExpiredFetches();
  for (const fn of serviceTickFns) { void Promise.resolve().then(fn).catch(() => {}); }
  void pullOnce();
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    (require('./voting-duty') as typeof import('./voting-duty'))
      .runVotingDuty().catch(() => {});
  } catch { /* duty module unavailable */ }
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    void (require('./relay-server') as typeof import('./relay-server')).flushRelayPoolNow();
  } catch { /* relay module unavailable */ }
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const fq = require('./forward-queue') as typeof import('./forward-queue');
    const { validateRecord } = require('../vendor/core/records/engine') as typeof import('../vendor/core/records/engine');
    const { relayRetryMs } = require('./relay') as typeof import('./relay');
    void fq.drainForwardQueue({
      validate: (r) => validateRecord(r, validationView(), { skipRateLimit: true, local: true }).catch(() => null),
      send: sendViaOnion,
      retryMs: relayRetryMs,
    }).catch(() => {});
  } catch { /* forward queue unavailable */ }
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    void (require('./lan') as typeof import('./lan')).announceNow();
  } catch { /* lan module unavailable */ }
}

/** Test-only: fire one service tick (JEST_WORKER_ID required). */
export function _nodeTickForTests(): Promise<void> {
  if (!process.env.JEST_WORKER_ID) return Promise.resolve();
  return onNodeTick();
}

async function pullOnce(): Promise<void> {
  ensureNodeTick();
  ensureAppStateDrain();
  void syncLanRelayState();
  const network = observePeerNetwork();
  // Metered-network gate: skip the round entirely — no peer failure
  // counters, candidate backoff, demotion or retry state may move.
  if (mobileDataBlocked()) {
    discoveryPeer = null;
    connectivity = 'mobile-data-off';
    notify();
    return;
  }
  const activeRoute = peer ?? discoveryPeer;
  if (activeRoute && peerRoutePaused(activeRoute, network)) {
    discoveryPeer = null;
    connectivity = !netSigner() ? 'locked' : network === 'offline' ? 'offline'
      : Date.now() - altRouteOkAt < ALT_ROUTE_FRESH_MS ? 'connected' : 'waiting-for-wifi';
    lastError = null;
    notify();
  } else if (connectivity === 'offline' || connectivity === 'waiting-for-wifi') {
    connectivity = 'waiting';
    notify();
  }
  if (network === 'offline') return;
  if (pulling) {
    // A tick that sees LAN return queues a pass behind the old one.
    // Concurrent callers share that pass through the same pulling guard.
    return network === 'lan' && pullNetworkRevision !== networkRevision
      ? pulling.then(pullOnce) : pulling;
  }
  const revision = pullNetworkRevision = networkRevision;
  pulling = Promise.resolve().then(async () => {
    // Foregrounded: catch up on gpoll-answers deferred while backgrounded
    // before pulling more (no-op while deferring).
    await drainGpollDeferred().catch(() => {});
    // 7-day staleness prune, same TTL the selection filter uses.
    const alive = candidates.filter(p => p.lastSeen >= Date.now() - 7 * 24 * 60 * 60 * 1000);
    if (alive.length !== candidates.length) {
      candidates = alive;
      void AsyncStorage.setItem(CANDIDATES_KEY, JSON.stringify(candidates)).catch(() => {});
    }
    // relayOnly candidates (relay-capable phones, ADR 039) have no sync
    // surface — never pulled, pushed or adopted. Dead candidates back
    // off via attemptDue instead of stalling every cycle.
    const currentNetwork = observePeerNetwork();
    const exchangeCutoff = Date.now() - EXCHANGE_HINT_MAX_AGE;
    const learnedOrigins = new Set(alive.map(p => p.origin));
    const available = [...alive, ...starterContacts.filter(p => !learnedOrigins.has(p.origin))].filter(p => !p.relayOnly &&
      !peerRoutePaused(p.origin, currentNetwork) &&
      (p.source !== 'exchange' || p.lastSeen >= exchangeCutoff) &&
      p.origin !== peer && p.did !== netSigner()?.did && attemptDue(p));
    // ADR 085: one of the three is a device whose share holds one of this
    // account's groups (its network DID says which), when one is known;
    // the rest rotate through everyone as before.
    const holders = await groupHolders(available);
    const holder = holders.length ? holders[offset % holders.length].origin : null;
    const rotated = available.filter(p => p.origin !== holder);
    const selected = [
      ...(holder ? [holder] : []),
      ...(rotated.length ? Array.from({ length: Math.min(holder ? 2 : 3, rotated.length) }, (_, i) =>
        rotated[(offset + i) % rotated.length].origin) : []),
    ];
    offset += selected.length;
    discoveryPeer = null;
    let pulled = false;
    const proveAs = new Map(available.filter(p => p.source === 'dht' && p.did).map(p => [p.origin, p.did]));
    for (const origin of new Set([...(peer ? [peer] : []), ...selected])) {
      observePeerNetwork();
      if (networkRevision !== revision) break;
      if (await pullPeer(origin, undefined, origin === peer ? undefined : proveAs.get(origin))) pulled = true;
    }
    if (await walkDht(revision, pulled, currentNetwork)) pulled = true;
    const selection = peerSelectionRevision;
    const canDiscover = (allowCellular = false) => {
      const state = observePeerNetwork();
      return !peer && selection === peerSelectionRevision && revision === networkRevision &&
        state !== 'offline' && (allowCellular || state !== 'cellular') && !mobileDataBlocked();
    };
    if (!pulled && rendezvousAvailable() && canDiscover(true) && Date.now() - lastRendezvousLookup >= 10_000) {
      const did = netSigner()?.did;
      if (did) {
        const preference = rendezvousRevision;
        const active = () => rendezvousAvailable() && preference === rendezvousRevision &&
          canDiscover(true) && netSigner()?.did === did;
        lastRendezvousLookup = Date.now();
        lastAttempt = new Date().toISOString();
        const seeds = (await lookupRendezvous(rendezvous, active, (url, init) => fetchWithDeadline(url, init, 2_000)))
          .filter(contact => contact.did !== did);
        if (active() && seeds.length) {
          pulled = await walkDht(revision, false, observePeerNetwork(), {
            seeds, active, allowCellular: true,
            accept: origin => rendezvous.acceptsPeer(origin) && !rendezvous.services.includes(origin),
          });
        }
        if (active() && !pulled) {
          connectivity = 'unreachable-or-rejected';
          lastError = 'No authenticated rendezvous peer';
        }
      } else {
        connectivity = 'locked';
      }
      notify();
    }
    if (!pulled && labDiscoveryServices.length && canDiscover()) {
      if (!netSigner()) {
        connectivity = 'locked';
      } else {
        lastAttempt = new Date().toISOString();
        const contacts = await lookupDiscoveryContacts(labDiscoveryServices, url =>
          fetchWithDeadline(url, { redirect: 'error' }, 2_000));
        for (const contact of contacts) {
          if (!canDiscover()) break;
          if (contact.did !== netSigner()?.did && await pullPeer(contact.origin, contact)) {
            if (!canDiscover()) return;
            discoveryPeer = contact.origin;
            if (dhtOriginAllowed(contact.origin)) {
              await walkDht(revision, true, observePeerNetwork(), {
                seeds: [{ origin: contact.origin, did: contact.did }],
                accept: origin => labDiscoveryOrigin(origin) === origin,
                excludeOrigin: contact.origin,
              });
            }
            break;
          }
        }
        if (!discoveryPeer && canDiscover()) {
          connectivity = 'unreachable-or-rejected';
          lastError = 'No authenticated discovery route';
        }
      }
      notify();
    }
    // ADR 084/085: keep Tor running, publishing the onion service only while
    // this device supports the network (and, on mobile data, if allowed).
    await torModule().ensureTor(await supportPublishes()).catch(() => {});
    // Group invites: re-send join requests the inviting device hasn't answered.
    // Work other modules registered to run after each pass (group invites).
    for (const hook of passHooks) await hook().catch(() => {});
  }).finally(() => { pulling = null; });
  return pulling;
}

/** Starter-free discovery: an iterative FIND_NODE walk from every hint
 *  the phone holds (starters, LAN, link, earlier DHT finds), or from a
 *  verified lab registry peer. Only nodes that answer with a valid proof
 *  become candidates, and the phone only
 *  reports Connected after one of them signs a sync page. Runs only while
 *  the phone has no main peer (it is a fallback, never a second route
 *  next to a peer it already has). True when a found node was pulled. */
interface DhtScope {
  seeds: DhtContact[];
  accept: OriginPolicy;
  active?: () => boolean;
  allowCellular?: boolean;
  excludeOrigin?: string;
}

async function walkDht(revision: number, pulled: boolean, network: PeerSyncNetwork, scope?: DhtScope): Promise<boolean> {
  const me = netSigner();
  if (!me || networkRevision !== revision || (network === 'cellular' && !scope?.allowCellular) || mobileDataBlocked()) return false;
  if (peer) return false;
  const learned = new Set(candidates.map(p => p.origin));
  const exchangeCutoff = Date.now() - EXCHANGE_HINT_MAX_AGE;
  const seeds = scope?.seeds ?? [...candidates, ...starterContacts.filter(p => !learned.has(p.origin))]
    .filter(p => !p.relayOnly && p.did !== me.did && attemptDue(p) && !peerRoutePaused(p.origin, network) &&
      (p.source !== 'exchange' || p.lastSeen >= exchangeCutoff))
    .map(p => ({ origin: p.origin, ...(p.did ? { did: p.did } : {}) }));
  const seedKey = seeds.map(p => p.origin).sort().join(',');
  if (!seeds.length || (pulled && seedKey === dhtSeedKey && Date.now() - dhtLookupAt < 60_000)) return false;
  dhtLookupAt = Date.now();
  dhtSeedKey = seedKey;
  // While another route already works, learning nodes is background work
  // and must not hold up the round.
  if (pulled) {
    if (!dhtWalking) dhtWalking = lookupDht(me.did, seeds, scope).then(() => {}, () => {}).finally(() => { dhtWalking = null; notify(); });
    return false;
  }
  const found = await lookupDht(me.did, seeds, scope);
  for (const r of found) {
    if (networkRevision !== revision || scope?.active?.() === false) break;
    if (r.origin !== peer && await pullPeer(r.origin, undefined, r.did, scope?.active)) return true;
  }
  notify();
  return false;
}

/** One iterative walk toward our own DID; authenticated nodes become
 *  'dht' candidates. The phone offers no record of its own. */
async function lookupDht(self: string, seeds: DhtContact[], scope?: DhtScope): Promise<DhtNodeRecord[]> {
  const accept = scope?.accept ?? dhtOriginAllowed;
  const result = await iterativeFindNode({
    self, target: self, seeds,
    query: contact => scope?.active?.() === false ? Promise.resolve(null) : queryFindNode({
      contact, target: self, authHeaders: peerAuthHeaders,
      accept,
      fetch: (url, init) => fetchWithDeadline(url, init, 3_000),
    }).catch(() => null),
  });
  if (scope?.active?.() === false) return [];
  dhtStatus = { lastLookup: new Date().toISOString(), queried: result.queried, authenticated: result.authenticated.length };
  const found = result.authenticated.filter(r => r.did !== self && r.origin !== scope?.excludeOrigin);
  for (const r of found) {
    candidates = mergePeerCandidates(candidates, { origin: r.origin, did: r.did, source: 'dht', lastSeen: Date.now() });
  }
  if (found.length) await AsyncStorage.setItem(CANDIDATES_KEY, JSON.stringify(candidates)).catch(() => {});
  return found;
}

export async function synchronize(): Promise<void> {
  await ready;
  await pullOnce();
}

export async function getRendezvousSettings() {
  await ready;
  return { enabled: rendezvousEnabled, available: rendezvous.services.length > 0 };
}

export async function setRendezvousEnabled(enabled: boolean) {
  await ready;
  if (enabled === rendezvousEnabled) return;
  await AsyncStorage.setItem(RENDEZVOUS_PREF_KEY, enabled ? '1' : '0');
  rendezvousEnabled = enabled;
  rendezvousRevision++;
  lastRendezvousLookup = 0;
  if (rendezvous.services.length) startConfiguredSync();
  notify();
}

/** ADR 012: a finished add-phone link carries the desktop's LAN hosts —
 *  merge them as candidates and, only when no peer is configured, adopt
 *  the first that answers a peer-authenticated pull probe. A peer the
 *  user already set is never overridden. Entries may be bare host:port
 *  hosts (link URIs) or full http(s) origins (backup peer hints). */
export async function adoptLinkPeerHosts(hosts: string[], did = '', source: PeerSource = 'link'): Promise<string | null> {
  const origins = hosts
    .map((h) => peerOrigin(h) ?? peerOrigin(`http://${h}`))
    .filter((o): o is string => o !== null);
  for (const origin of origins) {
    candidates = mergePeerCandidates(candidates,
      { origin, did, source, lastSeen: Date.now() });
  }
  if (origins.length) await AsyncStorage.setItem(CANDIDATES_KEY, JSON.stringify(candidates));
  return adoptSyncPeer(origins);
}

async function adoptSyncPeer(origins: string[]): Promise<string | null> {
  if (peer || (await AsyncStorage.getItem(PEER_KEY))) return null;
  for (const origin of origins) {
    try {
      const canContinue = beginPeerAttempt(origin);
      if (!canContinue()) continue;
      const url = `${origin}/api/storage/sync`;
      const headers = await peerAuthHeaders(url);
      if (peer || !canContinue()) continue;
      const res = await fetchWithDeadline(`${url}?limit=1&afterSeq=0`, { headers }, 3_000);
      if (peer || !res.ok || !canContinue()) continue;
      await setPeerUrl(origin, 'auto');
      lastPeerChange = { at: Date.now(), from: null, to: origin };
      return origin;
    } catch { /* unreachable — try the next host */ }
  }
  return null;
}
setLinkPeerAdopter(adoptLinkPeerHosts);
setRestorePeerAdopter((origins) => adoptLinkPeerHosts(origins, '', 'bootstrap'));
setBackupPeerProvider(() => ({ peer, candidates: listCandidates() }));

export async function setPeerUrl(url: string | null, source: 'user' | 'auto' = 'user') {
  peerSelectionRevision++;
  altRouteOkAt = 0;
  peer = url ? url.replace(/\/+$/, '') : null;
  discoveryPeer = null;
  autoPeerDid = source === 'auto' ? candidates.find((p) => p.origin === peer)?.did ?? '' : '';
  if (url) {
    await AsyncStorage.setItem(PEER_KEY, url);
    await AsyncStorage.setItem(PEER_SOURCE_KEY, source);
  } else {
    await AsyncStorage.removeItem(PEER_KEY);
    await AsyncStorage.removeItem(PEER_SOURCE_KEY);
  }
  peerPullFailures = 0;
  peerLastPullOkAt = 0;
  connectivity = peer || candidates.length || starterContacts.length || labDiscoveryServices.length || rendezvousAvailable() ? 'waiting' : 'not-configured';
  if (peer) await enqueueBaseline();
  startConfiguredSync();
  notify();
}

function startConfiguredSync() {
  if (timer) clearInterval(timer);
  timer = null;
  if (dutyTimer) { clearInterval(dutyTimer); dutyTimer = null; }
  // ADR 084: the loop always runs. It publishes this device's onion route
  // and picks up routes other devices push here, so a phone with no peer
  // configured still joins the network.
  {
    void pullOnce();
    timer = setInterval(pullOnce, SYNC_INTERVAL);
    if (!peer && !candidates.length && !starterContacts.length) return;
    // M4b-6: anonymous-voting duty on its own interval next to the pull
    // loop — a no-op while the device stays locked. Deferred require
    // keeps the voting modules (and their write.ts dependency) out of
    // the node.ts import graph; import() is unsupported under Hermes.
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const m = require('./voting-duty') as typeof import('./voting-duty');
      dutyTimer = m.startVotingDuty(VOTE_DUTY_MS);
    } catch (e) {
      console.warn('[node] voting duty failed to start:', e);
    }
  }
}

export async function getStatus(): Promise<NodeStatus> {
  void syncLanRelayState();
  const count = (await storage.query({} as never)).length;
  const s = signer();
  return {
    did: s?.did ?? null,
    persistent: true,
    recordCount: count,
    peer,
    ...(discoveryPeer ? { discoveryPeer } : {}),
    connectivity: peer || candidates.length || starterContacts.length || labDiscoveryServices.length || rendezvousAvailable() ||
      (rendezvous.services.length && candidates.some(p => p.source === 'dht')) ? connectivity : 'not-configured',
    lastAttempt,
    lastSync,
    error: lastError,
    // Only never-attempted entries count — a parked entry (attempts>0)
    // is waiting on keys/budget, not "catching up" on background backlog.
    gpollCatchingUp: (await gpollDeferredList()).filter((e) => !(e.attempts)).length,
    dataRevision,
    // A peer stored before the source key existed counts as adopted —
    // the same rule maybeDemoteAutoPeer applies.
    peerSource: peer ? ((await AsyncStorage.getItem(PEER_SOURCE_KEY)) === 'user' ? 'user' : 'auto') : null,
    peerFailures: peer ? peerPullFailures : 0,
    lastPeerChange,
    dht: dhtStatus,
    tor: await torModule().torStatus().then((t) => t && {
      bootstrap: t.bootstrap, onion: t.onion, running: t.running, error: t.error,
    }).catch(() => null),
  };
}

export function getDataRevision(): number {
  return dataRevision;
}

export function onStatusChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export async function writeTestNote(): Promise<SignedObject<unknown>> {
  const st = await getAccountStatus();
  return store({
    type: 'node-note',
    id: `note-${Date.now()}`,
    authorId: st.accountId,
    text: 'Developer test record',
    at: new Date().toISOString(),
  });
}

export const _storage = storage;

/* -------- M4b-6: anonymous-vote API for the M5 screens (node-level) --------
   Deferred require — voting-duty statically imports this module. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const duty = () => require('./voting-duty') as typeof import('./voting-duty');

export async function requestAnonVote(
  kind: 'poll' | 'election', id: string,
  choice: { selections?: string[]; ranking?: string[] },
) {
  return duty().requestAnonVote(kind, id, choice);
}

export async function withdrawAnonVote(kind: 'poll' | 'election', id: string) {
  return duty().withdrawAnonVote(kind, id);
}

export async function getAnonVoteStatus(kind: 'poll' | 'election', id: string) {
  return duty().getAnonVoteStatus(kind, id);
}
