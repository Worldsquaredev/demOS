/**
 * Server-only DHT node: routing table persistence, the FIND_NODE answer and
 * the iterative lookup the pull loop runs when no known peer connects.
 * Imported lazily from hybrid-storage so client bundles never load it.
 */
import fs from 'fs';
import path from 'path';
import {
  DHT_K, DHT_NODE_HEADER, RESPONSE_CHALLENGE_HEADER, RESPONSE_DID_HEADER, RESPONSE_PROOF_HEADER,
  closestNodes, decodeNodeHeader, emptyTable, encodeNodeHeader, insertNode, isChallenge,
  iterativeFindNode, removeNode, signNodeRecord, signResponse,
  verifyNodeRecord, allNodes, queryFindNode,
  type DhtContact, type DhtNodeRecord, type FindNodeAnswer, type LookupResult, type OriginPolicy, type RoutingTable,
} from '../../../lib/core/records/dht';
import { contactOrigin, peerOrigin } from '../../../lib/core/records/peers';
import { labDiscoveryOrigin } from '../../../lib/core/records/lab-discovery';
import { getContactSharing, offeredContactOrigin } from './contact-sharing';
import { externalUrl } from './external-url';
import { addCandidate } from './discovery';

export interface NodeSigner { privateKey: string; did: string }
type AuthHeaders = (url: string) => Promise<Record<string, string>>;

const labMode = () => process.env.DEMOS_LAB_DHT === '1';

/** Gossiped origins must be volunteered HTTPS contacts; the disposable lab
 *  additionally accepts its own loopback ports (never 43179–43183). */
export function dhtOriginAllowed(origin: string): boolean {
  return contactOrigin(origin) === origin || (labMode() && labDiscoveryOrigin(origin) === origin);
}

/** The origin this node volunteers to the DHT, or null when it has none. */
export function advertisedOrigin(): string | null {
  return offeredContactOrigin() ??
    (labMode() ? labDiscoveryOrigin(process.env.DEMOS_LAB_DHT_ORIGIN ?? '') : null);
}

interface DhtState { table: RoutingTable | null; self?: DhtNodeRecord; lastLookup?: number }
const state: DhtState = (globalThis as any).__demosDht ??= { table: null };

const file = () => path.join(process.env.DEMOS_DATA_DIR || '.data', 'dht.json');

async function table(self: string): Promise<RoutingTable> {
  if (state.table?.self === self) return state.table;
  const next = emptyTable(self);
  try {
    const saved = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if (saved?.self === self && Array.isArray(saved.nodes)) for (const raw of saved.nodes.slice(0, 160 * DHT_K)) {
      const r = await verifyNodeRecord(raw, dhtOriginAllowed);
      if (r) insertNode(next, r);
    }
  } catch (error: any) {
    if (error?.code !== 'ENOENT') console.warn('[DHT] Cannot load routing table:', error?.message);
  }
  return state.table = next;
}

function persist(t: RoutingTable) {
  const target = file();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temporary = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify({ self: t.self, nodes: allNodes(t) }), { mode: 0o600 });
  fs.renameSync(temporary, target);
}

export async function learnNode(signer: NodeSigner, record: DhtNodeRecord): Promise<boolean> {
  if (record.did === signer.did || !dhtOriginAllowed(record.origin)) return false;
  const t = await table(signer.did);
  const added = insertNode(t, record);
  if (added) persist(t);
  return added;
}

export async function forgetNode(signer: NodeSigner, did: string) {
  const t = await table(signer.did);
  removeNode(t, did);
  persist(t);
}

export async function routingNodes(signer: NodeSigner): Promise<DhtNodeRecord[]> {
  return allNodes(await table(signer.did));
}

/** Peer sharing (default on) decides whether this node volunteers its own
 *  record; it is separate from publishing anything to the public. */
async function shareSelf(): Promise<boolean> {
  return getContactSharing().catch(() => false);
}

async function selfRecord(signer: NodeSigner, origin: string): Promise<DhtNodeRecord> {
  const now = Date.now();
  const cached = state.self;
  if (cached && cached.did === signer.did && cached.origin === origin && cached.expires - now > 60 * 60_000) return cached;
  return state.self = await signNodeRecord(signer.privateKey, origin, now);
}

/** URL the requester actually dialled: Host header wins, as in peer auth. */
export function dialledUrl(request: Request): URL {
  return externalUrl(request);
}

/** Sign any response body for a requester that sent a fresh challenge. */
export async function proveResponse(
  request: Request, signer: NodeSigner | null, body: string,
): Promise<Record<string, string>> {
  const challenge = request.headers.get(RESPONSE_CHALLENGE_HEADER);
  if (!signer || !isChallenge(challenge)) return {};
  const url = dialledUrl(request);
  const { did, proof } = await signResponse(signer.privateKey, `${url.origin}${url.pathname}${url.search}`, challenge, body);
  return { [RESPONSE_DID_HEADER]: did, [RESPONSE_PROOF_HEADER]: proof };
}

export { verifySignedResponse } from '../../../lib/core/records/dht';

/** FIND_NODE answer. `requester` is the peer-auth DID of the caller. */
export async function answerFindNode(request: Request, signer: NodeSigner, requester: string | null) {
  const url = dialledUrl(request);
  const target = url.searchParams.get('target') ?? '';
  const challenge = url.searchParams.get('challenge') ?? '';
  if (!/^did:ethr:0x[0-9a-f]{40}$/.test(target) || !isChallenge(challenge)) return null;
  // Kademlia learns from requests: a caller may volunteer its own record,
  // accepted only when it is the same DID that signed the peer-auth request.
  const offered = await verifyNodeRecord(decodeNodeHeader(request.headers.get(DHT_NODE_HEADER)), dhtOriginAllowed);
  if (offered && requester && offered.did === requester.toLowerCase()) await learnNode(signer, offered);
  // `self` always names the origin that was dialled, so the requester can
  // bind the proof to it; `share` says whether it may be passed on.
  const self = await selfRecord(signer, url.origin);
  const share = url.origin === advertisedOrigin() && await shareSelf();
  const nodes = closestNodes(await table(signer.did), target, DHT_K)
    .filter(r => r.did !== requester?.toLowerCase());
  const body = JSON.stringify({ self, share, nodes });
  const { proof } = await signResponse(signer.privateKey, `${url.origin}${url.pathname}${url.search}`, challenge, body);
  return { body, proof };
}

async function findNode(
  signer: NodeSigner, authHeaders: AuthHeaders, contact: DhtContact, target: string,
  accept = dhtOriginAllowed,
): Promise<(FindNodeAnswer & { share: boolean }) | null> {
  const mine = (await shareSelf()) ? advertisedOrigin() : null;
  return queryFindNode({
    contact, target, accept, authHeaders,
    offer: mine ? encodeNodeHeader(await selfRecord(signer, mine)) : null,
    fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(3_000) }),
  });
}

export interface DhtLookupOutcome extends LookupResult { found: DhtNodeRecord[] }

/** Self-lookup (Kademlia bootstrap): walk toward our own id from every hint
 *  we hold. Only nodes that answered with a valid proof are returned in
 *  `found` and become sync candidates; relayed records stay routing hints. */
export async function runDhtLookup(opts: {
  signer: NodeSigner; authHeaders: AuthHeaders; seeds: DhtContact[]; target?: string;
  scope?: { accept: OriginPolicy; active: () => Promise<boolean> };
}): Promise<DhtLookupOutcome> {
  const { signer, scope } = opts;
  const t = await table(signer.did);
  const seeds = scope ? opts.seeds.filter(r => scope.accept(r.origin))
    : [...closestNodes(t, signer.did, DHT_K).map(r => ({ origin: r.origin, did: r.did })), ...opts.seeds];
  const sharing = new Map<string, boolean>();
  const result = await iterativeFindNode({
    self: signer.did,
    target: opts.target ?? signer.did,
    seeds,
    query: async contact => {
      if (scope && !(await scope.active())) return null;
      const answer = await findNode(signer, opts.authHeaders, contact, opts.target ?? signer.did, scope?.accept)
        .catch(() => null);
      if (!answer) {
        if (!scope && contact.did) removeNode(t, contact.did);
        return null;
      }
      sharing.set(answer.self.did, answer.share);
      return answer;
    },
  });
  if (scope && !(await scope.active())) return { ...result, found: [] };
  state.lastLookup = Date.now();
  for (const node of result.authenticated) {
    if (sharing.get(node.did) && dhtOriginAllowed(node.origin)) insertNode(t, node);
    addCandidate({ origin: node.origin, did: node.did, source: 'dht' });
  }
  persist(t);
  return { ...result, found: result.authenticated.filter(r => r.did !== signer.did) };
}

export function lastLookup(): number | undefined { return state.lastLookup; }
