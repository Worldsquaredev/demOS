/**
 * M4b-4 voter side: relay hop discovery + route selection.
 * Eligible hops are discovery candidates with a /api/relay/key whose
 * advertised public key PROVES the did (address(pubkey) === did's
 * address) — keys are cached after verification.
 */
import { listCandidates } from '../network/discovery';
import { pubKeyToAddress } from '../../../lib/core/records/sealed';
import type { RelayHop, OnionMsg } from '../../../lib/core/relay/onion';

export const RELAY_HOPS = 2;
export const relayRetryMs = () =>
  Number(process.env.DEMOS_RELAY_RETRY_MS || 20 * 60_000);
/** Only candidates seen within this window count as live relays. */
export const relayFreshMs = () =>
  Number(process.env.DEMOS_RELAY_FRESH_MS || 15 * 60_000);
/** relayOnly (phone) candidates fade fast — no persistent sync surface
 *  keeps their lastSeen warm, so only a very fresh announce counts. */
export const RELAY_ONLY_FRESH_MS = 120_000;
const KEY_CACHE_TTL = 3600_000;

/** Verified relay keys per origin (module cache — keys are public and
 *  bound to the did by the address check). Entries expire after 1 h. */
const keyCache = new Map<string, { did: string; publicKey: string; at: number }>();

/** Fetch and verify a candidate's relay key. Returns the hop on a
 *  verified address↔did match, else null. */
export async function relayKeyFor(origin: string): Promise<{ did: string; publicKey: string } | null> {
  const cached = keyCache.get(origin);
  if (cached && Date.now() - cached.at < KEY_CACHE_TTL) return cached;
  try {
    const res = await fetch(`${origin}/api/relay/key`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const body = await res.json();
    if (typeof body?.did !== 'string' || typeof body?.publicKey !== 'string') return null;
    if (body.did.toLowerCase() !== `did:ethr:${pubKeyToAddress(body.publicKey)}`) return null;
    const hop = { did: body.did, publicKey: body.publicKey };
    keyCache.set(origin, { ...hop, at: Date.now() });
    return hop;
  } catch {
    return null;
  }
}

export function clearRelayKeyCache(): void { keyCache.clear(); }

/**
 * Uniformly choose `n` distinct eligible hops (default 2), excluding
 * this node's own did. Null when fewer than n are reachable, or when
 * no non-relayOnly hop is eligible: the final hop must own a sync
 * surface — a relay-only node has none, so a record delivered there
 * would never reach the network.
 */
const isOnionOrigin = (origin: string): boolean => {
  try { return /\.onion$/i.test(new URL(origin).hostname); } catch { return false; }
};

export async function pickRoute(
  selfDid: string | undefined, n = RELAY_HOPS, excludeDids?: Iterable<string>,
  boundDids?: (deviceDid: string) => Promise<Iterable<string> | undefined>,
): Promise<RelayHop[] | null> {
  // Candidates may not have learned a peer's did yet (bootstrap seeds
  // carry none) — the verified /api/relay/key response supplies it:
  // address(publicKey) === did makes the response self-authenticating.
  // Liveness: only peers whose discovery heartbeat is fresh are
  // eligible — the pull loop's recordAttempt keeps reachable peers so.
  const now = Date.now();
  const freshAfter = now - relayFreshMs();
  const relayOnlyAfter = now - RELAY_ONLY_FRESH_MS;
  const ownDevices = new Set(
    [...(excludeDids ?? [])].map((d) => d.toLowerCase()));
  const candidates = listCandidates()
    .filter((p) => p.origin &&
      p.lastSeen >= (p.relayOnly ? relayOnlyAfter : freshAfter));
  const ownNetwork = (await import('../network/network-key')).networkSigner().did.toLowerCase();
  const eligible = new Map<string, RelayHop & { relayOnly?: boolean }>(); // did → hop (distinct relays)
  for (const p of candidates) {
    const key = await relayKeyFor(p.origin);
    if (!key) continue;
    // A candidate that DOES know the did must match it; a did-less
    // candidate adopts the verified one.
    // A candidate that DOES know the did must match it; a did-less
    // candidate adopts the verified one. ADR 076: a locked hop answers
    // with its DUTY did — accept it when the candidate's did is that
    // device's bound duty did (duty-key record, checked by boundDids).
    if (p.did && key.did.toLowerCase() !== p.did.toLowerCase()) {
      const bound = boundDids ? await boundDids(p.did).catch(() => undefined) : undefined;
      if (!bound || ![...bound].some((d) => d.toLowerCase() === key.did.toLowerCase())) continue;
    }
    if (selfDid && key.did.toLowerCase() === selfDid.toLowerCase()) continue;
    // Nor through this node's own onion address (its network key).
    if (key.did.toLowerCase() === ownNetwork) continue;
    // Never route through another device of the same account — the vote
    // would leave and return to one owner, defeating unlinkability.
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

/** POST one onion message to a hop. `ok` on a 2xx response; `status`
 *  lets the caller tell a retryable refusal (429/5xx/unreachable) from
 *  a permanent one (most 4xx — the same answer will come back every
 *  time, so the entry is dead). */
export async function postOnion(
  origin: string, msg: OnionMsg, headers: Record<string, string>,
): Promise<{ ok: boolean; status?: number }> {
  try {
    const res = await fetch(`${origin}/api/relay/onion`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(msg),
      signal: AbortSignal.timeout(10_000),
    });
    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false };
  }
}

/** 4xx that will never change for the same payload — drop the item.
 *  401/408/425/429 stay retryable (clock skew, rate limits drain). */
export const nonRetryableOnionStatus = (status?: number): boolean =>
  status !== undefined && status >= 400 && status < 500 &&
  ![401, 408, 425, 429].includes(status);
