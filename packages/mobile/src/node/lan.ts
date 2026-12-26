/**
 * ADR 012 + 039: LAN discovery on the phone. The native LanSocket binds
 * UDP 43181 (same port as desktop discovery.ts); verified datagrams
 * become PeerCandidates (roles ['relay'] → relayOnly — never adopted as
 * a sync peer) and, when no peer is configured, a non-relay announce is
 * adopted via the same authenticated probe the link flow uses. While
 * unlocked the phone announces itself every 30 s as a relay on 43183.
 */
import { EventEmitter, requireOptionalNativeModule } from 'expo-modules-core';
import {
  PHONE_RELAY_PORT, signAnnouncement, verifyAnnouncement,
  type LanAnnouncement,
} from '../vendor/core/records/lan-announce';
import { mergePeerCandidates, type PeerCandidate } from '../vendor/core/records/peers';
import { mobileDataBlocked, peerSyncNetwork } from './deadlines';

type NativeModule = {
  startLan(): Promise<boolean>;
  stopLan(): Promise<void>;
  lanRunning(): Promise<boolean>;
  sendLanBroadcast(text: string): Promise<void>;
  sendLanUnicast(host: string, text: string): Promise<void>;
};
const native = requireOptionalNativeModule<NativeModule>('DemosBackgroundSync');

export interface LanDeps {
  /** Unlocked device identity; null while locked (LAN stays off). */
  identity(): { privateKey: string; did: string } | null;
  mergeCandidates(c: PeerCandidate): void;
  persistCandidates(): void;
  /** The link-flow peer adopter: probes authenticated sync, 3 s timeout,
   *  never replaces a user-set peer. */
  adoptPeer(origins: string[], did: string, source: 'lan'): Promise<string | null>;
  /** Hosts to unicast announcements at (configured peer + recent
   *  non-relay candidates, deduped) — broadcast alone does not cross
   *  wireless→wired on many routers. */
  unicastHosts(): string[];
}

const ANNOUNCE_MS = 30_000;
const REPLAY_WINDOW = 60_000;
const replays = new Map<string, number>();
export const _lanReset = () => replays.clear();

let d: LanDeps | null = null;
let sub: { remove(): void } | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let running = false;
export const lanRunning = () => running;

/** One inbound datagram: verify, replay-guard, merge, maybe adopt. */
export async function handleLanDatagram(
  text: string, address: string, deps: LanDeps,
): Promise<void> {
  let a: LanAnnouncement;
  try { a = JSON.parse(text); } catch { return; }
  if (!a || typeof a !== 'object') return;
  if (a.did === deps.identity()?.did) return;
  if (!(await verifyAnnouncement(a))) return;
  for (const [k, t] of replays) if (t < Date.now() - REPLAY_WINDOW) replays.delete(k);
  const key = `${a.did}:${a.nonce}`;
  if (replays.has(key) || replays.size >= 1024) return;
  replays.set(key, a.ts);
  const relayOnly = a.roles?.includes('relay') === true;
  deps.mergeCandidates({
    origin: `http://${address}:${a.httpPort}`, did: a.did,
    source: 'lan', lastSeen: Date.now(), relayOnly,
  });
  deps.persistCandidates();
  // A relay-only phone carries no sync surface — never an adoptable peer.
  if (!relayOnly) await deps.adoptPeer([`http://${address}:${a.httpPort}`], a.did, 'lan');
}

export const _announceOnceForTests = () => announceOnce();
/** The 15 s service tick and the 30 s timer both drive this. */
export const announceNow = () => announceOnce();

let announcing = false;

function canAnnounce(): boolean {
  const network = peerSyncNetwork();
  return !mobileDataBlocked() && network !== 'cellular' && network !== 'offline';
}

async function announceOnce(): Promise<void> {
  if (!canAnnounce()) return;
  const id = d?.identity();
  if (!id || !native || !running || announcing) return;
  announcing = true;
  try {
    const a = await signAnnouncement(id.privateKey as `0x${string}`, PHONE_RELAY_PORT, ['relay']);
    const text = JSON.stringify(a);
    if (!canAnnounce()) return;
    // Broadcast and unicast are independent: a broadcast failure (no
    // Wi-Fi, SecurityException upstream) must never skip the unicasts —
    // they are the only path that crosses many wireless→wired routers.
    try { await native.sendLanBroadcast(text); } catch { /* best effort */ }
    for (const host of d?.unicastHosts() ?? []) {
      if (!canAnnounce()) return;
      try { await native.sendLanUnicast(host, text); } catch { /* unreachable host */ }
    }
  } catch { /* locked key or no Wi-Fi — retry next interval */ }
  finally { announcing = false; }
}

/** Start the socket, the datagram subscription and the 30 s announce.
 *  Idempotent; safe to call on every unlock tick. */
export async function startLan(deps: LanDeps): Promise<boolean> {
  if (!native) return false;
  d = deps;
  // syncLanRelayState calls this on every pull tick — once running, just
  // refresh deps; the announce timer (and service tick) pace the sends.
  if (running) return true;
  if (!sub) {
    const emitter = (new EventEmitter(native as never)) as unknown as {
      addListener(e: string, f: (ev: { text: string; address: string }) => void): { remove(): void };
    };
    sub = emitter.addListener('onLanDatagram',
      (ev: { text: string; address: string }) => {
        if (d) void handleLanDatagram(ev.text, ev.address, d);
      });
  }
  let ok = false;
  try { ok = await native.startLan(); } catch { ok = false; }
  if (!ok) return false;
  running = true;
  void announceOnce();
  if (!timer) timer = setInterval(() => { void announceOnce(); }, ANNOUNCE_MS);
  return true;
}

export async function stopLan(): Promise<void> {
  running = false;
  if (timer) { clearInterval(timer); timer = null; }
  sub?.remove(); sub = null; d = null;
  try { await native?.stopLan(); } catch { /* already gone */ }
}
