/**
 * Transport: seed list from the site's own static peers.json, peer
 * exchange via GET /api/public/peers, and paged record pulls via
 * GET /api/public/sync — all strictly read-only. The light client
 * issues no writes and stores nothing.
 */
import type { SignedObject } from '../../../demos/lib/hybrid/storage/types';

export interface PeerInfo {
  origin: string;
  did?: string;
  lastSeen?: number;
}

export interface SyncPage {
  data: SignedObject<any>[];
  nextSeq: number;
  headSeq?: number;
  storeId?: string;
  nodeTime?: number;
  count: number;
}

const TIMEOUT_MS = 10_000;
const MAX_PAGES_PER_PEER = 200;
const MAX_PEERS = 8;

const fetchJson = async (url: string): Promise<any> => {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
};

const normalizeOrigin = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.origin;
  } catch {
    return null;
  }
};

/** Static, operator-editable seed list shipped with the site (ADR 012). */
export async function loadSeedPeers(): Promise<string[]> {
  try {
    const body = await fetchJson('/peers.json');
    const list = Array.isArray(body) ? body : body?.peers;
    if (!Array.isArray(list)) return [];
    return list.map(normalizeOrigin).filter((o): o is string => !!o);
  } catch {
    return [];
  }
}

/** Ask a reachable peer which other origins it knows (peer exchange). */
export async function exchangePeers(origin: string): Promise<PeerInfo[]> {
  try {
    const body = await fetchJson(`${origin}/api/public/peers`);
    const list = Array.isArray(body) ? body : body?.peers;
    if (!Array.isArray(list)) return [];
    return list
      .map((p: any): PeerInfo | null => {
        const origin = normalizeOrigin(p?.origin);
        if (!origin) return null;
        return {
          origin,
          did: typeof p?.did === 'string' ? p.did : undefined,
          lastSeen: typeof p?.lastSeen === 'number' ? p.lastSeen : undefined,
        };
      })
      .filter((p): p is PeerInfo => !!p);
  } catch {
    return [];
  }
}

/** Pull every public record page a peer will serve. */
export async function pullAll(origin: string): Promise<SyncPage[]> {
  const pages: SyncPage[] = [];
  let afterSeq = 0;
  for (let i = 0; i < MAX_PAGES_PER_PEER; i++) {
    const page: SyncPage = await fetchJson(`${origin}/api/public/sync?afterSeq=${afterSeq}&limit=500`);
    if (!page || !Array.isArray(page.data)) break;
    pages.push(page);
    const next = typeof page.nextSeq === 'number' ? page.nextSeq : 0;
    if (page.data.length === 0 || next <= afterSeq) break;
    afterSeq = next;
  }
  return pages;
}

export interface FetchOutcome {
  /** peers that answered at least one sync page */
  peersOk: string[];
  /** peers tried (seeds + discovered, capped) */
  peersTried: string[];
  records: SignedObject<any>[];
}

/**
 * Bootstrap → exchange → pull. Tries each seed; augments the candidate
 * list with whatever reachable peers advertise; dedupes records by cid.
 * Never throws — unreachable peers are reported, not fatal.
 */
export async function fetchFromPeers(): Promise<FetchOutcome> {
  const seeds = await loadSeedPeers();
  const tried = new Set<string>();
  const queue = [...seeds];
  const peersOk: string[] = [];
  const peersTried: string[] = [];
  const byCid = new Map<string, SignedObject<any>>();

  while (queue.length && peersTried.length < MAX_PEERS) {
    const origin = queue.shift()!;
    if (tried.has(origin)) continue;
    tried.add(origin);
    peersTried.push(origin);
    try {
      const pages = await pullAll(origin);
      peersOk.push(origin);
      for (const page of pages) {
        for (const rec of page.data) {
          if (rec && typeof rec.cid === 'string' && !byCid.has(rec.cid)) byCid.set(rec.cid, rec);
        }
      }
      // Peer exchange: candidates learned from this peer join the queue.
      for (const p of await exchangePeers(origin)) {
        if (p.origin && !tried.has(p.origin) && !queue.includes(p.origin)) queue.push(p.origin);
      }
    } catch {
      // Unreachable or misbehaving peer — try the next candidate.
    }
  }

  return { peersOk, peersTried, records: [...byCid.values()] };
}
