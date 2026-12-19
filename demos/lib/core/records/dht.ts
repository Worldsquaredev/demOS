/**
 * Starter-free discovery: a small Kademlia-style DHT over the existing
 * peer-authenticated HTTP surface. No platform APIs — callers supply the
 * transport, persistence and origin policy.
 *
 * Every routing entry is a node record the node signed itself, binding its
 * node DID to the origin it can be dialled at, with a bounded lifetime. A
 * relayed record is therefore hearsay about reachability, never about
 * identity. Every FIND_NODE answer carries a proof: the responder signs the
 * request URL, the requester's fresh challenge and the body hash, so a node
 * only counts as found once it answered from the origin it advertised with
 * the key it claims. Starter addresses only seed the walk.
 */
import { bytesToHex, randomBytes } from '@noble/hashes/utils';
import { hexToString, keccak256, recoverMessageAddress, stringToHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { peerOrigin } from './peers';

export const DHT_PATH = '/api/storage/dht';
export const DHT_K = 8;
export const DHT_ALPHA = 3;
export const DHT_MAX_QUERIES = 24;
export const DHT_RECORD_TTL_MS = 6 * 60 * 60_000;
export const DHT_MAX_NODES_PER_ANSWER = 16;
export const DHT_MAX_BODY = 32_768;
/** Request header carrying the requester's own signed node record (base64url JSON). */
export const DHT_NODE_HEADER = 'x-demos-dht-node';
/** Request header asking any signed-response endpoint to prove its identity. */
export const RESPONSE_CHALLENGE_HEADER = 'x-demos-response-challenge';
export const RESPONSE_PROOF_HEADER = 'x-demos-response-proof';
export const RESPONSE_DID_HEADER = 'x-demos-response-did';

const DID = /^did:ethr:0x[0-9a-f]{40}$/;
const CHALLENGE = /^[0-9a-f]{32}$/;

export interface DhtNodeRecord {
  did: string;
  origin: string;
  issued: number;
  expires: number;
  signature: string;
}
export type OriginPolicy = (origin: string) => boolean;
export interface DhtContact { origin: string; did?: string }

export const nodeRecordMessage = (r: Omit<DhtNodeRecord, 'signature'>): string =>
  JSON.stringify(['demos-dht-node-v1', r.did, r.origin, r.issued, r.expires]);

export const responseProofMessage = (did: string, url: string, challenge: string, body: string): string =>
  JSON.stringify(['demos-signed-response-v1', did, url, challenge, keccak256(stringToHex(body))]);

export const newChallenge = (): string => bytesToHex(randomBytes(16));

const didOf = (privateKey: string) =>
  `did:ethr:${privateKeyToAccount(privateKey as `0x${string}`).address.toLowerCase()}`;

async function signedBy(did: string, message: string, signature: unknown): Promise<boolean> {
  if (typeof signature !== 'string' || !/^0x[0-9a-f]{130}$/i.test(signature)) return false;
  const address = await recoverMessageAddress({ message, signature: signature as `0x${string}` }).catch(() => '');
  return did === `did:ethr:${address.toLowerCase()}`;
}

export async function signNodeRecord(
  privateKey: string, origin: string, now = Date.now(), ttl = DHT_RECORD_TTL_MS,
): Promise<DhtNodeRecord> {
  const canonical = peerOrigin(origin);
  if (!canonical || canonical !== origin) throw new Error('Node records need a canonical origin');
  const body = { did: didOf(privateKey), origin, issued: now, expires: now + Math.min(ttl, DHT_RECORD_TTL_MS) };
  const signature = await privateKeyToAccount(privateKey as `0x${string}`)
    .signMessage({ message: nodeRecordMessage(body) });
  return { ...body, signature };
}

export async function verifyNodeRecord(
  r: unknown, accept: OriginPolicy, now = Date.now(),
): Promise<DhtNodeRecord | null> {
  const { did, origin, issued, expires, signature } = (r ?? {}) as Partial<DhtNodeRecord>;
  if (typeof did !== 'string' || !DID.test(did) || typeof origin !== 'string' ||
      peerOrigin(origin) !== origin || !accept(origin) ||
      !Number.isSafeInteger(issued) || !Number.isSafeInteger(expires) ||
      (issued as number) > now + 60_000 || (expires as number) <= now ||
      (expires as number) - (issued as number) > DHT_RECORD_TTL_MS) return null;
  const record = { did, origin, issued: issued as number, expires: expires as number, signature: signature as string };
  return await signedBy(did, nodeRecordMessage(record), signature) ? record : null;
}

export async function signResponse(privateKey: string, url: string, challenge: string, body: string) {
  const did = didOf(privateKey);
  const proof = await privateKeyToAccount(privateKey as `0x${string}`)
    .signMessage({ message: responseProofMessage(did, url, challenge, body) });
  return { did, proof };
}

/** The responder must sign this exact request (URL + challenge) and body. */
export async function verifyResponse(
  expectedDid: string, url: string, challenge: string, body: string, proof: unknown,
): Promise<boolean> {
  return DID.test(expectedDid) && CHALLENGE.test(challenge) &&
    signedBy(expectedDid, responseProofMessage(expectedDid, url, challenge, body), proof);
}

export const isChallenge = (value: unknown): value is string => typeof value === 'string' && CHALLENGE.test(value);

/** 160-bit Kademlia id: the node DID's address. */
export const nodeId = (did: string): bigint => BigInt(did.slice('did:ethr:'.length));
const ZERO = BigInt(0);
const NONE = BigInt(-1);
export const distance = (a: string, b: string): bigint => nodeId(a) ^ nodeId(b);
export function bucketIndex(self: string, other: string): number {
  const d = distance(self, other);
  return d === ZERO ? -1 : d.toString(2).length - 1;
}

export interface RoutingTable { self: string; buckets: DhtNodeRecord[][] }
export const emptyTable = (self: string): RoutingTable => ({ self, buckets: Array.from({ length: 160 }, () => []) });

/** Kademlia insert: a newer record for a known DID replaces it; a full
 *  bucket keeps its live entries (old nodes are the most likely to stay
 *  up) and only takes the newcomer in place of an expired one. */
export function insertNode(table: RoutingTable, record: DhtNodeRecord, now = Date.now()): boolean {
  const index = bucketIndex(table.self, record.did);
  if (index < 0) return false;
  const bucket = table.buckets[index];
  const known = bucket.findIndex(r => r.did === record.did);
  if (known >= 0) {
    if (bucket[known].issued >= record.issued) return false;
    bucket.splice(known, 1);
    bucket.push(record);
    return true;
  }
  for (let i = bucket.length - 1; i >= 0; i--) if (bucket[i].expires <= now) bucket.splice(i, 1);
  if (bucket.length >= DHT_K) return false;
  bucket.push(record);
  return true;
}

export function removeNode(table: RoutingTable, did: string): void {
  const index = bucketIndex(table.self, did);
  if (index >= 0) table.buckets[index] = table.buckets[index].filter(r => r.did !== did);
}

export function allNodes(table: RoutingTable, now = Date.now()): DhtNodeRecord[] {
  return table.buckets.flat().filter(r => r.expires > now);
}

const byDistance = (target: string) => (a: { did?: string }, b: { did?: string }) => {
  // Contacts without a DID yet (starter/LAN hints) go first: they are seeds.
  const d = (a.did ? distance(a.did, target) : NONE) - (b.did ? distance(b.did, target) : NONE);
  return d < ZERO ? -1 : d > ZERO ? 1 : 0;
};

export function closestNodes(table: RoutingTable, target: string, n = DHT_K, now = Date.now()): DhtNodeRecord[] {
  return allNodes(table, now).sort(byDistance(target)).slice(0, n);
}

export interface FindNodeAnswer { self: DhtNodeRecord; nodes: DhtNodeRecord[] }

/** Parse and authenticate a FIND_NODE answer. `self` must be signed by the
 *  key that signed the response proof and name the origin that was dialled;
 *  when the contact's DID was already known it must match. */
export async function verifyFindNodeAnswer(
  contact: DhtContact, url: string, challenge: string, body: string,
  proof: unknown, accept: OriginPolicy, now = Date.now(),
): Promise<FindNodeAnswer | null> {
  if (body.length > DHT_MAX_BODY) return null;
  let json: any;
  try { json = JSON.parse(body); } catch { return null; }
  const self = await verifyNodeRecord(json?.self, () => true, now);
  if (!self || self.origin !== contact.origin || (contact.did && contact.did !== self.did) ||
      !(await verifyResponse(self.did, url, challenge, body, proof))) return null;
  const nodes: DhtNodeRecord[] = [];
  if (Array.isArray(json.nodes)) for (const raw of json.nodes.slice(0, DHT_MAX_NODES_PER_ANSWER)) {
    const r = await verifyNodeRecord(raw, accept, now);
    if (r && r.did !== self.did) nodes.push(r);
  }
  return { self, nodes };
}

export const findNodeUrl = (origin: string, target: string, challenge: string) =>
  `${origin}${DHT_PATH}?target=${encodeURIComponent(target)}&challenge=${challenge}`;

interface HeaderBag { get(name: string): string | null }

/** A proof-carrying response (sync page or FIND_NODE answer) from `expectedDid`. */
export async function verifySignedResponse(
  expectedDid: string, url: string, challenge: string, body: string, headers: HeaderBag,
): Promise<boolean> {
  return headers.get(RESPONSE_DID_HEADER) === expectedDid &&
    verifyResponse(expectedDid, url, challenge, body, headers.get(RESPONSE_PROOF_HEADER));
}

export interface DhtFetchResponse { ok: boolean; headers: HeaderBag; text(): Promise<string> }

/** One authenticated FIND_NODE round trip, shared by desktop and phone.
 *  `offer` is the caller's own encoded node record; a node with no sync
 *  surface (a phone) omits it and so is never added to anyone's table. */
export async function queryFindNode(opts: {
  contact: DhtContact;
  target: string;
  accept: OriginPolicy;
  authHeaders: (url: string) => Promise<Record<string, string>>;
  fetch: (url: string, init: { headers: Record<string, string>; redirect: 'error' }) => Promise<DhtFetchResponse>;
  offer?: string | null;
}): Promise<(FindNodeAnswer & { share: boolean }) | null> {
  const origin = peerOrigin(opts.contact.origin);
  if (!origin || origin !== opts.contact.origin) return null;
  const challenge = newChallenge();
  const url = findNodeUrl(origin, opts.target, challenge);
  const headers: Record<string, string> = { ...(await opts.authHeaders(`${origin}${DHT_PATH}`)) };
  if (opts.offer) headers[DHT_NODE_HEADER] = opts.offer;
  const response = await opts.fetch(url, { headers, redirect: 'error' });
  if (!response.ok) return null;
  const body = await response.text();
  if (response.headers.get(RESPONSE_DID_HEADER) === null) return null;
  const answer = await verifyFindNodeAnswer(
    opts.contact, url, challenge, body, response.headers.get(RESPONSE_PROOF_HEADER), opts.accept);
  if (!answer || response.headers.get(RESPONSE_DID_HEADER) !== answer.self.did) return null;
  return { ...answer, share: JSON.parse(body).share === true };
}

export interface LookupResult {
  /** Nodes that answered with a valid proof — the only ones a caller may rely on. */
  authenticated: DhtNodeRecord[];
  /** Every valid record seen, authenticated or not (routing hints). */
  heard: DhtNodeRecord[];
  queried: number;
}

/** Iterative FIND_NODE (alpha-parallel, bounded). `query` performs one
 *  authenticated round trip and returns null on any failure. */
export async function iterativeFindNode(opts: {
  self: string;
  target: string;
  seeds: DhtContact[];
  query: (contact: DhtContact) => Promise<FindNodeAnswer | null>;
  alpha?: number;
  k?: number;
  maxQueries?: number;
}): Promise<LookupResult> {
  const alpha = opts.alpha ?? DHT_ALPHA, k = opts.k ?? DHT_K, max = opts.maxQueries ?? DHT_MAX_QUERIES;
  const tried = new Set<string>();
  const authenticated = new Map<string, DhtNodeRecord>();
  const heard = new Map<string, DhtNodeRecord>();
  const pending: DhtContact[] = [];
  const key = (c: DhtContact) => c.did ?? `origin:${c.origin}`;
  const add = (c: DhtContact) => {
    if (c.did === opts.self || tried.has(key(c)) || tried.has(`origin:${c.origin}`) ||
        pending.some(p => key(p) === key(c) || p.origin === c.origin)) return;
    pending.push(c);
  };
  const order = byDistance(opts.target);
  opts.seeds.forEach(add);
  let queried = 0;
  while (pending.length && queried < max) {
    pending.sort(order);
    // Stop once the k closest authenticated nodes are all closer than anything left.
    const best = [...authenticated.values()].sort(order).slice(0, k);
    if (best.length >= k && pending[0].did &&
        distance(pending[0].did, opts.target) > distance(best[best.length - 1].did, opts.target)) break;
    const batch = pending.splice(0, Math.min(alpha, max - queried));
    queried += batch.length;
    batch.forEach(c => { tried.add(key(c)); tried.add(`origin:${c.origin}`); });
    const answers = await Promise.all(batch.map(c => opts.query(c).catch(() => null)));
    for (const answer of answers) {
      if (!answer) continue;
      authenticated.set(answer.self.did, answer.self);
      heard.set(answer.self.did, answer.self);
      for (const node of answer.nodes) {
        const previous = heard.get(node.did);
        if (!previous || previous.issued < node.issued) heard.set(node.did, node);
        add({ origin: node.origin, did: node.did });
      }
    }
  }
  return { authenticated: [...authenticated.values()], heard: [...heard.values()], queried };
}

export const encodeNodeHeader = (r: DhtNodeRecord): string => stringToHex(JSON.stringify(r));
export function decodeNodeHeader(value: string | null): unknown {
  if (!value || value.length > 4096 || !/^0x[0-9a-f]+$/i.test(value)) return null;
  try { return JSON.parse(hexToString(value as `0x${string}`)); } catch { return null; }
}
