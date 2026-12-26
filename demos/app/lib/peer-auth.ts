/**
 * Peer handshake-lite for node-to-node sync.
 *
 * A syncing node proves its identity by signing
 *   `demos-peer-auth:<did>:<timestamp>:<origin><path>`
 * with its node key (the same persisted identity used for merge records).
 * The serving node recovers the signer, requires the recovered address to
 * match the claimed `did:ethr:<address>` DID, and requires a fresh
 * timestamp (±60s) to blunt replay.
 *
 * Sync is DISABLED unless the deployment explicitly trusts peers:
 * DEMOS_TRUSTED_PEERS (comma-separated DIDs, case-insensitive) is the
 * allowlist; the legacy DEMOS_PEER_ALLOWLIST is honored as an alias.
 * Empty allowlist = every request is rejected with 403, because a valid
 * self-signed handshake proves possession of a key, not membership in a
 * trusted federation — without an allowlist any generated wallet could
 * pull the raw store (profiles, tokens, identity documents).
 *
 * ADR 035: DEMOS_OPEN_PEER_SYNC=1 opens the allowlist gate only. Any
 * peer presenting a *valid signed* handshake may sync; `trusted` in the
 * result says whether the DID is allowlisted — callers use it to keep
 * private-community records off the open path. The signature and
 * freshness checks remain: unsigned or stale requests are 401s. Binding
 * blocks cross-origin/path replay; a bounded cache rejects same-target replay.
 */

import { createHash } from 'node:crypto';
import { recoverMessageAddress } from 'viem';
import { PEER_AUTH_MESSAGE } from '../../lib/core/records/peer-auth';

const HEADER_DID = 'x-demos-node-did';
const HEADER_TS = 'x-demos-node-timestamp';
const HEADER_SIG = 'x-demos-node-signature';
const MAX_SKEW_MS = 60_000;
const MAX_REPLAY_ENTRIES = 16_384;
const seenEnvelopes = new Map<string, number>();
let nextReplayPrune = 0;

// Configured peers need not have a known DID before their first pull.
// Bind to the canonical request origin + pathname instead (no query), with
// no legacy fallback. All alpha nodes must upgrade together. Proxies must
// preserve the external request URL; forwarded headers are not trusted here.
export { PEER_AUTH_MESSAGE };

/** Trusted peer DIDs (DEMOS_TRUSTED_PEERS, plus the legacy
    DEMOS_PEER_ALLOWLIST for existing deployments). */
/** ADR 035 open mode: any validly-signed peer may sync public content. */
export function openPeerSync(): boolean {
  return process.env.DEMOS_OPEN_PEER_SYNC === '1';
}

export function peerAllowlist(): string[] {
  const raw = [process.env.DEMOS_TRUSTED_PEERS, process.env.DEMOS_PEER_ALLOWLIST]
    .filter(Boolean)
    .join(',');
  return raw
    .split(',')
    .map(k => k.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Verify the peer-auth headers on an incoming sync request.
 * Returns { ok: true, did } when acceptable, or { ok: false, status, error }.
 * When no allowlist is configured the endpoint is disabled outright.
 */
export async function verifyPeerAuth(
  request: Request
): Promise<{ ok: true; did: string | null; trusted: boolean } | { ok: false; status: number; error: string }> {
  const allowlist = peerAllowlist();
  if (allowlist.length === 0 && !openPeerSync()) {
    // Closed federation: no trusted peers configured, so no peer traffic.
    return { ok: false, status: 403, error: 'Peer sync is disabled (no trusted peers configured)' };
  }

  const did = request.headers.get(HEADER_DID);
  const tsRaw = request.headers.get(HEADER_TS);
  const sig = request.headers.get(HEADER_SIG);

  if (!did || !tsRaw || !sig) {
    return { ok: false, status: 401, error: 'Peer authentication required' };
  }

  const ts = Number(tsRaw);
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > MAX_SKEW_MS) {
    return { ok: false, status: 401, error: 'Stale or invalid peer timestamp' };
  }

  let recovered: string;
  let message: string;
  try {
    const { externalUrl } = await import('./network/external-url');
    message = PEER_AUTH_MESSAGE(did, ts, externalUrl(request).toString());
    recovered = await recoverMessageAddress({
      message,
      signature: sig as `0x${string}`,
    });
  } catch {
    return { ok: false, status: 401, error: 'Invalid peer signature' };
  }

  const expectedDid = `did:ethr:${recovered.toLowerCase()}`;
  if (did.toLowerCase() !== expectedDid) {
    return { ok: false, status: 401, error: 'Peer signature does not match claimed DID' };
  }

  const trusted = allowlist.includes(did.toLowerCase());
  if (!trusted && !openPeerSync()) {
    return { ok: false, status: 403, error: 'Peer not in allowlist' };
  }

  const now = Date.now();
  const expiresAt = ts + MAX_SKEW_MS;
  if (now > expiresAt) {
    return { ok: false, status: 401, error: 'Stale or invalid peer timestamp' };
  }
  if (now >= nextReplayPrune) {
    for (const [key, expiry] of seenEnvelopes) {
      if (expiry < now) seenEnvelopes.delete(key);
    }
    nextReplayPrune = now + 1_000;
  }
  const key = createHash('sha256').update(message).update('\0').update(sig.toLowerCase()).digest('hex');
  if (seenEnvelopes.has(key)) {
    return { ok: false, status: 401, error: 'Peer authentication has already been used' };
  }
  if (seenEnvelopes.size >= MAX_REPLAY_ENTRIES) {
    return { ok: false, status: 503, error: 'Peer authentication replay cache is full' };
  }
  seenEnvelopes.set(key, expiresAt);

  return { ok: true, did, trusted };
}

export const peerAuthHeaders = { HEADER_DID, HEADER_TS, HEADER_SIG };
