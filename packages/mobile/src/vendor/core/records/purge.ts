/**
 * M6d (ADR 024, settled ADR 043): per-node sovereign refuse/purge of
 * illegal content. A `content-purge` record is a public, attributed
 * attestation carrying ONLY a fingerprint (the target record's CID),
 * its logical type/id, and the category — never the content itself.
 *
 * Sovereignty: a node honors ONLY purges authored by the account
 * operating that node. Every node's purges are visible in the shared
 * ledger — they inform, they never compel.
 */
import type { SignedObject } from '../../hybrid/storage/types';
import type { ReplicaView } from './types';

/** The fingerprint set this node honors: targetCids of live purge
 *  records authored by `nodeAccountId`. Other accounts' purges are
 *  deliberately excluded — they are ledger information, not orders. */
export async function purgedCids(
  view: ReplicaView,
  nodeAccountId: string | undefined | null,
): Promise<Set<string>> {
  if (!nodeAccountId) return new Set();
  const purges = await view.heads('content-purge', (d) => d.authorId === nodeAccountId);
  return new Set(
    purges
      .map((p) => (p.data as { targetCid?: unknown }).targetCid)
      .filter((c): c is string => typeof c === 'string'),
  );
}

/** Every purge entry — all nodes', attributed — for the public
 *  moderation ledger. Callers render fingerprint rows only; the purge
 *  records carry no content to leak. */
export async function purgeEntries(view: ReplicaView): Promise<SignedObject<any>[]> {
  return view.heads('content-purge');
}
