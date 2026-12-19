/**
 * Shared half of the peer handshake (demos/app/lib/peer-auth.ts): the
 * signed message format and signature verification, platform-free. The
 * sender signs `demos-peer-auth:<did>:<ts>:<origin><pathname>` of the
 * request URL; the receiver reconstructs the same target from the Host
 * header and path. Freshness (±60 s) blunts cross-time replay.
 */
import { recoverMessageAddress } from 'viem';

export const HEADER_DID = 'x-demos-node-did';
export const HEADER_TS = 'x-demos-node-timestamp';
export const HEADER_SIG = 'x-demos-node-signature';
const MAX_SKEW_MS = 60_000;

export const PEER_AUTH_MESSAGE = (did: string, ts: number, targetUrl: string) => {
  const target = new URL(targetUrl);
  return `demos-peer-auth:${did}:${ts}:${target.origin}${target.pathname}`;
};

/**
 * Verify a peer-auth signature for `targetUrl` (the reconstructed
 * `http://<host><path>` the sender signed). Returns the recovered
 * lowercase DID on success, null on any failure — never throws.
 */
export async function verifyPeerSignature(
  did: string, ts: number, signature: string, targetUrl: string, now = Date.now(),
): Promise<string | null> {
  if (!did || !Number.isFinite(ts) || Math.abs(now - ts) > MAX_SKEW_MS ||
      typeof signature !== 'string') return null;
  try {
    const recovered = await recoverMessageAddress({
      message: PEER_AUTH_MESSAGE(did, ts, targetUrl),
      signature: signature as `0x${string}`,
    });
    return `did:ethr:${recovered.toLowerCase()}`;
  } catch { return null; }
}
