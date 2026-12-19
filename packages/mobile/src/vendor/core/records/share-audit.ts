/**
 * D31 minimal-share audit over a node's persisted store, using the
 * production hold rule itself (shouldHold + communityScopePending) — no
 * copy of the rule exists here, so an audit cannot drift from what nodes
 * actually do. Used by scripts/walkthrough-two-node.mjs (step 13) and
 * share-audit.test.ts.
 *
 * The view is the raw store (no envelope decryption). A record whose
 * community scope resolves only through a sealed parent is reported as
 * `undetermined`, not as a violation: the live node decided it with the
 * decrypted overlay, which an offline audit cannot reproduce.
 */
import type { SignedObject } from '../../hybrid/storage/types';
import type { ReplicaView } from './types';
import { resolveHead } from './heads';
import { shouldHold, communityScopePending, type ShareSelf } from './share';

/** Minimal in-memory ReplicaView over a list of stored objects. */
export function storeView(objects: SignedObject<any>[]): ReplicaView {
  const byCid = new Map(objects.map((o) => [o.cid, o]));
  const byKey = new Map<string, SignedObject<any>[]>();
  const byType = new Map<string, SignedObject<any>[]>();
  for (const o of objects) {
    const t = o.data?.type, id = o.data?.id;
    if (typeof t !== 'string') continue;
    if (!byType.has(t)) byType.set(t, []);
    byType.get(t)!.push(o);
    if (typeof id === 'string') {
      const k = `${t}|${id}`;
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k)!.push(o);
    }
  }
  const view: ReplicaView = {
    async getByCid(cid) { return byCid.get(cid); },
    async versions(type, id) { return byKey.get(`${type}|${id}`) ?? []; },
    async head(type, id) { return resolveHead(byKey.get(`${type}|${id}`) ?? []).head; },
    async heads(type, filter) {
      const ids = new Set((byType.get(type) ?? []).map((o) => o.data?.id));
      const out: SignedObject<any>[] = [];
      for (const id of ids) {
        if (typeof id !== 'string') continue;
        const h = resolveHead(byKey.get(`${type}|${id}`) ?? []).head;
        if (h && (!filter || filter(h.data))) out.push(h);
      }
      return out;
    },
    async sigchain() { throw new Error('no-genesis'); },
  };
  return view;
}

export interface ShareAuditResult {
  /** records the hold rule keeps (own, member, exempt or on-share) */
  held: number;
  /** records the hold rule would NOT keep, whose scope is final */
  violations: { cid: string; type: string }[];
  /** records not held by the raw-view rule whose scope is unresolved
   *  (a sealed or missing parent) — decided live with the overlay */
  undetermined: { cid: string; type: string }[];
}

export async function auditShare(
  objects: SignedObject<any>[], self: ShareSelf,
): Promise<ShareAuditResult> {
  const view = storeView(objects);
  const res: ShareAuditResult = { held: 0, violations: [], undetermined: [] };
  for (const o of objects) {
    const type = String(o.data?.type ?? '?');
    if (await shouldHold(o, view, self)) { res.held++; continue; }
    if (await communityScopePending(view, o.data).catch(() => false)) {
      res.undetermined.push({ cid: o.cid, type });
    } else {
      res.violations.push({ cid: o.cid, type });
    }
  }
  return res;
}
