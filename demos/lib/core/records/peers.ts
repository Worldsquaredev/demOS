/** Transport hints, never an authorization or trust decision. No platform APIs. */
import { elapsedSince } from '../time';
import ENTRY_NODES from './entry-nodes.json';
export type PeerSource = 'lan' | 'exchange' | 'bootstrap' | 'link' | 'configured' | 'dht';
export interface PeerCandidate {
  origin: string;
  did: string;
  lastSeen: number;
  source: PeerSource;
  lastAttempt?: number;
  failures?: number;
  /** Forward only through peer-authenticated contact exchange. */
  contact?: true;
  /** ADR 039: a LAN-announced node that only relays (phone hotspot) — it
   *  may forward onion traffic but is never adopted as a sync peer or
   *  contacted by the pull/push loops. A later announce without roles
   *  clears the flag. */
  relayOnly?: boolean;
}
export function peerOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
        url.pathname !== '/' || url.search || url.hash) return null;
    return url.origin;
  } catch { return null; }
}
export function contactOrigin(value: string): string | null {
  const origin = peerOrigin(value);
  return origin?.startsWith('https://') ? origin : null;
}

/**
 * ADR 085: the starting points every release build knows. Devices that
 * support the network pass their onion addresses along (peer exchange,
 * under account-free network keys); at release, `release-kit.mjs
 * entry-nodes` writes the ones reachable most often into entry-nodes.json.
 * A fresh install contacts a few until one answers, then learns the rest
 * from the network. Connection hints only, never members or trusted peers.
 */
export const SHIPPED_ENTRY_NODES: readonly string[] = (ENTRY_NODES as string[]).filter((o) => starterOrigin(o) === o);

/** A starter is an HTTPS origin or a Tor onion origin (http inside Tor). */
export function starterOrigin(value: string): string | null {
  const https = contactOrigin(value);
  if (https) return https;
  const origin = peerOrigin(value);
  return origin && /^http:\/\/[a-z2-7]{56}\.onion$/.test(origin) ? origin : null;
}

/**
 * The starter list a build uses. A configured value always wins, and an
 * empty string turns the shipped entry nodes off (labs and tests must, so
 * lab data never reaches the real network, ADR 077). With nothing
 * configured, only production builds use the shipped entry nodes.
 */
export function starterConfig(configured: string | undefined, production: boolean): string {
  if (configured !== undefined) return configured;
  return production ? SHIPPED_ENTRY_NODES.join(',') : '';
}

/** Build-provided first contacts are connection hints, not members or learned peers. */
export function withStarterContacts(existing: PeerCandidate[], configured?: string, now = Date.now()): PeerCandidate[] {
  const seen = new Set(existing.map(p => p.origin));
  const starters: PeerCandidate[] = [];
  for (const entry of (configured ?? '').split(',')) {
    const origin = starterOrigin(entry.trim());
    if (!origin || seen.has(origin)) continue;
    seen.add(origin);
    starters.push({ origin, did: '', source: 'bootstrap', lastSeen: now });
    if (starters.length === 16) break;
  }
  return [...existing, ...starters];
}
/** Candidates learned by peer exchange with no lastSeen in the payload get
 *  this stale timestamp: inside the 7-day pull TTL (still contacted) but
 *  outside the 15-min relay freshness window (never a relay hop until a
 *  direct contact proves liveness). */
export const EXCHANGE_STALE_MS = 20 * 60_000;
/** Peer-exchange merge: a remote peer list is hearsay — it can only ADD
 *  unknown origins/dids, never modify an entry direct contact already
 *  knows (source, relayOnly, failures are all preserved). Entries that
 *  are themselves hearsay (source 'exchange') do take a fresher
 *  reported lastSeen — without it an exchange hint could never be
 *  refreshed and would age past the pull window for good. New
 *  entries keep the payload's lastSeen (capped at now) or the stale
 *  placeholder above; relayOnly carries through for them. */
export function mergeExchangedCandidate(
  existing: PeerCandidate[],
  incoming: { origin: string; did: string; lastSeen?: number; relayOnly?: boolean; contact?: true },
  now = Date.now(),
): PeerCandidate[] {
  const origin = incoming.contact ? contactOrigin(incoming.origin) : peerOrigin(incoming.origin);
  if (!origin || (incoming.did && !/^did:ethr:0x[0-9a-f]{40}$/i.test(incoming.did))) return existing;
  if (incoming.contact && (!incoming.did || incoming.relayOnly)) return existing;
  const did = incoming.did.toLowerCase();
  const index = existing.findIndex(p => (did && p.did.toLowerCase() === did) || p.origin === origin);
  if (index >= 0) {
    const p = existing[index];
    if (p.source !== 'exchange' || !Number.isFinite(incoming.lastSeen)) return existing;
    const fresh = Math.min(now, incoming.lastSeen as number);
    if (fresh <= p.lastSeen) return existing;
    const result = [...existing];
    result[index] = { ...p, lastSeen: fresh };
    return result;
  }
  const lastSeen = Number.isFinite(incoming.lastSeen)
    ? Math.min(now, incoming.lastSeen as number)
    : now - EXCHANGE_STALE_MS;
  const next: PeerCandidate = { origin, did, lastSeen, source: 'exchange' };
  if (incoming.contact) next.contact = true;
  if (incoming.relayOnly === true) next.relayOnly = true;
  return [...existing, next].slice(-256);
}
export function mergePeerCandidates(existing: PeerCandidate[], incoming: PeerCandidate): PeerCandidate[] {
  const origin = peerOrigin(incoming.origin);
  if (!origin || (incoming.did && !/^did:ethr:0x[0-9a-f]{40}$/i.test(incoming.did))) return existing;
  const did = incoming.did.toLowerCase();
  const index = existing.findIndex(p => (did && p.did.toLowerCase() === did) || p.origin === origin);
  const result = [...existing];
  const previous = index < 0 ? undefined : result[index];
  const next = { ...previous, ...incoming, origin, did: did || previous?.did || '' };
  // Explicit carry: an announce WITHOUT roles clears a stale relayOnly.
  if (incoming.relayOnly === true) next.relayOnly = true; else delete next.relayOnly;
  // A fresh signed announce proves liveness — clear any backoff.
  if (incoming.source === 'lan') { delete next.failures; delete next.lastAttempt; }
  if (index < 0) result.push(next); else result[index] = next;
  return result.filter((p, i) => i === index ||
    (p.origin !== next.origin && (!next.did || p.did.toLowerCase() !== next.did)))
    .concat(index < 0 ? [next] : []).slice(-256);
}

export const MAX_ATTEMPT_BACKOFF_MS = 15 * 60_000;
/** Discovered candidates back off after 3 consecutive failures:
 *  60 s, doubling, capped at 15 min. */
export function attemptDue(p: PeerCandidate, now = Date.now()): boolean {
  const f = p.failures ?? 0;
  if (f < 3 || !p.lastAttempt) return true;
  return elapsedSince(now, p.lastAttempt) >= Math.min(60_000 * 2 ** (f - 3), MAX_ATTEMPT_BACKOFF_MS);
}
export function recordCandidateAttempt(
  list: PeerCandidate[], origin: string, success: boolean, now = Date.now(),
): PeerCandidate[] {
  if (!list.some(p => p.origin === origin)) return list;
  return list.map(p => p.origin !== origin ? p : success
    ? { ...p, failures: 0, lastAttempt: now, lastSeen: now }
    : { ...p, failures: (p.failures ?? 0) + 1, lastAttempt: now });
}
