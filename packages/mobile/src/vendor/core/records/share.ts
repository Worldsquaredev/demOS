/**
 * M3c minimal-share replication (D31): own history full, plus a
 * deterministic share of everything else — see sealed.ts SHARE_MOD.
 *
 * Exempt from share filtering (always held): the verification spine
 * (sigchain links, community log entries, checkpoints), the identity/
 * membership layer needed to compute "member communities" at all
 * (community, membership, invite, profile, community-key), and anything
 * authored by or scoped to a community this node's account belongs to.
 * The account-review family (account-review, response, ballot, appeal
 * and account-removal) and reports whose target is an account are also
 * always held: the review validator needs the reporter's report head and
 * every evidence report, and the accused and drawn panel can only act on
 * records their node keeps. Envelopes of non-member communities ARE
 * share-filtered — ciphertext for others' groups is exactly the
 * "everything else" D31 splits.
 */
import type { SignedObject } from '../../hybrid/storage/types';
import type { ReplicaView } from './types';
import { isMember } from './views';
import { communityIdOf } from './logchain';
import { groupShare, inShare, shareIndex } from './sealed';

export const SHARE_EXEMPT_TYPES: ReadonlySet<string> = new Set([
  'sigchain-link',
  'community-log-entry',
  'log-checkpoint',
  'community',
  'membership',
  'invite',
  'profile',
  'community-key',
  'account-review',
  'account-review-response',
  'account-review-ballot',
  'account-appeal',
  'account-removal',
  'poll-key',
  'gpoll-answer',
  // ADR 076: every node must hold duty-key bindings — they authorize
  // duty-signed records and carry the share-wrap pubkeys.
  'duty-key',
]);

export interface ShareSelf {
  /** this node's did:ethr device DID (share index source) */
  did: string;
  /** this node's did:demos account (own-history / membership source) */
  accountId?: string;
  /** ADR 085: the DID whose share index decides what this node holds (its
   *  account-free network DID); defaults to `did`. */
  shareDid?: string;
}

/**
 * D31 hold decision for one synced record. Own-account records, member-
 * community records (incl. envelopes) and the exempt spine are always
 * kept. Other records of a group are kept iff the group's share
 * (groupShare) equals shareIndex(node network did), so each group is held
 * whole by the same devices (ADR 085); Global and records outside groups
 * are kept iff fnv1a32(cid) % SHARE_MOD === shareIndex(...). The account-review family and account-targeted
 * reports are likewise always kept so every node can validate the review
 * and enforce its outcome. Serving is unaffected: a node serves whatever
 * it holds regardless of share.
 */
export async function shouldHold(
  obj: SignedObject<any>,
  view: ReplicaView,
  self: ShareSelf,
): Promise<boolean> {
  const d = obj?.data ?? {};
  if (typeof d.type === 'string' && SHARE_EXEMPT_TYPES.has(d.type)) return true;
  if (d.type === 'report' && d.targetType === 'account') return true;
  const author = typeof d.authorId === 'string' ? d.authorId.toLowerCase() : '';
  const ownDids = [self.did, self.did.startsWith('did:ethr:') ? self.did.slice(9) : '']
    .map((x) => x.toLowerCase());
  if ((self.accountId && d.authorId === self.accountId) || ownDids.includes(author)) return true;
  const communityId = await communityIdOf(view, d).catch(() => undefined);
  if (self.accountId && communityId &&
      (await isMember(view, communityId, self.accountId).catch(() => false))) {
    return true;
  }
  const idx = shareIndex(self.shareDid ?? self.did);
  // ADR 085: a group's records stay together in one share; Global (one
  // very large group) and records outside groups split by cid.
  if (communityId && communityId !== 'global') return groupShare(communityId) === idx;
  return inShare(obj.cid, idx);
}

/**
 * "Can't tell yet" companion to shouldHold: true when the record carries
 * a community-scope reference (pollId, proposalId, …) whose parent head
 * is not held — the record may still prove member-scoped once the parent
 * arrives or its envelope becomes decryptable (a community-key wrap can
 * be served after the records it unlocks). Pull loops must retry such
 * records instead of permanently skipping them; a resolved communityId,
 * a held parent, or no reference at all means the share decision is
 * final. Mirrors the reference set communityIdOf consults.
 * `skippedIds` lists record ids the pull loop has already given up on
 * permanently — a parent in that set can never arrive, so the scope can
 * never resolve through it and the decision is final after all.
 */
/** The id of the record a record is scoped by (its poll, proposal,
 *  target, ...), when it names one directly; undefined otherwise. */
function scopeParentId(d: any): unknown {
  if (typeof d.communityId === 'string' && d.communityId) return undefined;
  if (d.pollId !== undefined) return d.pollId;
  if (d.electionId !== undefined) return d.electionId;
  if (d.voteKind !== undefined && d.voteId !== undefined) return d.voteId;
  if (d.proposalId !== undefined) return d.proposalId;
  if (d.suggestionId !== undefined) return d.suggestionId;
  if (d.submissionId !== undefined) return d.submissionId;
  if (d.targetType !== undefined && d.targetId !== undefined) return d.targetId;
  if (typeof d.roleId === 'string' && d.roleId) return d.roleId.split('|')[0];
  return undefined;
}

/** A record whose scope parent this pull skipped (outside the share, not a
 *  member) is skipped with it: its group cannot be resolved, so without
 *  this it fell back to the cid share and, about one time in SHARE_MOD,
 *  was "held", refused by the engine (missing parent) and retried, holding
 *  the pull cursor back. */
export function scopeParentSkipped(data: any, skippedIds?: ReadonlySet<string>): boolean {
  const id = scopeParentId(data ?? {});
  return typeof id === 'string' && !!skippedIds?.has(id);
}

export async function communityScopePending(
  view: ReplicaView,
  data: any,
  skippedIds?: ReadonlySet<string>,
): Promise<boolean> {
  const d = data ?? {};
  if (typeof d.communityId === 'string' && d.communityId) return false;
  if (d.type === 'community') return false;
  const missing = async (type: string, id: unknown): Promise<boolean> =>
    typeof id === 'string' && !skippedIds?.has(id) &&
    (await view.head(type, id).catch(() => undefined)) === undefined;
  if (d.pollId !== undefined) return missing('poll', d.pollId);
  if (d.electionId !== undefined) return missing('election', d.electionId);
  if (d.voteKind !== undefined && d.voteId !== undefined) {
    return missing(d.voteKind, d.voteId);
  }
  if (d.proposalId !== undefined) return missing('proposal', d.proposalId);
  if (d.suggestionId !== undefined) {
    if (typeof d.suggestionId !== 'string') return false;
    const sug = (await view.head('suggestion', d.suggestionId).catch(() => undefined))?.data;
    if (sug === undefined) return true;
    return communityScopePending(view, sug);
  }
  if (d.submissionId !== undefined) return missing('submission', d.submissionId);
  if (d.targetType !== undefined && d.targetId !== undefined) {
    return missing(d.targetType, d.targetId);
  }
  if (typeof d.roleId === 'string' && d.roleId) return missing('proposal', d.roleId.split('|')[0]);
  return false;
}
