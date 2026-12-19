// Moderation model — balances protection with expression:
//
//   clean    — no flags
//   flagged  — ≥1 flag on a non-hide category → soft-hide (blur + warning,
//              individual members choose to reveal). Judgment stays human.
//   hidden   — 'illegal' on first flag, OR 'hate'/'violence' at ≥3 distinct
//              reporters → removed pending review. Never reveals content.
//   removed  — community removal vote passed (proposalId="moderation:<id>").
//
// Categories a community may add via its own rules ride the same path —
// they're flags with category 'community-rule' (soft-hide, never hard-hide).

export type ModerationStatus = 'clean' | 'flagged' | 'hidden' | 'removed';
export type ReportCategory =
  | 'hate' | 'violence' | 'illegal' | 'harassment' | 'spam' | 'community-rule';

const HARD_HIDE_THRESHOLD = 3; // distinct reporters for hate/violence

export function moderationStatus(
  reports: Array<{ category?: string; userId?: string }>,
  removalPassed = false
): { status: ModerationStatus; categories: string[] } {
  if (removalPassed) return { status: 'removed', categories: [] };
  const categories = [...new Set(reports.map((r) => r.category ?? 'community-rule'))];
  const distinct = new Set(reports.map((r) => r.userId)).size;

  if (categories.includes('illegal')) {
    return { status: 'hidden', categories };
  }
  const serious = categories.some((c) => c === 'hate' || c === 'violence');
  if (serious && distinct >= HARD_HIDE_THRESHOLD) {
    return { status: 'hidden', categories };
  }
  if (reports.length > 0) return { status: 'flagged', categories };
  return { status: 'clean', categories };
}
