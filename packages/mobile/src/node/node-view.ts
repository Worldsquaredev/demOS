/**
 * M4b-6: the duty/write-path ReplicaView — engineView plus the private-
 * envelope decrypt overlay, mirroring the app's serverView +
 * decryptOverlay pairing. Members holding a community content key see
 * sealed records as projections (envelope cid, inner data); non-members
 * and locked devices see only ciphertext.
 *
 * getByCid stays RAW on purpose: the voting duty uses it for the
 * "held locally again" check on relayed anon records, and an envelope
 * projection must never satisfy that check.
 */
import type { SignedObject } from '../vendor/hybrid/storage/types';
import type { ReplicaView } from '../vendor/core/records/types';
import { resolveHead } from '../vendor/core/records/heads';
import { _storage, engineView } from './node';
import {
  PLAINTEXT_INFRA, cachedProjections, innerValidationActive, projectEnvelope, overlayStamp,
  peekProjection, currentStoreRevision,
} from './envelopes';

// Overlay memo per type, keyed by overlayStamp() (store revision, landed
// projections, account, 1 s bucket): a query no longer re-sorts and walks
// every envelope (the lab desktops spent ~60% of a core there; same code
// shape here). Stored under the stamp taken before the scan.
const overlayMemo = new Map<string, { stamp: string; projections: SignedObject<any>[] }>();
let sortedEnvelopes: { rev: number; list: SignedObject<any>[] } | null = null;

/** Every stored version of `type` (pre-overlay), straight from storage. */
async function allOfType(type: string): Promise<SignedObject<any>[]> {
  return (await _storage.query({ type } as never)) as SignedObject<any>[];
}

/** Overlay: append decryptable envelope projections matching `type`
 *  (deterministic (seq,id) order, parents before children — same as
 *  the app's decryptOverlay). */
async function overlay(
  base: ReplicaView,
  type: string | undefined,
  into: SignedObject<any>[],
): Promise<SignedObject<any>[]> {
  if (type !== undefined && PLAINTEXT_INFRA.has(type)) return into;
  if (innerValidationActive()) {
    // projectEnvelope refuses new work while an inner record validates,
    // so the nested envelope view is the cache alone; scanning the store
    // would be pure O(envelopes) churn per nested query — the same
    // re-entrancy short-circuit as the app's decryptOverlay.
    return [...into, ...cachedProjections(type)];
  }
  const stamp = overlayStamp();
  const slot = type ?? '*';
  const memo = stamp ? overlayMemo.get(slot) : undefined;
  if (memo && memo.stamp === stamp) return [...into, ...memo.projections];
  // Sorted once per store revision; settled envelopes are read straight
  // from the projection cache — a rescan after a new second or a stored
  // record cost ~250 ms of async calls on the lab phone (~1 ms each).
  const rev = currentStoreRevision();
  let envelopes = sortedEnvelopes?.rev === rev ? sortedEnvelopes.list : null;
  if (!envelopes) {
    envelopes = [...await base.heads('private-envelope')].sort((a, b) => {
      const ad = a.data as { seq?: number; id?: string };
      const bd = b.data as { seq?: number; id?: string };
      const ai = String(ad.id ?? ''), bi = String(bd.id ?? '');
      return (ad.seq ?? 0) - (bd.seq ?? 0) || (ai < bi ? -1 : ai > bi ? 1 : 0);
    });
    sortedEnvelopes = { rev, list: envelopes };
  }
  const projections: SignedObject<any>[] = [];
  for (const env of envelopes) {
    const settled = peekProjection(env.cid);
    const proj = settled !== undefined ? settled : await projectEnvelope(_storage, env);
    if (proj && (type === undefined || proj.data.type === type)) projections.push(proj);
  }
  if (stamp) overlayMemo.set(slot, { stamp, projections });
  // storage.query returns a CACHED array — never mutate it
  return [...into, ...projections];
}

/** M5c: every stored version of `type` plus decryptable envelope
 *  projections — the mobile equivalent of the app's
 *  `hybridStorage.query({ type })` (projections carry the envelope
 *  cid, which is what receipts reference). */
export async function allVersionsOf(type: string): Promise<SignedObject<any>[]> {
  return overlay(engineView(), type, await allOfType(type));
}

// Per-type index by id under the same stamp as the overlay memo:
// versions() was a filter over every record of the type per call.
type TypeIndex = { stamp: string; byId: Map<string, SignedObject<any>[]>; heads?: SignedObject<any>[] };
const typeIndex = new Map<string, TypeIndex>();

async function indexed(base: ReplicaView, type: string): Promise<TypeIndex> {
  const stamp = overlayStamp();
  if (stamp !== null) {
    const hit = typeIndex.get(type);
    if (hit && hit.stamp === stamp) return hit;
  }
  const byId = new Map<string, SignedObject<any>[]>();
  for (const r of await overlay(base, type, await allOfType(type))) {
    const id = r.data?.id;
    if (!id) continue;
    const g = byId.get(id);
    if (g) g.push(r); else byId.set(id, [r]);
  }
  const entry: TypeIndex = { stamp: stamp ?? '', byId };
  if (stamp !== null) typeIndex.set(type, entry);
  return entry;
}

export function nodeView(): ReplicaView {
  const base = engineView();
  const versions = async (type: string, id: string) =>
    [...((await indexed(base, type)).byId.get(id) ?? [])];
  const heads = async (type: string, filter?: (d: any) => boolean) => {
    const index = await indexed(base, type);
    if (!index.heads) {
      const hs: SignedObject<any>[] = [];
      for (const vs of index.byId.values()) {
        const h = resolveHead(vs).head;
        if (h) hs.push(h);
      }
      index.heads = hs;
    }
    return filter ? index.heads.filter((h) => filter(h.data)) : [...index.heads];
  };
  return {
    getByCid: base.getByCid,
    versions,
    head: async (type, id) => resolveHead(await versions(type, id)).head,
    heads,
    sigchain: base.sigchain,
    byAuthor: base.byAuthor?.bind(base),
    // T-018: lets historicalView resolve past heads in one pass.
    versionsByType: async (type) => (await indexed(base, type)).byId,
  };
}
