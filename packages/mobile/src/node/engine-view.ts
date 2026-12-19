/**
 * ReplicaView over the mobile node's storage for the shared validation
 * engine (vendor/core/records). Read-only: the engine never writes.
 */
import type { SignedObject } from '../vendor/hybrid/storage/types';
import type { ReplicaView } from '../vendor/core/records/types';
import { resolveHead } from '../vendor/core/records/heads';
import { loadSigchain } from './account';

interface ObjectStore {
  get(cid: string): Promise<SignedObject<unknown> | undefined>;
  query<T = unknown>(opts: unknown): Promise<SignedObject<T>[]>;
}

export function makeEngineView(storage: ObjectStore): ReplicaView {
  const versions = (type: string, id: string) =>
    storage
      .query<any>({ type } as never)
      .then((rs) => rs.filter((r) => (r.data as { id?: string })?.id === id));

  const head = async (type: string, id: string) =>
    resolveHead(await versions(type, id)).head;

  const heads = async (type: string, filter?: (d: unknown) => boolean) => {
    const all = await storage.query<any>({ type } as never);
    const byId = new Map<string, SignedObject<any>[]>();
    for (const r of all) {
      const id = (r.data as { id?: string })?.id;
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
  };

  return {
    getByCid: (cid) => storage.get(cid).catch(() => undefined),
    versions,
    head,
    heads,
    sigchain: (accountId) => loadSigchain(accountId),
    // ALL versions authored by an account (rate limits, memberPubKeys).
    byAuthor: async (authorId: string, since?: number) =>
      (await storage.query<any>({} as never)).filter((o) =>
        (o.data as { authorId?: string })?.authorId === authorId &&
        (since === undefined || (o.timestamp ?? 0) > since)),
  };
}
