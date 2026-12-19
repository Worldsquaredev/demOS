import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { electionStorage } from '@/lib/hybrid-storage-election';
import { canViewElection } from '@/lib/election-visibility';
import { computeElectionTally } from '@/lib/election-results';

// All counting goes through the shared decision engine via
// lib/election-results — the same computation the public recount route
// (…/tally) exposes.

// GET /api/elections/[electionId]/results - Get election results
export async function GET(
  request: Request,
  { params }: { params: Promise<{ electionId: string }> }
) {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id ?? session?.user?.email ?? null;
  const isAdmin = session?.user?.role === 'ADMIN';

  try {
    const { electionId } = await params;
    const election = await electionStorage.get(electionId);
    if (!election) {
      return NextResponse.json({ error: 'Election not found' }, { status: 404 });
    }

    // Results share the election's visibility: a private vote's outcome
    // is not public either (lib/election-visibility).
    if (!(await canViewElection(election, userId))) {
      return NextResponse.json({ error: 'Election not found' }, { status: 404 });
    }

    const now = new Date();
    const isElectionEnded = now > new Date(election.endDate) || election.status === 'COMPLETED';
    if (!isElectionEnded && !isAdmin) {
      return NextResponse.json(
        { error: 'Results are not available until the election ends' },
        { status: 403 }
      );
    }

    // M4b: anonymous election — while open there is nothing to tally
    // (choices sealed); after end, results come from unlocked choices
    // (eligibility enforced by the blind-token round).
    if (election.anonymous === true) {
      const { serverView } = await import('@/lib/records/server-view');
      const { anonTally } = await import('../../../../../lib/core/voting/anon');
      const { anonBlock } = await import('@/lib/voting/anon-block');
      const nowMs = Date.now();
      const tally = await anonTally(serverView, 'election', election.id, nowMs);
      const anon = await anonBlock('election', election.id, userId, nowMs);
      if (tally.phase !== 'closed') {
        return NextResponse.json({
          electionId: election.id,
          totalVotes: tally.ballots,
          method: null, winners: [], tied: [], results: [], rounds: [],
          anon,
          calculatedAt: new Date(),
        });
      }
      const ballots = tally.choices.map((c) => ({
        single: c.selections?.[0],
        multiple: c.selections,
        ranked: c.ranking,
      }));
      const { totalVotes, tallyResult, candidateMap } =
        await computeElectionTally(election, { ballots });
      return NextResponse.json({
        electionId: election.id,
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
        anon,
        calculatedAt: new Date(),
      });
    }

    const { totalVotes, tallyResult, candidateMap } = await computeElectionTally(election);
    if (!tallyResult) {
      return NextResponse.json({ error: 'Invalid election type' }, { status: 400 });
    }

    return NextResponse.json({
      electionId: election.id,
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
      calculatedAt: new Date(),
    });
  } catch (error) {
    console.error('Failed to calculate results:', error);
    return NextResponse.json(
      { error: 'Internal server error', details: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
