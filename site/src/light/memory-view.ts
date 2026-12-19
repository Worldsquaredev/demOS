/**
 * In-memory ReplicaView for the shared validation engine — the browser
 * light client's only "database". Nothing here touches storage; the
 * site saves nothing by design.
 */
import type { SignedObject } from '../../../demos/lib/hybrid/storage/types';
import type { ReplicaView } from '../../../demos/lib/core/records/types';
import { resolveHead } from '../../../demos/lib/core/records/heads';
import { resolveSigchain, SigchainError } from '../../../demos/lib/core/identity/sigchain';
import type { SigchainLinkData } from '../../../demos/lib/core/identity/types';

const typeOf = (o: SignedObject<any>) => (o?.data as { type?: string } | undefined)?.type;
const idOf = (o: SignedObject<any>) => (o?.data as { id?: string } | undefined)?.id;

export function memoryView(records: SignedObject<any>[]): ReplicaView {
  return {
    getByCid: async (cid) => records.find((r) => r.cid === cid),

    versions: async (type, id) =>
      records.filter((r) => typeOf(r) === type && idOf(r) === id),

    head: async (type, id) =>
      resolveHead(records.filter((r) => typeOf(r) === type && idOf(r) === id)).head,

    heads: async (type, filter) => {
      const byId = new Map<string, SignedObject<any>[]>();
      for (const r of records) {
        if (typeOf(r) !== type) continue;
        const id = idOf(r);
        if (!id) continue;
        const list = byId.get(id) ?? [];
        list.push(r);
        byId.set(id, list);
      }
      const out: SignedObject<any>[] = [];
      for (const vs of byId.values()) {
        const h = resolveHead(vs).head;
        if (h && (!filter || filter(h.data))) out.push(h);
      }
      return out;
    },

    sigchain: async (accountId) => {
      const links = records
        .filter((r) => typeOf(r) === 'sigchain-link' &&
          (r.data as SigchainLinkData).accountId === accountId)
        .sort((a, b) => ((a.data as SigchainLinkData).seq ?? 0) - ((b.data as SigchainLinkData).seq ?? 0));
      if (!links.length) throw new SigchainError('no-genesis');
      return resolveSigchain(links as SignedObject<SigchainLinkData>[]);
    },

    byAuthor: async (authorId, since) =>
      records.filter((o) =>
        (o.data as { authorId?: string })?.authorId === authorId &&
        (since === undefined || (o.timestamp ?? 0) > since)),
  };
}
