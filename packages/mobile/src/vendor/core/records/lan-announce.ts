/**
 * ADR 012/039: signed LAN announcements shared by the desktop UDP
 * broadcaster and the Android LanSocket. A node proves its node DID by
 * signing `demos-peer-auth:lan:<did>:<ts>:<httpPort>:<nonce>` with its
 * node key; `roles` extends the signed message with `:<role-list>` so a
 * relay-only device can declare itself without being adoptable as a
 * sync peer. No platform APIs — callers supply the socket.
 */
import { recoverMessageAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { randomBytes, bytesToHex } from '@noble/hashes/utils';

export const LAN_DISCOVERY_PORT = 43181;
/** Phones advertise relay capability on this port (Android RelayServer). */
export const PHONE_RELAY_PORT = 43183;
/** Freshness window for a LAN announcement signature (ms). */
export const LAN_ANNOUNCE_SKEW_MS = 60_000;

export type LanRole = 'relay';
export interface LanAnnouncement {
  did: string;
  httpPort: number;
  nonce: string;
  ts: number;
  roles?: LanRole[];
  signature: string;
}

// Domain-separated peer-auth envelope binds ALL routing fields, not just
// the DID. The relay-role suffix is inside the signature so it cannot be
// stripped or added after the fact.
export const lanAnnounceMessage = (a: Omit<LanAnnouncement, 'signature'>): string => {
  const base = `demos-peer-auth:lan:${a.did}:${a.ts}:${a.httpPort}:${a.nonce}`;
  return a.roles?.length ? `${base}:${[...a.roles].sort().join(',')}` : base;
};

export async function signAnnouncement(
  privateKey: `0x${string}`, httpPort: number, roles?: LanRole[],
): Promise<LanAnnouncement> {
  const account = privateKeyToAccount(privateKey);
  const a: Omit<LanAnnouncement, 'signature'> = {
    did: `did:ethr:${account.address.toLowerCase()}`, httpPort,
    nonce: bytesToHex(randomBytes(16)), ts: Date.now(),
    ...(roles?.length ? { roles } : {}),
  };
  return { ...a, signature: await account.signMessage({ message: lanAnnounceMessage(a) }) };
}

/** Both signed forms verify: with roles present the `:relay` suffix is
 *  part of the message; without them the legacy unsigned-role string. */
export async function verifyAnnouncement(a: LanAnnouncement, now = Date.now()): Promise<boolean> {
  if (!a || typeof a.did !== 'string' || !Number.isInteger(a.httpPort) ||
      a.httpPort < 1 || a.httpPort > 65535 ||
      typeof a.nonce !== 'string' || !/^[a-f0-9]{32}$/.test(a.nonce) ||
      !Number.isFinite(a.ts) || Math.abs(now - a.ts) > LAN_ANNOUNCE_SKEW_MS) return false;
  if (a.roles !== undefined &&
      (!Array.isArray(a.roles) || a.roles.some((r) => r !== 'relay'))) return false;
  try {
    const address = await recoverMessageAddress({
      message: lanAnnounceMessage(a), signature: a.signature as `0x${string}`,
    });
    return a.did.toLowerCase() === `did:ethr:${address.toLowerCase()}`;
  } catch { return false; }
}
