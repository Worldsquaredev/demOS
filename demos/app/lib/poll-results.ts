/**
 * Shared poll totals — the exact computation GET /api/polls/[id] uses,
 * extracted so the public recount route (…/tally) returns identical
 * totals. Input is the poll record plus its per-option votes (the
 * ballot-expansion shape: { userId, optionId, rank }).
 */
import { communityStorage } from './hybrid-storage-community';
import {
  evaluateBinaryDecision, resolveCommunityRules,
} from './community-governance';
import { rankedChoice } from './decisions';

export async function computePollResults(
  poll: any, pollVotes: any[],
  opts: { skipEligibleVoterFilter?: boolean } = {},
) {
  // Ranked-choice polls count on the shared engine: group each voter's
  // per-option votes into an ordered ballot. Voter ids are used only to
  // group ballots — never exposed.
  let rankedResult = null;
  if (poll.type === 'RANKED_CHOICE' && pollVotes.length > 0) {
    const byVoter = new Map<string, any[]>();
    for (const v of pollVotes) {
      byVoter.set(v.userId, [...(byVoter.get(v.userId) ?? []), v]);
    }
    const ballots = [...byVoter.values()].map((vs) => ({
      ranked: [...vs]
        .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
        .map((v) => v.optionId),
    }));
    const tally = rankedChoice(ballots, {
      candidateIds: (poll.options ?? []).map((o: any) => o.id),
    });
    rankedResult = {
      winners: tally.winners,
      tied: tally.tied,
      explanation: tally.explanation,
      rounds: tally.rounds,
    };
  }

  // For/Against decisions get a governance outcome: quorum and the
  // approval threshold are the ones snapshotted when voting opened.
  // `passed` is meaningful only once voting has ended.
  let governanceOutcome = null;
  let ruleApplied = false;
  const forOpt = (poll.options ?? []).find((o: any) => o.text === 'For');
  const againstOpt = (poll.options ?? []).find((o: any) => o.text === 'Against');
  if (forOpt && againstOpt) {
    // Only ballots from the snapshotted electorate count. Anonymous
    // polls pass skipEligibleVoterFilter: eligibility is enforced by the
    // blind-token round, and vote rows carry ballot cids, not voter ids.
    const eligibleVotes = Array.isArray(poll.eligibleVoterIds) && !opts.skipEligibleVoterFilter
      ? pollVotes.filter((v: any) => poll.eligibleVoterIds.includes(v.userId))
      : pollVotes;
    const byVoter = new Map<string, any>();
    for (const v of eligibleVotes) if (!byVoter.has(v.userId)) byVoter.set(v.userId, v);
    const forCount = [...byVoter.values()].filter((v) => v.optionId === forOpt.id).length;
    const againstCount = [...byVoter.values()].filter((v) => v.optionId === againstOpt.id).length;
    const ended =
      poll.status === 'CLOSED' ||
      poll.status === 'ARCHIVED' ||
      (!!poll.endDate && new Date(poll.endDate).getTime() <= Date.now());
    let eligibleCount = typeof poll.eligibleVoterCount === 'number' ? poll.eligibleVoterCount : null;
    let quorumPercent = typeof poll.ruleSnapshot?.quorumPercent === 'number' ? poll.ruleSnapshot.quorumPercent : null;
    // The engine's adoption verdict (effectiveRules) uses the threshold
    // snapshotted when voting opened — the outcome shown here must match
    // it or the page would call an unadopted change "Adopted".
    let ruleChangeThreshold = (poll.ruleSnapshot?.ruleChangeThresholdPercent as number | undefined) ?? null;
    const community = poll.communityId
      ? await communityStorage.get(poll.communityId).catch(() => null)
      : null;
    if (community) {
      const resolved = resolveCommunityRules(community.memberIds?.length ?? 0, (community as any).rules);
      eligibleCount = eligibleCount ?? community.memberIds?.length ?? 0;
      quorumPercent = quorumPercent ?? resolved.quorumPercent;
      ruleChangeThreshold = ruleChangeThreshold ?? resolved.ruleChangeThresholdPercent;
    }
    const approvalThresholdPercent = poll.ruleProposal ? ruleChangeThreshold ?? 67 : undefined;
    const outcome = evaluateBinaryDecision({
      forCount,
      againstCount,
      ballotsCast: byVoter.size,
      eligibleCount: eligibleCount ?? 0,
      quorumPercent: quorumPercent ?? 0,
      approvalThreshold: approvalThresholdPercent === undefined ? undefined : approvalThresholdPercent / 100,
    });
    governanceOutcome = { ...outcome, approvalThresholdPercent, ended, forCount, againstCount, ballotsCast: byVoter.size, passed: ended ? outcome.passed : null };
    // Rule changes take effect the moment a passed vote closes — the
    // derived rulebook needs no apply step, so a closed, passed
    // rule-change poll's change is already in effect.
    ruleApplied = !!poll.ruleProposal && ended && outcome.passed;
  }

  return {
    totalVotes: pollVotes.length,
    rankedResult,
    governanceOutcome,
    ruleApplied,
    options: (poll.options ?? []).map((o: any) => ({
      ...o,
      voteCount: pollVotes.filter((v: any) => v.optionId === o.id).length,
    })),
  };
}
