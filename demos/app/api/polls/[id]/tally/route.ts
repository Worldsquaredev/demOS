import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { pollStorage, voteStorage } from '@/lib/hybrid-storage-poll-vote';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { canViewPoll } from '@/lib/poll-visibility';
import { computePollResults } from '@/lib/poll-results';

// GET /api/polls/[id]/tally - Public recount: every counted ballot cid
// (the receipts), the digest over them, and the totals the detail route
// reports — anyone who can see the poll can recount it. No voter ids.
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id ?? session?.user?.email;

    const poll = await pollStorage.get((await params).id);
    if (!poll) {
      return NextResponse.json({ error: 'Poll not found' }, { status: 404 });
    }

    // Same read-access check as the poll detail route.
    const visible = await canViewPoll(poll, userId, (communityId) =>
      userId ? communityStorage.isMember(communityId, userId).catch(() => false) : Promise.resolve(false)
    );
    if (!visible) {
      return NextResponse.json({ error: 'Poll not found' }, { status: 404 });
    }

    const { serverView } = await import('@/lib/records/server-view');

    // M4b: an anonymous poll recounts ballot-key records — cids and log
    // positions; choices only surface once the vote is closed AND the
    // ballot was unlocked by a reveal or a share threshold.
    if (poll.anonymous === true) {
      const { anonTally, anonPollVotes } = await import('../../../../../lib/core/voting/anon');
      const { anonBlock } = await import('@/lib/voting/anon-block');
      const { logPosition } = await import('../../../../../lib/core/records/logchain');
      const { sha256 } = await import('@noble/hashes/sha256');
      const { bytesToHex, utf8ToBytes } = await import('@noble/hashes/utils');
      const now = Date.now();
      const tally = await anonTally(serverView, 'poll', poll.id, now);
      const choiceByCid = new Map(tally.choices.map((c) => [c.cid, c]));
      const heads = await serverView.heads('anon-ballot',
        (d) => d.voteKind === 'poll' && d.voteId === poll.id);
      const counted: { cid: string; logSeq: number | null; selections?: string[]; ranking?: string[] }[] = [];
      for (const h of heads) {
        if (h.data.withdrawn === true) continue;
        const c = choiceByCid.get(h.cid);
        counted.push({
          cid: h.cid,
          logSeq: poll.communityId
            ? await logPosition(serverView, poll.communityId, h.cid).catch(() => null)
            : null,
          ...(c ? { selections: c.selections, ranking: c.ranking } : {}),
        });
      }
      counted.sort((a, b) => a.cid.localeCompare(b.cid));
      const digest = bytesToHex(sha256(utf8ToBytes(counted.map((c) => c.cid).join('\n'))));
      const totals = tally.phase === 'closed'
        ? await computePollResults(poll, anonPollVotes(tally.choices), { skipEligibleVoterFilter: true })
        : { totalVotes: tally.ballots, rankedResult: null, governanceOutcome: null, ruleApplied: false,
            options: (poll.options ?? []).map((o: any) => ({ ...o, voteCount: null })) };
      const anon = await anonBlock('poll', poll.id, userId, now);
      return NextResponse.json({
        id: poll.id,
        counted,
        digest,
        ballotsCounted: counted.length,
        logged: counted.filter((c) => c.logSeq !== null).length,
        unlogged: counted.filter((c) => c.logSeq === null).length,
        totals,
        anon,
      });
    }

    const { countedBallots } = await import('../../../../../lib/core/records/inclusion');
    const { counted, digest } = await countedBallots(serverView, 'poll', poll.id);

    const pollVotes = (await voteStorage.getAll()).filter((v: any) => v.pollId === poll.id);
    const totals = await computePollResults(poll, pollVotes);

    return NextResponse.json({
      id: poll.id,
      counted,
      digest,
      ballotsCounted: counted.length,
      logged: counted.filter((c) => c.logSeq !== null).length,
      unlogged: counted.filter((c) => c.logSeq === null).length,
      totals,
    });
  } catch (error) {
    console.error('Failed to tally poll:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
