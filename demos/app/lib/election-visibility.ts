import { communityStorage } from '@/lib/hybrid-storage-community';
import { effectiveElectionStatus } from '@/lib/community-election';

// The one election visibility rule, shared by the list endpoint
// (/api/elections), the detail endpoint (/api/elections/[id]), the
// candidates and results sub-resources, and the elections embedded in
// the community detail response — the election twin of
// lib/poll-visibility's canViewPoll:
//   - drafts (wall-clock DRAFT) are workspace records: visible to the
//     creator and current community members;
//   - public elections are visible to everyone;
//   - private non-draft elections are visible to the creator, to the
//     snapshotted electorate (eligibleVoterIds), and — for elections
//     recorded before snapshots existed (no eligibleVoterIds field at
//     all) — to current members of the election's community.
// An empty eligibleVoterIds array is a real snapshot of an empty
// electorate, not a legacy record: only the creator sees those.
export async function canViewElection(
  election: any,
  userId: string | null | undefined,
  isCommunityMember?: (communityId: string) => Promise<boolean>,
  now: number = Date.now()
): Promise<boolean> {
  const memberOf = (communityId: string | null | undefined) => {
    if (!communityId || !userId) return Promise.resolve(false);
    return isCommunityMember
      ? isCommunityMember(communityId)
      : communityStorage.isMember(communityId, userId).catch(() => false);
  };

  if (effectiveElectionStatus(election, now) === 'DRAFT') {
    return !!userId && (election?.createdBy === userId || (await memberOf(election?.communityId)));
  }
  if (election?.isPublic) return true;
  if (!userId) return false;
  if (election.createdBy === userId) return true;
  if (Array.isArray(election.eligibleVoterIds)) {
    return election.eligibleVoterIds.includes(userId);
  }
  return memberOf(election.communityId);
}
