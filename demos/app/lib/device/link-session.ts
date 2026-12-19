/**
 * Device-linking session state — one session at a time, lives on
 * globalThis (route bundles each load their own module copy).
 * Sessions expire after 5 minutes or on completion.
 */
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import { base64UrlEncode, newLinkSecret, buildLinkUri, comparisonCode } from '../../../lib/core/identity';
import type { LinkMode } from '../../../lib/core/identity';

const EXPIRY_MS = 5 * 60 * 1000;
const LAN_PORT = Number(process.env.DEMOS_LAN_PORT || 43180);

export interface LinkSession {
  id: string;
  mode: LinkMode;
  secret: string;
  createdAt: number;
  state: 'waiting' | 'pending' | 'done' | 'expired';
  /** join-from-phone only: the new desktop key material + PIN, wiped on
   * completion. Never leaves this process. */
  pendingDevice?: { privateKey: string; address: string };
  pendingPin?: string;
  /** add-phone only: the phone's pending request */
  request?: { deviceAddress: string; label: string; platform: string; nonce: string; at: number };
  /** join-from-phone: bundle delivered by the phone */
  complete?: { links: unknown[]; profile: unknown; displayName: string };
  /** add-phone: bundle prepared on approve for the phone to collect */
  bundle?: { links: unknown[]; profile: unknown; displayName: string };
}

const G = globalThis as unknown as { __demosLinkSession?: LinkSession | null };

export function getSession(): LinkSession | null {
  const s = G.__demosLinkSession;
  if (!s) return null;
  if (s.state !== 'done' && Date.now() - s.createdAt > EXPIRY_MS) {
    s.state = 'expired';
  }
  return s;
}

export function startSession(mode: LinkMode, extra?: Partial<LinkSession>): LinkSession {
  const existing = getSession();
  if (existing && existing.state !== 'expired' && existing.state !== 'done') {
    throw new Error('session-in-progress');
  }
  const session: LinkSession = {
    id: base64UrlEncode(randomBytes(12)),
    mode,
    secret: newLinkSecret(),
    createdAt: Date.now(),
    state: 'waiting',
    ...extra,
  };
  G.__demosLinkSession = session;
  return session;
}

export function endSession() {
  G.__demosLinkSession = null;
}

/** LAN hosts the phone can reach. DEMOS_LINK_HOSTS_OVERRIDE is a
 *  dev-only escape (emulator uses 10.0.2.2) — never document as a
 *  production setting. */
export function lanHosts(): string[] {
  const override = process.env.DEMOS_LINK_HOSTS_OVERRIDE;
  if (override) return override.split(',').slice(0, 3);
  const out: string[] = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    if (/loopback|internal/i.test(name)) continue;
    for (const a of addrs ?? []) {
      if (a.family === 'IPv4' && !a.internal) out.push(`${a.address}:${LAN_PORT}`);
      if (out.length >= 3) return out;
    }
  }
  return out;
}

export function sessionUri(session: LinkSession, desktopAddress: string, accountId: string) {
  return buildLinkUri({
    mode: session.mode,
    secret: session.secret,
    hosts: lanHosts(),
    desktopAddress,
    accountId,
  });
}

export { comparisonCode };
