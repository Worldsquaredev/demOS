import type { ReplicaView } from '../records/types';
import { membersOf } from '../records/views';
import { resolveCommunityRules } from '../records/rules';
import { drawOrder } from './panel';

const DAY = 86400000;
export const accountReviewId = (target: string, n = 1) => `account-review|${target}|${n}`;
export function accountReviewWindows(created: number) {
  const period = resolveCommunityRules(0).votingPeriodDays * DAY;
  return { createdAt: new Date(created).toISOString(),
    challengeEndsAt: new Date(created + Math.min(2 * DAY, period / 2)).toISOString(),
    voteEndsAt: new Date(created + period).toISOString() };
}
export const accountAppealEndsAt = (review: any) =>
  Date.parse(review.voteEndsAt) + resolveCommunityRules(0).votingPeriodDays * DAY;

/** Attributed review panel, distinct from anonymous voting's key panel.
 * Genesis cutoff freezes the candidate set against accounts created later.
 * A fresh review CID gives the appeal its own draw (overlap is possible).
 */
export async function accountReviewPanel(view: ReplicaView, reviewId: string): Promise<string[]> {
  const review = await view.head('account-review', reviewId);
  if (!review) return [];
  const reporters = new Set<string>();
  for (const cid of review.data.evidenceIds ?? []) {
    const evidence = await view.getByCid(cid);
    if (evidence) reporters.add(evidence.data.authorId);
  }
  const electorate = [...(await membersOf(view, 'global', review.timestamp)).keys()]
    .filter(id => id !== review.data.targetId && !reporters.has(id));
  return drawOrder(review.cid, electorate).slice(0, 7);
}

export async function accountReviewOutcome(view: ReplicaView, reviewId: string, at = Date.now()) {
  const review = await view.head('account-review', reviewId);
  const panel = await accountReviewPanel(view, reviewId);
  const ballots = review ? (await view.heads('account-review-ballot', d => d.reviewId === reviewId))
    .filter(b => panel.includes(b.data.authorId) && b.timestamp >= review.timestamp &&
      b.timestamp <= Date.parse(review.data.voteEndsAt)) : [];
  const unique = new Map(ballots.map(b => [b.data.authorId, b]));
  const ballotsCast = unique.size;
  const forCount = [...unique.values()].filter(b => b.data.choice === 'for').length;
  const pending = !review || at < Date.parse(review.data.voteEndsAt);
  const quorumRequired = Math.ceil(panel.length * 2 / 3);
  const approvalRequired = Math.ceil(ballotsCast * 2 / 3);
  return { pending, panel, ballotsCast, forCount, againstCount: ballotsCast - forCount,
    quorumRequired, approvalRequired,
    passed: !pending && panel.length > 0 && ballotsCast > 0 &&
      ballotsCast >= quorumRequired && forCount >= approvalRequired };
}

export async function accountRemovalAllowed(view: ReplicaView, target: string, at: number) {
  const id = accountReviewId(target);
  const first = await view.head('account-review', id);
  if (!first || !(await accountReviewOutcome(view, id, at)).passed) return false;
  const appeal = await view.head('account-appeal', `account-appeal|${id}|${target}`);
  if (appeal && appeal.timestamp <= at && appeal.timestamp <= accountAppealEndsAt(first.data)) {
    return (await accountReviewOutcome(view, accountReviewId(target, 2), at)).passed;
  }
  // No removal before the accused has had the entire appeal window.
  return at > accountAppealEndsAt(first.data);
}
