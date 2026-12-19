import { mergePeerCandidates, mergeExchangedCandidate, recordCandidateAttempt, starterConfig, withStarterContacts, type PeerCandidate } from '../../../lib/core/records/peers';
import { offeredContactOrigin } from './contact-sharing';
import {
  LAN_DISCOVERY_PORT, signAnnouncement, verifyAnnouncement,
  type LanAnnouncement,
} from '../../../lib/core/records/lan-announce';
import { labDiscoveryOrigin } from '../../../lib/core/records/lab-discovery';
import { isPresenceProbe } from '../../../lib/core/records/paired-presence';

export const DISCOVERY_PORT = LAN_DISCOVERY_PORT;
export { signAnnouncement, verifyAnnouncement };
export type { LanAnnouncement };
const TTL = 7 * 24 * 60 * 60 * 1000;
interface State { peers: PeerCandidate[]; starters?: PeerCandidate[]; loaded: boolean; started: boolean }
const state: State = (globalThis as any).__demosDiscovery ??= { peers: [], loaded: false, started: false };
function disk() {
  // No Node modules are evaluated on mobile/browser import.
  if (typeof process === 'undefined' || !process.versions?.node ||
      (typeof window !== 'undefined' && process.env.JEST_WORKER_ID === undefined)) return null;
  const fs = require('fs') as typeof import('fs');
  const path = require('path') as typeof import('path');
  const directory = process.env.DEMOS_DATA_DIR || '.data';
  return { fs, directory, file: path.join(directory, 'peers.json') };
}
function load() {
  if (state.loaded) return;
  state.loaded = true;
  const d = disk();
  if (!d) return;
  try {
    const peers = JSON.parse(d.fs.readFileSync(d.file, 'utf8'));
    if (Array.isArray(peers)) for (const p of peers) {
      if (typeof p.origin === 'string' && typeof p.did === 'string' && Number.isFinite(p.lastSeen))
        state.peers = mergePeerCandidates(state.peers, p);
    }
  } catch (error: any) {
    if (error.code !== 'ENOENT') console.warn('[Discovery] Cannot load peers:', error.message);
  }
  const bootstrap = (process.env.DEMOS_BOOTSTRAP_PEERS || '').split(',').map(s => s.trim()).filter(Boolean);
  for (const entry of bootstrap) {
    // A `relay:` prefix marks a known relay-only peer (a phone, say):
    // it may forward onions but can never be the final hop, since it
    // has no sync surface anything could pull the record back from.
    const relayOnly = entry.startsWith('relay:');
    const origin = relayOnly ? entry.slice(6) : entry;
    state.peers = mergePeerCandidates(state.peers, { origin, did: '', source: 'bootstrap', lastSeen: Date.now(), ...(relayOnly ? { relayOnly: true } : {}) });
  }
  // Flush bootstrap-loaded candidates so peers.json reflects them even
  // if the process exits before the first announce/prune tick.
  if (bootstrap.length) persist();
}
function persist() {
  const d = disk();
  if (!d) return;
  d.fs.mkdirSync(d.directory, { recursive: true });
  const temporary = `${d.file}.${process.pid}.tmp`;
  d.fs.writeFileSync(temporary, JSON.stringify(state.peers), { mode: 0o600 });
  d.fs.renameSync(temporary, d.file);
}
export function listCandidates(): PeerCandidate[] {
  load();
  return state.peers.filter(p => p.lastSeen >= Date.now() - TTL).map(p => ({ ...p }));
}
function starterContacts(): PeerCandidate[] {
  // An entry node never lists itself (it would dial its own public name).
  const self = offeredContactOrigin();
  return state.starters ??= withStarterContacts([], starterConfig(
    process.env.NEXT_PUBLIC_DEMOS_STARTER_PEERS, process.env.NODE_ENV === 'production',
  )).filter(p => p.origin !== self);
}
/** Entry nodes this node forwards its records to: the build's starters,
 *  minus itself. Pulled every pass, not just in rotation. */
export function entryNodeOrigins(): string[] {
  return starterContacts().map(p => p.origin);
}
export function listSyncCandidates(): PeerCandidate[] {
  // ADR 084: never this device's own onion address (locked, its network
  // identity is the duty key, so a DID match alone would miss it).
  const ownOnion = torOnionOrigin();
  const learned = listCandidates().filter(p => p.origin !== ownOnion);
  const known = new Set(learned.map(p => p.origin));
  return [...learned, ...starterContacts().filter(p => !known.has(p.origin))];
}
function torOnionOrigin(): string | null {
  const dir = process.env.DEMOS_TOR_DIR;
  if (!dir) return null;
  try {
    const host = require('fs').readFileSync(require('path').join(dir, 'onion-service', 'hostname'), 'utf8').trim();
    return /^[a-z2-7]{56}\.onion$/.test(host) ? `http://${host}` : null;
  } catch { return null; }
}
export function addCandidate(candidate: Pick<PeerCandidate, 'origin' | 'did' | 'source' | 'relayOnly'>) {
  load();
  state.peers = mergePeerCandidates(state.peers, { ...candidate, lastSeen: Date.now() });
  persist();
}
/** Peer exchange is hearsay — unknown entries join with a stale
 *  placeholder lastSeen; existing entries are never touched. */
export function addExchangedCandidate(
  candidate: Pick<PeerCandidate, 'origin' | 'did' | 'relayOnly' | 'contact'> & { lastSeen?: number },
) {
  load();
  state.peers = mergeExchangedCandidate(state.peers, candidate);
  persist();
}
export function pruneStale(now = Date.now()) {
  load();
  state.peers = state.peers.filter(p => p.lastSeen >= now - TTL);
  persist();
}
export function recordAttempt(origin: string, success: boolean) {
  load();
  state.peers = recordCandidateAttempt(state.peers, origin, success);
  state.starters = recordCandidateAttempt(starterContacts(), origin, success);
  persist();
}
/** Disposable lab only: a loopback-broadcast beacon on a lab port, so a
 *  multi-node lab on one host exercises the same signed announcements
 *  without the real LAN beacon (DEMOS_LAN_DISCOVERY=0 stays off). */
export function labBeaconPort(value?: string): number | null {
  const port = Number(value);
  return Number.isInteger(port) && port > 1023 && port < 65536 && (port < 43179 || port > 43183) ? port : null;
}

function startBeacon(
  signer: () => { privateKey: string; did: string } | null, httpPort: number,
  opts: { port: number; relayPort?: number; origin: (address: string) => string | null },
) {
  const socket = (require('dgram') as typeof import('dgram')).createSocket({ type: 'udp4', reuseAddr: !opts.relayPort });
  const replays = new Map<string, number>();
  socket.on('error', (error: Error) => { console.warn('[Discovery] UDP unavailable:', error.message); });
  socket.on('message', async (buffer, remote) => {
    if (buffer.length > 2048 || (opts.relayPort && remote.port !== opts.relayPort)) return;
    try {
      const a = JSON.parse(buffer.toString());
      if (isPresenceProbe(a)) {
        const { localPrivateAddresses, samePrivateSubnet, supportsPairedPresence } = await import('./paired-presence');
        if (!supportsPairedPresence()) return;
        if (!localPrivateAddresses().some(n => samePrivateSubnet(remote.address, n.address, n.netmask))) return;
        const { respondToPairedPresence } = await import('../device/paired-presence');
        const reply = await respondToPairedPresence(a);
        if (reply) socket.send(JSON.stringify(reply), remote.port, remote.address);
        return;
      }
      if (a.did === signer()?.did || !(await verifyAnnouncement(a))) return;
      for (const [key, ts] of replays) if (ts < Date.now() - 60_000) replays.delete(key);
      const key = `${a.did}:${a.nonce}`;
      if (replays.has(key) || replays.size >= 1024) return;
      replays.set(key, a.ts);
      const origin = opts.origin(`http://${remote.address}:${a.httpPort}`);
      if (origin) addCandidate({ origin, did: a.did, source: 'lan', relayOnly: a.roles?.includes('relay') });
    } catch { /* Ignore malformed/unverifiable datagrams. */ }
  });
  socket.bind(opts.port, opts.relayPort ? '127.0.0.1' : undefined, () => {
    if (!opts.relayPort) socket.setBroadcast(true);
    const announce = async () => {
      const identity = signer();
      if (!identity) return;
      try {
        const a = await signAnnouncement(identity.privateKey as `0x${string}`, httpPort);
        socket.send(Buffer.from(JSON.stringify(a)), opts.relayPort ?? opts.port,
          opts.relayPort ? '127.0.0.1' : '255.255.255.255');
      } catch { /* Locked key or network unavailable: retry next interval. */ }
    };
    void announce();
    const interval = Number(process.env.DEMOS_LAB_BEACON_INTERVAL_MS);
    const every = opts.relayPort && interval >= 250 ? interval : 30_000;
    const timer = setInterval(() => { pruneStale(); void announce(); }, every);
    (timer as unknown as { unref?: () => void }).unref?.();
  });
  socket.unref();
}

export function startLanDiscovery(signer: () => { privateKey: string; did: string } | null, httpPort: number) {
  load();
  if (state.started || typeof window !== 'undefined') return;
  const lab = labBeaconPort(process.env.DEMOS_LAB_BEACON_PORT);
  const lan = process.env.DEMOS_LAN_DISCOVERY !== '0' &&
    (process.env.JEST_WORKER_ID === undefined || process.env.DEMOS_LAN_DISCOVERY === '1');
  if (!lab && !lan) return;
  state.started = true;
  // Each lab node has a distinct loopback socket; the lab relay fans out
  // signed datagrams without relying on OS-specific broadcast delivery.
  if (lab && labBeaconPort(String(httpPort)) && lab !== httpPort)
    startBeacon(signer, httpPort, { port: httpPort, relayPort: lab, origin: labDiscoveryOrigin });
  if (lan) startBeacon(signer, httpPort, { port: DISCOVERY_PORT, origin: o => o });
}
