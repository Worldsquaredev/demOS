/**
 * Closed groups (owner, 2026-12-21). A creator may delete a group nobody
 * else ever joined (a final closed: 'deleted' version of the community
 * record); a group with members may be archived by a rule change
 * (archived: true, at least two-thirds), which makes it read-only.
 * Nothing new is accepted in either; leaving an archived group still works.
 */
import type { SignedObject } from '../../hybrid/storage/types';
import type { ReplicaView } from './types';
import { effectiveRules } from './views';

export type Closed = 'deleted' | 'archived' | null;

/** The group a record belongs to, when it belongs to one. */
export function recordCommunityId(d: Record<string, unknown> | undefined): string | null {
  if (!d) return null;
  if (d.type === 'community') return typeof d.id === 'string' ? d.id : null;
  return typeof d.communityId === 'string' && d.communityId !== 'global' ? d.communityId : null;
}

const ARCHIVING_TTL_MS = 5_000;
const archivingSeen = new Map<string, { at: number; has: boolean }>();
async function hasArchivingProposal(view: ReplicaView, communityId: string): Promise<boolean> {
  const byCommunity = archivingSeen;
  const hit = byCommunity.get(communityId);
  if (hit && Date.now() - hit.at < ARCHIVING_TTL_MS) return hit.has;
  const has = (await view.heads('proposal', (d) => d.communityId === communityId && d.ruleChange?.archived === true)).length > 0;
  byCommunity.set(communityId, { at: Date.now(), has });
  return has;
}

export async function communityClosed(view: ReplicaView, communityId: string, at?: number): Promise<Closed> {
  const c = await view.head('community', communityId);
  if (!c) return null;
  if (c.data?.closed === 'deleted') return 'deleted';
  // Cheap first: only a group with an archiving proposal can be archived.
  // Remembered for a few seconds, so a sync batch does not scan
  // every proposal once per record.
  if (!(await hasArchivingProposal(view, communityId))) return null;
  return (await effectiveRules(view, communityId, at)).archived ? 'archived' : null;
}

/** Why a record may no longer be written into its group, or null. */
export async function closedVerdict(obj: SignedObject<any>, view: ReplicaView): Promise<string | null> {
  const d = obj.data;
  const cid = recordCommunityId(d);
  // The community record's own versions are judged by its validator.
  if (!cid || d.type === 'community') return null;
  const closed = await communityClosed(view, cid, obj.timestamp);
  // A new archiving proposal makes a remembered "none" stale (it is
  // checked before it is stored, so forget the answer just computed too).
  if (d.type === 'proposal' && d.ruleChange?.archived === true) archivingSeen.delete(cid);
  if (!closed) return null;
  if (closed === 'archived' && d.type === 'membership' && d.status === 'left') return null;
  return 'community-closed';
}
