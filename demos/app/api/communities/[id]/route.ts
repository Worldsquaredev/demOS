import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { proposalStorage } from '@/lib/hybrid-storage-proposal';
import { pollStorage } from '@/lib/hybrid-storage-poll-vote';
import { effectiveElectionStatus } from '@/lib/community-election';
import { electionStorage } from '@/lib/hybrid-storage-election';
import { canViewPoll } from '@/lib/poll-visibility';
import { canViewElection } from '@/lib/election-visibility';
import { prisma } from '@/lib/prisma';
import { effectiveRules, effectiveRuleOverrides, isMember as viewIsMember, placeOf } from '../../../../lib/core/records/views';
import { placeAdvisoryNotice } from '../../../../lib/core/records/rules';
import { growthSuggestions } from '../../../../lib/core/governance/growth';
import { dueReviews } from '../../../../lib/core/governance/outcome';
import { communityRegister } from '../../../../lib/core/governance/outcome';
import { communityLinks } from '../../../../lib/core/governance/links';
import { serverView } from '@/lib/records/server-view';
import { communityClosed } from '../../../../lib/core/records/closed';
import { RecordRejected } from '@/lib/records/write';

// Record-level projections for the community detail response.
// Identity-bearing fields (author ids, emails, embedded inviter
// records, CRDT internals) are stripped for every viewer; the display
// name is all the page needs.
const projectProposal = (p: any) => {
  const { cid: _c, vectorClock: _v, timestamp: _t, author, collaborators, ...rest } = p;
  return {
    ...rest,
    author: author ? { name: author.name ?? null } : null,
    collaborators: (collaborators ?? []).map((c: any) => {
      const { invitedBy: _i, invitedById: _iid, email: _e, userEmail: _ue, ...cRest } = c;
      return cRest;
    }),
  };
};

// GET /api/communities/[id] - Community detail + its proposals and polls
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const community = await communityStorage.get(id);
    if (!community) {
      return NextResponse.json({ error: 'Community not found' }, { status: 404 });
    }

    // Record-level visibility: proposals still show every record to
    // members (their visibility model is status-only), while polls and
    // elections apply their own per-record rules — membership never
    // bypasses a draft's creator-only rule or a private record's
    // electorate snapshot. Outsiders see only public non-draft records.
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id ?? session?.user?.email ?? null;
    const canSeeAll =
      !!userId &&
      // Global: every signed-in account is a member by definition (ADR 021/040).
      (id === 'global' || community.createdById === userId || (community.memberIds ?? []).includes(userId));
    const isMember = async () => !!userId && communityStorage.isMember(id, userId);

    const [proposals, polls, elections, users] = await Promise.all([
      proposalStorage.getAll().catch(() => []),
      pollStorage.getAll().catch(() => []),
      electionStorage.getAll().catch(() => []),
      prisma.user.findMany().catch(() => []),
    ]);
    const profiles = new Map(users.map((user: any) => [user.id, user]));
    const members = community.memberIds.map((memberId) => {
      const profile: any = profiles.get(memberId);
      return {
        id: memberId,
        name: profile?.name || null,
        image: profile?.image || null,
      };
    });

    // A proposal with no status is an unpublished draft (creation never
    // sets one) — outsiders see only records an author moved forward.
    const visibleProposals = proposals
      .filter((p: any) => p.communityId === id)
      .filter((p: any) => canSeeAll || (p.status && p.status !== 'draft'))
      .map(projectProposal);

    // Same poll rule as /api/polls, applied uniformly — a member does
    // not see another creator's draft nor a private poll whose
    // electorate snapshot excludes them.
    const communityPolls = polls.filter((p: any) => p.communityId === id);
    const visiblePolls = [];
    for (const p of communityPolls) {
      if (await canViewPoll(p, userId, isMember)) {
        // Eligible-voter snapshots are internal — strip the ids, keep
        // the count and rule snapshot for display/enforcement.
        const { eligibleVoterIds: _eligible, ...poll } = p;
        visiblePolls.push(poll);
      }
    }

    // Same election rule as /api/elections, applied before the
    // electorate fields are stripped: drafts for creator/members,
    // private non-drafts for creator / snapshotted electorate / legacy
    // members, public for all.
    const visibleElections = [];
    for (const e of elections) {
      if (e.communityId !== id) continue;
      if (!(await canViewElection(e, userId, isMember))) continue;
      const { eligibleVoterIds: _e, cid: _c, vectorClock: _v, timestamp: _t, statusHistory: _h, ...rest } = e;
      visibleElections.push({
        ...rest,
        status: effectiveElectionStatus(rest),
        // Pending nominations are confidential to the nominee and the
        // election creator — same rule as the election list/detail.
        candidates: (rest.candidates ?? [])
          .filter((c: any) => c.approved || e.createdBy === userId)
          .map(({ userId: _u, approvedBy: _a, ...c }: any) => c),
      });
    }

    const { vectorClock, timestamp, cid, ...data } = community;
    const rules = await effectiveRules(serverView, id).catch(() => null);
    // Keys actually changed by adopted rule-change votes — the resolved
    // book always carries every key, so it cannot tell "(adopted rule)"
    // from "(default)".
    const ruleOverrides = await effectiveRuleOverrides(serverView, id).catch(() => null);
    // Growth suggestions are member-facing only (ADR 066).
    const growth = canSeeAll
      ? await growthSuggestions(serverView, id, Date.now()).catch(() => [])
      : [];
    const myInvite = userId ? await communityStorage.activeInvite?.(id, userId) ?? null : null;
    // Round three (ADR 079): place groups are advisory with fixed rules.
    const place = await placeOf(serverView, id).catch(() => null);
    return NextResponse.json({
      ...data,
      place: place ? { ...place, notice: placeAdvisoryNotice(place.name) } : null,
      rules: rules ?? undefined,
      ruleOverrides: ruleOverrides ?? {},
      growthSuggestions: growth,
      links: id !== 'global' && (canSeeAll || community.visibility !== 'private')
        ? await communityLinks(serverView, id).catch(() => undefined)
        : undefined,
      // 5b/G: the derived decision register (newest close first).
      register: canSeeAll
        ? await communityRegister(serverView, id, Date.now()).catch(() => [])
        : [],
      // 5b/J: adopted decisions past their review date.
      dueReviews: canSeeAll
        ? await dueReviews(serverView, id, Date.now()).catch(() => [])
        : [],
      myInvite: !!myInvite,
      // 'archived': read-only (owner, 2026-12-21).
      closed: id === 'global' ? null : await communityClosed(serverView, id).catch(() => null),
      // The creator may delete the group while nobody else ever joined.
      canDelete: !!userId && id !== 'global' && community.ownerId === userId &&
        (await serverView.heads('membership', (m: any) => m.communityId === id && m.accountId !== userId)).length === 0,
      memberCount: community.memberIds.length,
      // Names and avatars are public community identity. Email addresses,
      // account metadata, and raw profile records are never returned.
      members,
      proposals: visibleProposals,
      polls: visiblePolls,
      elections: visibleElections,
    });
  } catch (error) {
    console.error('Error fetching community:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

// DELETE /api/communities/[id] — the creator deletes a group nobody else
// ever joined (owner, 2026-12-21). A group with members is archived by a
// two-thirds rule change instead.
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id ?? session?.user?.email;
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await params;
  if (id === 'global') return NextResponse.json({ error: 'reserved-id' }, { status: 403 });
  try {
    const done = await communityStorage.remove(id);
    if (!done) return NextResponse.json({ error: 'Community not found' }, { status: 404 });
    return NextResponse.json({ deleted: true });
  } catch (e) {
    if (e instanceof RecordRejected) return NextResponse.json({ error: e.reason }, { status: 403 });
    console.error('Error deleting community:', e);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
