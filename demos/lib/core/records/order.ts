/**
 * Pull ingest order: a parent before the records that cite it. Validators
 * refuse a child whose parent is not held yet (missing-proposal,
 * missing-poll, missing-ballot …) and the pull retries it on later passes;
 * on a phone with a capped per-pass budget that churn starved the backlog
 * (lab 5d13: one poll refused 26 times before its proposal was tried).
 * Ordering only — every record still goes through full verification and
 * engine validation, and a record of an unlisted type keeps a middle rank.
 */
const RANKS: Record<string, number> = {
  'sigchain-link': 0,
  'community-key': 1, profile: 1, 'duty-key': 1,
  community: 2,
  membership: 3, invite: 3,
  'private-envelope': 4,
  proposal: 5, election: 5, institution: 5, document: 5, event: 5, submission: 5,
  proposalVersion: 6, collaboration: 6, second: 6, proposalSignature: 6,
  'proposal-attachment': 6, poll: 6, candidacy: 6, 'selection-open': 6, nomination: 6,
  'panel-key': 7, 'poll-key': 7, ballot: 7, 'election-ballot': 7, 'candidacy-approval': 7,
  'token-request': 8,
  'token-issue': 9,
  'anon-ballot': 10,
  'anon-reveal': 11, 'tally-share': 11,
  'decision-close': 12, 'tally-seal': 12,
  challenge: 13, 'follow-through': 13,
  'challenge-support': 14,
  'community-log-entry': 15,
  'log-checkpoint': 16,
};
const DEFAULT_RANK = 6;

export function ingestRank(o: { data?: { type?: unknown } } | null | undefined): number {
  const t = o?.data?.type;
  return typeof t === 'string' && t in RANKS ? RANKS[t] : DEFAULT_RANK;
}
