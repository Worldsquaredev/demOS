/**
 * M4b-6: mobile port of demos/app/lib/relay/client.ts — relay hop
 * discovery + route selection for the anonymous-vote outbox. Eligible
 * hops are discovery candidates with a /api/relay/key whose advertised
 * public key PROVES the did (address(pubkey) === did's address); keys
 * are cached after verification.
 *
 * Mobile has no process.env: timings are module constants with test
 * setters (same defaults as the app's DEMOS_* env vars).
 */
import { listCandidates } from './node';
import { pubKeyToAddress } from '../vendor/core/records/sealed';
import type { RelayHop, OnionMsg } from '../vendor/core/relay/onion';
import { fetchWithDeadline, MobileDataOffError, type NodeResponse } from './deadlines';

export const RELAY_HOPS = 2;

let RELAY_RETRY_MS = 20 * 60_000;
/** Only candidates seen within this window count as live relays. */
let RELAY_FRESH_MS = 15 * 60_000;
/** relayOnly (phone) candidates have no sync surface keeping lastSeen
 *  warm — only a fresh announce (<= 2 min) makes them eligible. */
const RELAY_ONLY_FRESH_MS = 120_000;
const KEY_CACHE_TTL = 3600_000;

export const relayRetryMs = () => RELAY_RETRY_MS;
export const relayFreshMs = () => RELAY_FRESH_MS;

/** Test-only overrides (JEST_WORKER_ID required) — mirrors the app's
 *  DEMOS_RELAY_RETRY_MS / DEMOS_RELAY_FRESH_MS env knobs. */
export function setRelayTimingsForTests(p: { retryMs?: number; freshMs?: number }): void {
  if (!process.env.JEST_WORKER_ID) return;
  if (p.retryMs !== undefined) RELAY_RETRY_MS = p.retryMs;
  if (p.freshMs !== undefined) RELAY_FRESH_MS = p.freshMs;
}

/** Verified relay keys per origin (module cache — keys are public and
 *  bound to the did by the address check). Entries expire after 1 h. */
const keyCache = new Map<string, { did: string; publicKey: string; at: number }>();

/** Fetch and verify a candidate's relay key. Returns the hop on a
 *  verified address↔did match, else null. */
export async function relayKeyFor(origin: string): Promise<{ did: string; publicKey: string } | null> {
  const cached = keyCache.get(origin);
  if (cached && Date.now() - cached.at < KEY_CACHE_TTL) return cached;
  try {
    const res = await fetchWithTimeout(`${origin}/api/relay/key`, {}, 5000);
    if (!res.ok) return null;
    const body = await res.json();
    if (typeof body?.did !== 'string' || typeof body?.publicKey !== 'string') return null;
    if (body.did.toLowerCase() !== `did:ethr:${pubKeyToAddress(body.publicKey)}`) return null;
    const hop = { did: body.did, publicKey: body.publicKey };
    keyCache.set(origin, { ...hop, at: Date.now() });
    return hop;
  } catch (e) {
    if (e instanceof MobileDataOffError) throw e;
    return null;
  }
}

export function clearRelayKeyCache(): void { keyCache.clear(); }

/** Hermes lacks AbortSignal.timeout — abort manually AND let the
 *  native tick sweep deadlines a suspended timer cannot reach. */
const fetchWithTimeout = (url: string, init: RequestInit, timeoutMs: number): Promise<NodeResponse> =>
  fetchWithDeadline(url, init, timeoutMs);

/**
 * Uniformly choose `n` distinct eligible hops (default 2), excluding
 * this node's own did. Null when fewer than n are reachable, or when
 * no non-relayOnly hop is eligible: the final hop must own a sync
 * surface — a relay-only node has none, so a record delivered there
 * would never reach the network.
 */
export async function pickRoute(
  selfDid: string | undefined, n = RELAY_HOPS, excludeDids?: Iterable<string>,
  boundDids?: (deviceDid: string) => Promise<Iterable<string> | undefined>,
): Promise<RelayHop[] | null> {
  // Candidates may not have learned a peer's did yet — the verified
  // /api/relay/key response supplies it: address(publicKey) === did
  // makes the response self-authenticating. Liveness: only peers whose
  // discovery heartbeat is fresh are eligible.
  const now = Date.now();
  const freshAfter = now - relayFreshMs();
  const relayOnlyAfter = now - RELAY_ONLY_FRESH_MS;
  const ownDevices = new Set(
    [...(excludeDids ?? [])].map((d) => d.toLowerCase()));
  const candidates = listCandidates()
    .filter((p) => p.origin &&
      p.lastSeen >= (p.relayOnly ? relayOnlyAfter : freshAfter));
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const ownNetwork = await (require('./node') as typeof import('./node')).networkSigner()
    .then((s) => s.did.toLowerCase()).catch(() => null);
  const eligible = new Map<string, RelayHop & { relayOnly?: boolean }>(); // did → hop (distinct relays)
  for (const p of candidates) {
    const key = await relayKeyFor(p.origin);
    if (!key) continue;
    // A candidate that DOES know the did must match it; a did-less
    // candidate adopts the verified one.
    if (p.did && key.did.toLowerCase() !== p.did.toLowerCase()) {
      // ADR 076: a locked hop answers with its bound DUTY did.
      const bound = boundDids ? await boundDids(p.did).catch(() => undefined) : undefined;
      if (!bound || ![...bound].some((d) => d.toLowerCase() === key.did.toLowerCase())) continue;
    }
    if (selfDid && key.did.toLowerCase() === selfDid.toLowerCase()) continue;
    // Nor through this phone's own onion address (its network key).
    if (ownNetwork && key.did.toLowerCase() === ownNetwork) continue;
    // Never hop through another device of the same account.
    if (ownDevices.has(key.did.toLowerCase())) continue;
    if (!eligible.has(key.did)) eligible.set(key.did, { ...key, origin: p.origin, relayOnly: p.relayOnly === true });
  }
  const all = [...eligible.values()];
  // ADR 085: one device answers as its device key on the LAN and as its
  // account-free network key over Tor, so "distinct dids" across both
  // kinds of address could pick the same device twice (lab, 2026-12-19:
  // a phone chosen as both hops, then asked to forward to its own onion
  // address). A route uses one kind of address only, Tor first; within
  // one kind each device has one identity.
  const viable = (hs: typeof all) => hs.length >= n && hs.some((h) => h.relayOnly !== true);
  const onion = all.filter((h) => isOnionOrigin(h.origin));
  const local = all.filter((h) => !isOnionOrigin(h.origin));
  const hops = viable(onion) ? onion : viable(local) ? local : [];
  const finals = hops.filter((h) => h.relayOnly !== true);
  if (hops.length < n || finals.length === 0) return null;
  // The final hop ingests the delivered record — on a relay-only node
  // nothing pulls it onward, so it can only be a non-final hop. Pick
  // it uniformly among the non-relayOnly, then the first n-1 uniformly
  // without replacement (Fisher–Yates).
  const strip = (h: (typeof hops)[number]): RelayHop =>
    ({ did: h.did, publicKey: h.publicKey, origin: h.origin });
  const final = finals[Math.floor(Math.random() * finals.length)];
  const rest = hops.filter((h) => h !== final);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return [...rest.slice(0, n - 1).map(strip), strip(final)];
}

const isOnionOrigin = (origin: string): boolean => {
  try { return /\.onion$/i.test(new URL(origin).hostname); } catch { return false; }
};

/** POST one onion message to a hop. `ok` on a 2xx response; `status`
 *  lets the caller tell a retryable refusal (429/5xx/unreachable) from
 *  a permanent one (most 4xx — the same answer will come back every
 *  time, so the entry is dead). */
export async function postOnion(
  origin: string, msg: OnionMsg, headers: Record<string, string>,
): Promise<{ ok: boolean; status?: number }> {
  try {
    const res = await fetchWithTimeout(`${origin}/api/relay/onion`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(msg),
    }, 10_000);
    return { ok: res.ok, status: res.status };
  } catch (e) {
    // The caller decides what "not attempted" means — the gate is not a
    // delivery failure and must not advance retry state.
    if (e instanceof MobileDataOffError) throw e;
    return { ok: false };
  }
}

export { nonRetryableOnionStatus } from './relay-verdict';
