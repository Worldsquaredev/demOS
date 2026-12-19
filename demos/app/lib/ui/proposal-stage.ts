import type { Stage } from '@/components/ds/stage-tracker';

export interface LinkedVote {
  id?: string;
  status?: string;
  endDate?: string | null;
}

export type ProposalPhase = 'needs-second' | 'ready' | 'voting' | 'closed';

export const PHASE_LABEL: Record<ProposalPhase, string> = {
  'needs-second': 'Needs a second',
  ready: 'Ready for a vote',
  voting: 'Vote open',
  closed: 'Vote closed',
};

const isClosed = (v: LinkedVote, now: number) =>
  v.status === 'CLOSED' || v.status === 'ARCHIVED' || (!!v.endDate && new Date(v.endDate).getTime() < now);

/**
 * Where a proposal is in the real workflow: shared → seconded → put to a
 * For/Against vote → vote closed. Derived only from stored data.
 */
export function proposalPhase(
  { seconds = [], secondsRequired = 1, votes = [] }: { seconds?: string[]; secondsRequired?: number; votes?: LinkedVote[] },
  now: number = Date.now()
): ProposalPhase {
  const vote = votes[0];
  if (vote) return isClosed(vote, now) ? 'closed' : 'voting';
  return seconds.length >= secondsRequired ? 'ready' : 'needs-second';
}

export function proposalStages(phase: ProposalPhase): Stage[] {
  const order: ProposalPhase[] = ['needs-second', 'ready', 'voting', 'closed'];
  const at = order.indexOf(phase);
  return [
    { label: 'Proposed', state: 'complete' },
    { label: 'Seconded', state: at >= 1 ? 'complete' : 'current' },
    { label: 'Voting', state: at >= 3 ? 'complete' : at >= 1 ? 'current' : 'upcoming' },
    { label: 'Closed', state: at >= 3 ? 'complete' : 'upcoming' },
  ];
}

/** Friendly context for votes that come from the governance flows. */
export function voteKind(proposalId?: string | null): 'rules' | 'removal' | 'proposal' | 'poll' {
  if (!proposalId) return 'poll';
  if (proposalId.startsWith('rules:')) return 'rules';
  if (proposalId.startsWith('moderation:')) return 'removal';
  return 'proposal';
}

const RULE_TEXT: Record<string, (v: unknown) => string> = {
  secondsRequired: (v) => `Seconds a proposal needs: ${v}`,
  quorumPercent: (v) => `Quorum: ${v}% of members`,
  discussionPeriodDays: (v) => `Discussion before a vote: ${v} day${v === 1 ? '' : 's'}`,
  votingPeriodDays: (v) => `Votes stay open: ${v} day${v === 1 ? '' : 's'}`,
};

export function describeRuleChange(change?: Record<string, unknown> | null): string[] {
  return Object.entries(change ?? {}).map(([k, v]) => RULE_TEXT[k]?.(v) ?? `${k}: ${String(v)}`);
}
