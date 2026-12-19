import type { ActivityItem } from '@/components/shell/use-workspace-data';

/**
 * The `demos.feed-skips` key for an activity row — the same contract
 * the mobile feed uses. An event about a vote shares the vote's feed
 * key (`poll:<id>`) so skipping it in either place counts for both;
 * other events get a stable id derived from kind + target + time.
 */
export function activityItemKey(
  item: Pick<ActivityItem, 'kind' | 'href' | 'createdAt'>,
): string {
  const vote = item.href.match(/^\/polls\/([^/?#]+)/);
  if (vote) return `poll:${vote[1]}`;
  const target = item.href.split('/').filter(Boolean).pop() ?? item.href;
  return `act:${item.kind}:${target}:${item.createdAt ?? ''}`;
}
