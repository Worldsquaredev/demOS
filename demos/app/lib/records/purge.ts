/**
 * M6d (ADR 024, settled ADR 043): the app-side seam for sovereign
 * content-purge. `purgedCids` (shared core) decides which fingerprints
 * this node honors — only those purged by the account operating it.
 * `purgeFromNode` writes the fingerprint-only record and deletes every
 * locally held copy of the target: refuse to serve AND refuse to hold.
 *
 * Purge records carry no content. Nothing here ever reads or republishes
 * the target's body — the fingerprint is the substance.
 */
import hybridStorage from '../hybrid-storage';
import { serverView, invalidateServerView } from './server-view';
import { purgedCids, purgeEntries } from '../../../lib/core/records/purge';
import { writeRecord } from './write';
import type { SignedObject } from '../../../lib/hybrid/storage/types';

export { purgedCids, purgeEntries };

/** The account operating this node (undefined while locked). */
export function nodeAccountId(): string | undefined {
  return hybridStorage.nodeAccountId();
}

/** The fingerprint set this node honors — empty while locked. */
export async function honoredPurgedCids(): Promise<Set<string>> {
  return purgedCids(serverView, nodeAccountId());
}

export interface PurgeRequest {
  targetCid: string;
  targetType: string;
  targetId: string;
  /** True when the held target is ciphertext (a private-envelope):
   *  the engine then requires an existing member 'illegal' report. */
  sealed: boolean;
}

/**
 * Write this node's content-purge for a target and delete every held
 * copy — the addressed version and any sibling versions/envelopes of
 * the same logical record. Deleting is strictly local: peers keep
 * their own copies until their own account purges.
 * Throws RecordRejected when the engine refuses the purge record.
 */
export async function purgeFromNode(req: PurgeRequest): Promise<SignedObject<any>> {
  const accountId = nodeAccountId();
  if (!accountId) throw new Error('device-locked');
  const signed = await writeRecord({
    type: 'content-purge',
    id: `content-purge|${req.targetCid}|${accountId}`,
    targetCid: req.targetCid,
    targetType: req.targetType,
    targetId: req.targetId,
    category: 'illegal',
    sealed: req.sealed,
  });
  // Refuse to hold: the fingerprinted record and every stored version
  // of the same logical record (delete is by stored cid; tombstones are
  // local only and never sync).
  const doomed = new Set<string>([req.targetCid]);
  for (const o of await hybridStorage.queryRaw<any>({ type: req.targetType })) {
    if (o.data?.id === req.targetId) doomed.add(o.cid);
  }
  if (req.sealed) {
    // Sealed targets live inside private-envelopes: delete every held
    // envelope whose projection is this record — member nodes can map
    // ciphertext to plaintext; opaque envelopes stay (they are shared
    // ciphertext, not this content's plaintext).
    const { projectEnvelope } = await import('./envelopes');
    for (const env of await hybridStorage.queryRaw({ type: 'private-envelope' })) {
      const proj = await projectEnvelope(env).catch(() => null);
      if (proj && proj.data?.type === req.targetType && proj.data?.id === req.targetId) {
        doomed.add(env.cid);
      }
    }
  }
  for (const cid of doomed) {
    await hybridStorage.delete(cid).catch(() => {});
  }
  invalidateServerView();
  return signed;
}
