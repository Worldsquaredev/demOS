import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { electionStorage } from '@/lib/hybrid-storage-election';
import { canViewElection } from '@/lib/election-visibility';
import { computeElectionTally } from '@/lib/election-results';

// GET /api/elections/[electionId]/tally - Public recount: every counted
// ballot cid (the receipts), the digest over them, and the totals the
// results route reports. No voter ids.
export async function GET(
  request: Request,
  { params }: { params: Promise<{ electionId: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id ?? session?.user?.email ?? null;

    const { electionId } = await params;
    const election = await electionStorage.get(electionId);
    if (!election) {
      return NextResponse.json({ error: 'Election not found' }, { status: 404 });
    }

    // Same read-access check as the election detail route.
    if (!(await canViewElection(election, userId))) {
      return NextResponse.json({ error: 'Election not found' }, { status: 404 });
    }

    const { serverView } = await import('@/lib/records/server-view');

    // M4b: anonymous election recounts ballot-key records — same shape
    // as the poll tally route.
    if (election.anonymous === true) {
      const { anonTally } = await import('../../../../../lib/core/voting/anon');
      const { anonBlock } = await import('@/lib/voting/anon-block');
      const { logPosition } = await import('../../../../../lib/core/records/logchain');
      const { sha256 } = await import('@noble/hashes/sha256');
      const { bytesToHex, utf8ToBytes } = await import('@noble/hashes/utils');
      const now = Date.now();
      const tally = await anonTally(serverView, 'election', election.id, now);
      const choiceByCid = new Map(tally.choices.map((c) => [c.cid, c]));
      const heads = await serverView.heads('anon-ballot',
        (d) => d.voteKind === 'election' && d.voteId === election.id);
      const counted: { cid: string; logSeq: number | null; selections?: string[]; ranking?: string[] }[] = [];
      for (const h of heads) {
        if (h.data.withdrawn === true) continue;
        const c = choiceByCid.get(h.cid);
        counted.push({
          cid: h.cid,
          logSeq: election.communityId
            ? await logPosition(serverView, election.communityId, h.cid).catch(() => null)
            : null,
          ...(c ? { selections: c.selections, ranking: c.ranking } : {}),
        });
      }
      counted.sort((a, b) => a.cid.localeCompare(b.cid));
      const digest = bytesToHex(sha256(utf8ToBytes(counted.map((c) => c.cid).join('\n'))));
      const ballots = tally.choices.map((c) => ({
        single: c.selections?.[0], multiple: c.selections, ranked: c.ranking,
      }));
      const { totalVotes, tallyResult, candidateMap } =
        await computeElectionTally(election, { ballots });
      const anon = await anonBlock('election', election.id, userId, now);
      return NextResponse.json({
        id: election.id,
        counted,
        digest,
        ballotsCounted: counted.length,
        logged: counted.filter((c) => c.logSeq !== null).length,
        unlogged: counted.filter((c) => c.logSeq === null).length,
        totals: {
          totalVotes,
          method: tallyResult?.method ?? null,
          winners: tallyResult?.winners ?? [],
          tied: tallyResult?.tied ?? [],
          explanation: tallyResult?.explanation,
          rounds: tallyResult?.rounds ?? [],
          results: (tallyResult?.results ?? []).map((r: any) => ({
            ...r,
            candidate: candidateMap.get(r.candidateId) || { id: r.candidateId },
            percentage: totalVotes > 0 ? Math.round((r.votes / totalVotes) * 100 * 100) / 100 : 0,
          })),
        },
        anon,
      });
    }

    const { countedBallots } = await import('../../../../../lib/core/records/inclusion');
    const { counted, digest } = await countedBallots(serverView, 'election', electionId);

    const { totalVotes, tallyResult, candidateMap } = await computeElectionTally(election);
    if (!tallyResult) {
      return NextResponse.json({ error: 'Invalid election type' }, { status: 400 });
    }

    return NextResponse.json({
      id: election.id,
      counted,
      digest,
      ballotsCounted: counted.length,
      logged: counted.filter((c) => c.logSeq !== null).length,
      unlogged: counted.filter((c) => c.logSeq === null).length,
      totals: {
        totalVotes,
        method: tallyResult.method,
        winners: tallyResult.winners,
        tied: tallyResult.tied,
        explanation: tallyResult.explanation,
        rounds: tallyResult.rounds,
        results: tallyResult.results.map((r: any) => ({
          ...r,
          candidate: candidateMap.get(r.candidateId) || { id: r.candidateId },
          percentage: totalVotes > 0 ? Math.round((r.votes / totalVotes) * 100 * 100) / 100 : 0,
        })),
      },
    });
  } catch (error) {
    console.error('Failed to tally election:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
