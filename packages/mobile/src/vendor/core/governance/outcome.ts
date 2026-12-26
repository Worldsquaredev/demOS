/**
 * proposalOutcome + communityRegister (governance 5b/G): the decision
 * register is derived only — every state below is read back out of the
 * stage polls, challenge records and review windows, never stored.
 */
import { ruleChangeThreshold } from '../records/rules';
import type { ReplicaView } from '../records/types';
import type { SignedObject } from '../../hybrid/storage/types';
import { effectiveRules, proposalRules } from '../records/views';
import { evaluateBinaryDecision, type DecisionEffect } from '../records/rules';
import {
  stageOfPollId, stageTally, effectiveEnd, pollClosed, stageWindowMs,
  consentRounds, choiceTally,
} from './flow';

export type OutcomeState =
  | 'responding' | 'objection-vote' | 'voting'
  | 'adopted' | 'not-adopted'
  | 'challenged' | 'overturned' | 'confirmed' | 'kept-after-review';

export interface ProposalOutcome {
  proposalId: string;
  state: OutcomeState;
  /** Plain sentence for the register, e.g.
   *  "Adopted 12 Dec 2026 · binding · no objections · 5 of 5 responded". */
  text: string;
  effect: DecisionEffect;
  /** Effective close of the deciding poll (decision-close can move it). */
  closedAt?: number;
  responded?: { n: number; of: number };
  counts?: { for: number; against: number; ballots: number };
  objectionCount?: number;
  /** The decision as it stood before a challenge. */
  unchallenged?: { state: 'adopted' | 'not-adopted'; closedAt?: number };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDay = (ts: number) => {
  const d = new Date(ts);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

/** For share of For+Against must be strictly over the threshold —
 *  "more than half" at 50 (governance.md 5.1). */
function strictPass(
  t: { forCount: number; againstCount: number; counted: number },
  threshold: number, eligible: number, quorumPercent: number,
): boolean {
  const valid = t.forCount + t.againstCount;
  if (valid === 0) return false;
  const quorumRequired = Math.ceil((Math.max(0, eligible) * Math.max(0, quorumPercent)) / 100);
  if (t.counted < quorumRequired) return false;
  return t.forCount / valid > threshold;
}

async function closedMs(view: ReplicaView, poll: SignedObject<any>): Promise<number> {
  return effectiveEnd(view, poll);
}

export async function proposalOutcome(
  view: ReplicaView, proposalId: string, now = Date.now(),
): Promise<ProposalOutcome | null> {
  const proposal = await view.head('proposal', proposalId);
  if (!proposal) return null;
  const pd = proposal.data;
  const rules = await proposalRules(view, pd, now);
  const effect = (rules.decisionEffect ?? 'binding') as DecisionEffect;
  const polls = await view.heads('poll', (d) => d.proposalId === proposalId);
  const staged = polls.filter((p) => stageOfPollId(proposalId, p.data.id) !== null);
  const legacy = polls.filter((p) => stageOfPollId(proposalId, p.data.id) === null);
  const byStage = (s: string) =>
    staged.filter((p) => stageOfPollId(proposalId, p.data.id)?.stage === s);

  const isClosed = async (p: SignedObject<any>) =>
    pollClosed(p, await closedMs(view, p), now) ||
    p.data.status === 'CLOSED' || p.data.status === 'ARCHIVED';

  /* ---- terminal base outcome ---- */
  let base: ProposalOutcome | undefined;
  let waiting: ProposalOutcome | undefined;

  // 5c/A: superseded consent rounds never decided anything — only the
  // surviving rounds drive 'responding' and the consent outcome.
  const superseded = new Set(
    (await consentRounds(view, proposalId))
      .filter((r) => r.superseded)
      .map((r) => r.poll.data.id));
  const consentPolls = byStage('consent')
    .filter((p) => !superseded.has(p.data.id))
    .sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
  const objVotes = byStage('objection-vote');
  const votes = byStage('vote');
  const challengeVotes = byStage('challenge-vote');
  const choicePolls = byStage('choice');

  const quorum = (p: SignedObject<any>) =>
    (p.data.ruleSnapshot?.quorumPercent as number | undefined) ?? rules.quorumPercent;
  const eligible = (p: SignedObject<any>) =>
    p.data.eligibleVoterIds?.length ?? 0;

  // The last consent poll decides unless a later stage exists.
  const lastConsent = consentPolls[consentPolls.length - 1];
  const openPoll = async (list: SignedObject<any>[]) => {
    for (const p of list) if (!(await isClosed(p))) return p;
    return undefined;
  };

  const openConsent = await openPoll(consentPolls);
  if (openConsent) {
    const tally = await stageTally(view, openConsent, now);
    waiting = {
      proposalId, state: 'responding', effect,
      text: `Responding · ${tally.counted} of ${eligible(openConsent)} responded`,
      responded: { n: tally.counted, of: eligible(openConsent) },
    };
  } else if (await openPoll(objVotes)) {
    waiting = { proposalId, state: 'objection-vote', effect, text: 'Objection vote open' };
  } else if (await openPoll(choicePolls)) {
    waiting = { proposalId, state: 'voting', effect, text: 'Ranked choice open' };
  } else if (await openPoll(votes) || await openPoll(challengeVotes)) {
    waiting = { proposalId, state: 'voting', effect, text: 'Voting open' };
  }

  // The deciding poll: choice, objection vote or vote wins over
  // consent; the last consent poll wins over nothing.
  const deciding: SignedObject<any> | undefined =
    choicePolls[0] ?? votes[0] ?? objVotes[0] ?? lastConsent ?? legacy[0];
  if (deciding && await isClosed(deciding)) {
    const stage = stageOfPollId(proposalId, deciding.data.id)?.stage;
    const closedAt = await closedMs(view, deciding);
    if (stage === 'choice') {
      // 5c/D: ranked choice — Neither or no winner is not adopted; the
      // outcome names the adopted option.
      const ct = await choiceTally(view, deciding, rules, now);
      if (!ct.pending) {
        base = {
          proposalId, state: ct.adopted ? 'adopted' : 'not-adopted', effect, closedAt,
          counts: { for: 0, against: 0, ballots: ct.counted },
          text: ct.adopted
            ? `Adopted: ${ct.winnerLabel} ${fmtDay(closedAt)} · ${effect} · ranked choice, ${ct.counted} ballots, decided in round ${ct.decidedRound ?? 1}`
            : `Not adopted ${fmtDay(closedAt)} · ${effect} · ranked choice, ${ct.counted} ballots`,
        };
      }
    } else if (stage === 'consent') {
      const tally = await stageTally(view, deciding, now);
      const adopted = tally.objections.length === 0;
      base = {
        proposalId, state: adopted ? 'adopted' : 'not-adopted', effect, closedAt,
        responded: { n: tally.counted, of: eligible(deciding) },
        objectionCount: tally.objections.length,
        text: adopted
          ? `Adopted ${fmtDay(closedAt)} · ${effect} · no objections · ${tally.counted} of ${eligible(deciding)} responded`
          : `Not adopted ${fmtDay(closedAt)} · ${effect} · ${tally.objections.length} objection${tally.objections.length === 1 ? '' : 's'}`,
      };
    } else {
      const tally = await stageTally(view, deciding, now);
      if (!tally.pending) {
        const thr = (deciding.data.thresholdPercent as number | undefined)
          ?? (stage === 'objection-vote' || stage === 'challenge-vote'
            ? rules.objectionVoteThresholdPercent
            : (rules.decisionMethod === 'supermajority' || rules.decisionMethod === 'consensus-fallback'
              ? rules.supermajorityPercent : 50));
        const passed = strictPass(tally, thr / 100, eligible(deciding), quorum(deciding));
        base = {
          proposalId, state: passed ? 'adopted' : 'not-adopted', effect, closedAt,
          counts: { for: tally.forCount, against: tally.againstCount, ballots: tally.counted },
          text: `${passed ? 'Adopted' : 'Not adopted'} ${fmtDay(closedAt)} · ${effect} · ${tally.forCount} For, ${tally.againstCount} Against, ${tally.counted} ballots`,
        };
      }
    }
  }

  // Legacy stageless poll (classic communities, rule changes).
  if (!base && legacy[0] && await isClosed(legacy[0])) {
    const p = legacy[0];
    const tally = await stageTally(view, p, now);
    const closedAt = await closedMs(view, p);
    const outcome = evaluateBinaryDecision({
      forCount: tally.forCount, againstCount: tally.againstCount,
      ballotsCast: tally.counted, eligibleCount: eligible(p),
      quorumPercent: quorum(p),
      approvalThreshold: pd.ruleChange
        ? ruleChangeThreshold(pd.ruleChange, (p.data.ruleSnapshot?.ruleChangeThresholdPercent as number | undefined) ?? rules.ruleChangeThresholdPercent) / 100
        : undefined,
    });
    base = {
      proposalId, state: outcome.passed ? 'adopted' : 'not-adopted', effect, closedAt,
      counts: { for: tally.forCount, against: tally.againstCount, ballots: tally.counted },
      text: `${outcome.passed ? 'Adopted' : 'Not adopted'} ${fmtDay(closedAt)} · ${effect} · ${tally.forCount} For, ${tally.againstCount} Against, ${tally.counted} ballots`,
    };
  }

  /* ---- challenge overlays the base outcome (5b/I) ---- */
  const challenge = await view.head('challenge', `${proposalId}|challenge`);
  const challengePoll = challengeVotes[0];
  if (challenge && base && (base.state === 'adopted' || base.state === 'not-adopted')) {
    base = { ...base, unchallenged: { state: base.state, closedAt: base.closedAt } };
    if (challengePoll && await isClosed(challengePoll)) {
      const tally = await stageTally(view, challengePoll, now);
      if (!tally.pending) {
        const overturned = strictPass(
          tally, rules.objectionVoteThresholdPercent / 100,
          eligible(challengePoll), quorum(challengePoll));
        const closedAt = await closedMs(view, challengePoll);
        base = {
          ...base, closedAt,
          state: overturned ? 'overturned' : 'confirmed',
          text: overturned
            ? `Overturned by challenge ${fmtDay(closedAt)} · ${effect} · ${tally.forCount} For, ${tally.againstCount} Against`
            : `Confirmed ${fmtDay(closedAt)} · ${effect} · ${tally.forCount} For, ${tally.againstCount} Against`,
        };
      }
    } else {
      base = { ...base, state: 'challenged', text: `${base.text} · challenged` };
    }
  }

  /* ---- review window (5b/J): silence keeps the outcome ---- */
  if (base && (base.state === 'adopted' || base.state === 'confirmed') &&
      pd.reviewAt && now >= Date.parse(pd.reviewAt)) {
    const reviewPolls = await view.heads('proposal',
      (d) => d.reviewOf === proposalId && d.status === 'published');
    const deadline = Date.parse(pd.reviewAt) + stageWindowMs(rules, 'consent');
    if (reviewPolls.length === 0 && now > deadline) {
      base = { ...base, state: 'kept-after-review', text: `${base.text} · Kept after review` };
    }
  }

  return base ?? waiting ?? {
    proposalId, state: 'responding', effect, text: 'Waiting for a deciding poll',
  };
}

export interface RegisterEntry {
  proposalId: string;
  title: string;
  outcome: ProposalOutcome;
}

/** The community's decision register, newest close first — proposals
 *  still in flight are listed after the decided ones. */
export async function communityRegister(
  view: ReplicaView, communityId: string, now = Date.now(),
): Promise<RegisterEntry[]> {
  const proposals = await view.heads('proposal',
    (d) => d.communityId === communityId && d.status === 'published');
  const out: RegisterEntry[] = [];
  for (const p of proposals) {
    const outcome = await proposalOutcome(view, p.data.id, now);
    if (outcome) out.push({ proposalId: p.data.id, title: p.data.title, outcome });
  }
  return out.sort((a, b) => (b.outcome.closedAt ?? 0) - (a.outcome.closedAt ?? 0));
}

export interface DueReview {
  proposalId: string;
  title: string;
  reviewAt: string;
}

/** 5b/J: adopted outcomes past their review date with no review
 *  proposal published yet — the feed prompts "keep, change or end?"
 *  until the response window lapses into 'kept-after-review'. */
export async function dueReviews(
  view: ReplicaView, communityId: string, now = Date.now(),
): Promise<DueReview[]> {
  const rules = await effectiveRules(view, communityId, now);
  const deadline = (r: number) => r + stageWindowMs(rules, 'consent');
  const proposals = await view.heads('proposal',
    (d) => d.communityId === communityId && d.status === 'published' && !!d.reviewAt);
  const out: DueReview[] = [];
  for (const p of proposals) {
    const at = Date.parse(p.data.reviewAt);
    if (!Number.isFinite(at) || now < at) continue;
    const o = await proposalOutcome(view, p.data.id, now);
    if (!o || (o.state !== 'adopted' && o.state !== 'confirmed')) continue;
    if (now > deadline(at)) continue; // already 'kept after review'
    const reviews = await view.heads('proposal',
      (d) => d.reviewOf === p.data.id && d.status === 'published');
    if (reviews.length === 0) {
      out.push({ proposalId: p.data.id, title: p.data.title, reviewAt: p.data.reviewAt });
    }
  }
  return out;
}
