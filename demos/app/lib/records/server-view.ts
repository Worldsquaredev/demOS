/**
 * Server-side ReplicaView over hybridStorage — the engine's only window
 * into the durable store. Per-type version lists are cached per epoch;
 * the epoch is bumped by hybridStorage after every successful put/ingest.
 */
import type { SignedObject } from '../../../lib/hybrid/storage/types';
import type { SigchainState } from '../../../lib/core/identity/types';
import type { ReplicaView } from '../../../lib/core/records/types';
import { resolveHead } from '../../../lib/core/records/heads';
import { loadSigchain } from '../device/keystore';
import hybridStorage from '../hybrid-storage';

// The epoch lives on globalThis: Next dev loads this module once per
// route bundle, so a bundle-local counter only invalidates the bundle
// that performed the write. Storage itself is already global (GS), so
// every bundle's cache must compare against a shared epoch or it serves
// stale heads forever (e.g. a join route caching an empty invite list
// before the invite is ingested by the sync bundle).
const viewGlobal = ((globalThis as unknown) as { __demosViewEpoch?: number; __demosStoreRevision?: number });
viewGlobal.__demosViewEpoch ??= 0;
viewGlobal.__demosStoreRevision ??= 0;
const epoch = () => viewGlobal.__demosViewEpoch!;
export const viewEpoch = epoch;
/** Bumps only when stored records change (not on cache hygiene). */
export const storeRevision = () => viewGlobal.__demosStoreRevision!;
export function invalidateServerView() { viewGlobal.__demosViewEpoch!++; viewGlobal.__demosStoreRevision!++; }
/** Drop cached type lists without a store change — nested inner
 *  validation may have cached partial lists. */
export function invalidateViewCaches() { viewGlobal.__demosViewEpoch!++; }

/** Invalidate cached sigchain state too (links just landed). */
export { invalidateSigchainCache } from '../device/keystore';

const cache = {
  epoch: -1,
  byType: new Map<string, SignedObject<any>[]>(),
};

async function rawOfType(type: string): Promise<SignedObject<any>[]> {
  const at = epoch();
  if (cache.epoch !== at) {
    cache.epoch = at;
    cache.byType.clear();
  }
  let list = cache.byType.get(type);
  if (!list) {
    list = (await hybridStorage.queryRaw<any>({ type })) as SignedObject<any>[];
    if (at === epoch()) cache.byType.set(type, list);
  }
  return list;
}

type TypeIndex = {
  stamp: string | null;
  byId: Map<string, SignedObject<any>[]>;
  heads?: SignedObject<any>[];
  source?: SignedObject<any>[];
  requestIdsByVoter?: Map<string, Set<string>>;
};
const typeIndex = new Map<string, TypeIndex>();

async function indexed(type: string): Promise<TypeIndex> {
  const { decryptOverlay, hasEnvelopeOverlay, overlayStamp } = await import('./envelopes');
  const startEpoch = epoch();
  const stampForType = () => hasEnvelopeOverlay(type) ? overlayStamp() : `raw|${epoch()}`;
  const stamp = stampForType();
  const hit = typeIndex.get(type);
  if (hit && stamp !== null && hit.stamp === stamp) return hit;
  const raw = await rawOfType(type);
  const records = hasEnvelopeOverlay(type) ? await decryptOverlay(type, [...raw]) : raw;
  // Local writes must still retry projections. Reuse the index only if
  // that fresh read saw the same record versions, in the same order.
  if (stamp === null && hit?.stamp === null && hit.source?.length === records.length &&
      records.every((record, i) => record === hit.source![i])) return hit;

  const byId = new Map<string, SignedObject<any>[]>();
  const requestIdsByVoter = type === 'token-request' ? new Map<string, Set<string>>() : undefined;
  for (const o of records) {
    const id = o.data?.id;
    if (typeof id !== 'string') continue;
    const g = byId.get(id);
    if (g) g.push(o); else byId.set(id, [o]);
    const voter = o.data?.voterId;
    if (requestIdsByVoter && typeof voter === 'string') {
      let ids = requestIdsByVoter.get(voter);
      if (!ids) requestIdsByVoter.set(voter, ids = new Set());
      ids.add(id);
    }
  }
  const entry: TypeIndex = { stamp, byId, requestIdsByVoter, source: stamp === null ? records : undefined };
  if (startEpoch === epoch() && stamp === stampForType()) typeIndex.set(type, entry);
  return entry;
}

export const serverView: ReplicaView = {
  async getByCid(cid) {
    const o = await hybridStorage.get(cid).catch(() => undefined);
    return o as SignedObject<any> | undefined;
  },

  async versions(type, id) {
    return [...((await indexed(type)).byId.get(id) ?? [])];
  },

  async head(type, id) {
    return resolveHead(await serverView.versions(type, id)).head;
  },

  async heads(type, filter) {
    const index = await indexed(type);
    if (!index.heads) {
      const heads: SignedObject<any>[] = [];
      for (const g of index.byId.values()) {
        const h = resolveHead(g).head;
        if (h) heads.push(h);
      }
      index.heads = heads;
    }
    return filter ? index.heads.filter((h) => filter(h.data)) : [...index.heads];
  },

  async tokenRequestHeads(voterId) {
    const index = await indexed('token-request');
    const out: SignedObject<any>[] = [];
    for (const id of index.requestIdsByVoter?.get(voterId) ?? []) {
      const head = resolveHead(index.byId.get(id)!).head;
      if (head?.data.voterId === voterId) out.push(head);
    }
    return out;
  },

  async sigchain(accountId: string): Promise<SigchainState> {
    return loadSigchain(accountId); // throws SigchainError('no-genesis')
  },

  async versionsByType(type) {
    return (await indexed(type)).byId;
  },

  async byAuthor(authorId, since) {
    const all = (await hybridStorage.query<any>({ authorId })) as SignedObject<any>[];
    return since === undefined ? all : all.filter((o) => (o.timestamp ?? 0) > since);
  },
};
