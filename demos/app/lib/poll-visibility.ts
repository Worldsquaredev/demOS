import { communityStorage } from '@/lib/hybrid-storage-community';

// The one poll visibility rule, shared by the list endpoint
// (/api/polls), the detail endpoint (/api/polls/[id]), and the polls
// embedded in the community detail response:
//   - drafts are visible to their creator only;
//   - public polls are visible to everyone;
//   - private polls are visible to the creator, to the snapshotted
//     electorate (eligibleVoterIds), and — for polls recorded before
//     snapshots existed (no eligibleVoterIds field at all) — to current
//     members of the poll's community.
// An empty eligibleVoterIds array is a real snapshot of an empty
// electorate, not a legacy record: only the creator sees those.
export async function canViewPoll(
  poll: any,
  userId: string | null | undefined,
  isCommunityMember?: (communityId: string) => Promise<boolean>
): Promise<boolean> {
  if (poll?.status === 'DRAFT') {
    return !!userId && poll.createdById === userId;
  }
  if (poll?.isPublic) return true;
  if (!userId) return false;
  if (poll.createdById === userId) return true;
  if (Array.isArray(poll.eligibleVoterIds)) {
    return poll.eligibleVoterIds.includes(userId);
  }
  if (poll.communityId) {
    const member = isCommunityMember
      ? await isCommunityMember(poll.communityId)
      : await communityStorage.isMember(poll.communityId, userId).catch(() => false);
    return !!member;
  }
  return false;
}
