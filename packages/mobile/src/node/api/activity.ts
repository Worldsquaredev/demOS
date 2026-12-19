/**
 * M5d activity feed — port of demos/app/api/activity/route.ts: the
 * signed-in member's notification feed, computed on read (no separate
 * notification objects to drift out of sync):
 *   - your proposal was seconded
 *   - a vote opened from your proposal
 *   - someone commented on your proposal/poll
 *   - your content was flagged
 * Messages are verbatim; `href` becomes a {screen, params} route target.
 * One structural note: on mobile seconds are `second` entry records
 * (the engine model — proposals never embed a `seconds` array), so the
 * "seconded" rows read activeSeconds instead of a stored list, and the
 * row's time is the second's own timestamp (the web reuses the
 * proposal's updatedAt — the record's time is at least as honest).
 */
import type { Route } from '../../nav';
import { activeSeconds } from '../../vendor/core/records/views';
import { me, memberOf, view } from './common';
import { getMutedCommunities, getNotificationPreferences, notificationEnabled } from './mutes';

export type ActivityKind = 'seconded' | 'vote-opened' | 'vote-closing' | 'comment' | 'flagged' | 'revised' | 'drawn' | 'nominated' | 'report-overdue';

export interface ActivityItem {
  kind: ActivityKind;
  message: string;
  /** Pushed route to open — replaces the web's href. */
  screen: string;
  params: Route['params'];
  createdAt: string | null;
  /** Community the item belongs to — drives per-community mute (ADR 020). */
  communityId?: string | null;
}

/** Kind chip labels — components/activity/activity-list.tsx KIND. */
export const ACTIVITY_KIND_LABEL: Record<ActivityKind, string> = {
  seconded: 'Seconded',
  'vote-opened': 'Vote opened',
  'vote-closing': 'Vote closing',
  comment: 'Comment',
  flagged: 'Flagged',
  revised: 'Revised',
  drawn: 'Drawn for a role',
  nominated: 'Nominated',
  'report-overdue': 'Report overdue',
};

const proposalRoute = (id: string) => ({ screen: 'proposal', params: { id } });
const pollRoute = (id: string) => ({ screen: 'vote', params: { kind: 'poll', id } });

export async function activityFeed(): Promise<ActivityItem[]> {
  const v = view();
  const userId = me();
  if (!userId) return [];

  const [proposals, polls, reports, comments] = await Promise.all([
    v.heads('proposal'),
    v.heads('poll'),
    v.heads('report'),
    v.heads('comment'),
  ]);

  const mine = proposals.filter((p: any) => p.data.authorId === userId).map((p) => p.data);
  const myPolls = polls
    .map((p) => p.data)
    .filter((p: any) => (p.createdById ?? p.ownerId ?? p.authorId) === userId);
  const items: ActivityItem[] = [];
  // communityId of each target — feeds the per-community mute (ADR 020).
  const communityOf = new Map<string, string | null>();
  for (const p of proposals) communityOf.set(p.data.id, p.data.communityId ?? null);
  for (const p of polls) communityOf.set(p.data.id, p.data.communityId ?? null);

  for (const p of mine) {
    // Mobile port: seconds are entry records keyed `${proposalId}|${accountId}`.
    const seconds = await activeSeconds(v, p.id).catch(() => new Map<string, number>());
    for (const [who, at] of seconds) {
      if (who !== userId) {
        items.push({
          kind: 'seconded', message: `Your proposal "${p.title}" was seconded`,
          ...proposalRoute(p.id),
          createdAt: at ? new Date(at).toISOString() : (p.updatedAt ?? p.createdAt ?? null),
          communityId: p.communityId ?? null,
        });
      }
    }
  }
  for (const poll of polls.map((p) => p.data)) {
    const closesAt = new Date(poll.endDate ?? '').getTime();
    const remaining = closesAt - Date.now();
    const related = myPolls.some((p: any) => p.id === poll.id) || mine.some((p: any) => p.id === poll.proposalId);
    if (related && poll.status === 'PUBLISHED' && remaining > 0 && remaining <= 86_400_000) {
      items.push({ kind: 'vote-closing', message: `Voting closes within 24 hours on "${poll.title}"`,
        ...pollRoute(poll.id), createdAt: new Date(closesAt - 86_400_000).toISOString(),
        communityId: poll.communityId ?? null });
    }
    if (poll.proposalId && mine.some((p: any) => p.id === poll.proposalId)) {
      items.push({
        kind: 'vote-opened', message: `A vote opened on "${poll.title}"`,
        ...pollRoute(poll.id), createdAt: poll.createdAt ?? null,
        communityId: poll.communityId ?? null,
      });
    }
  }
  // 5c/A: a governed proposal's text revision restarts its response
  // rounds — every member of that community is told.
  for (const p of proposals.map((x) => x.data)) {
    if ((typeof p.revision !== 'number' || p.revision < 1) || !p.communityId
        || p.communityId === 'global' || p.ruleChange || p.authorId === userId) continue;
    if (!(await memberOf(v, p.communityId, userId))) continue;
    items.push({
      kind: 'revised', message: `"${p.title}" was revised: responses started again`,
      ...proposalRoute(p.id), createdAt: p.updatedAt ?? p.createdAt ?? null,
      communityId: p.communityId ?? null,
    });
  }

  for (const c of comments.map((x) => x.data)) {
    if (c.deleted) continue;
    const onMine = mine.some((p: any) => p.id === c.targetId) || myPolls.some((p: any) => p.id === c.targetId);
    const author = c.userId ?? c.authorId;
    if (onMine && author !== userId) {
      const onProposal = mine.some((p: any) => p.id === c.targetId);
      items.push({
        kind: 'comment', message: `New comment: "${String(c.body ?? c.content ?? '').slice(0, 80)}"`,
        ...(onProposal ? proposalRoute(c.targetId) : pollRoute(c.targetId)),
        createdAt: c.createdAt ?? null,
        communityId: communityOf.get(c.targetId) ?? null,
      });
    }
  }
  const myTargets = new Set([...mine.map((p: any) => p.id), ...myPolls.map((p: any) => p.id)]);
  for (const r of reports.map((x) => x.data)) {
    if (myTargets.has(r.targetId)) {
      items.push({
        kind: 'flagged', message: `Your content was flagged (${r.category})`,
        // Web parity: poll targets link the poll, everything else the
        // proposal path (the web maps comment reports the same way).
        ...(r.targetType === 'poll' ? pollRoute(r.targetId) : proposalRoute(r.targetId)),
        createdAt: r.createdAt ?? null,
        communityId: communityOf.get(r.targetId) ?? null,
      });
    }
  }

  // 5d: role duties that wait on the member — a lot draw to answer, a
  // nomination to accept or decline, an overdue report. Same derived
  // source as the roles tab (and the desktop activity route).
  {
    // require, not import(): Metro/Jest has no dynamic-import support.
    const { rolesOf, roleTerms, needsReport } =
      require('../../vendor/core/governance/roles') as typeof import('../../vendor/core/governance/roles');
    const { effectiveRules } =
      require('../../vendor/core/records/views') as typeof import('../../vendor/core/records/views');
    const communities = await v.heads('community');
    for (const c of communities) {
      const cid = c.data.id as string;
      if (!cid || cid === 'global') continue;
      if (!(await memberOf(v, cid, userId))) continue;
      const rules = await effectiveRules(v, cid).catch(() => null);
      if (!rules) continue;
      const communityRoute = { screen: 'community', params: { id: cid } };
      for (const def of await rolesOf(v, cid).catch(() => [])) {
        for (const t of await roleTerms(v, def.roleId).catch(() => [])) {
          if (t.end <= Date.now()) continue;
          for (const sel of t.selections) {
            const askedMe = sel.candidates.find(
              (x) => x.accountId === userId && x.state === 'asked' && x.askedAt);
            if (askedMe) {
              const by = new Date(askedMe.askedAt! + rules.drawRefusalHours * 3600_000);
              items.push({
                kind: 'drawn',
                message: `You were drawn for ${def.name}. Accept by ${by.toLocaleString()}, or say no. Silence counts as no.`,
                ...communityRoute,
                createdAt: new Date(askedMe.askedAt!).toISOString(),
                communityId: cid,
              });
            }
            if (sel.phase.startsWith('nominations')) {
              const nom: any = await v.head('nomination',
                `${def.roleId}|t${t.term}|${userId}`).catch(() => undefined);
              if (nom && (nom as any).data.authorId !== userId) {
                const resp = await v.head('nomination-response',
                  `${def.roleId}|t${t.term}|${userId}|response`).catch(() => undefined);
                if (!resp) {
                  items.push({
                    kind: 'nominated',
                    message: `You were nominated for ${def.name}, term ${t.term}. Accept or decline on the Roles tab.`,
                    ...communityRoute,
                    createdAt: new Date((nom as any).timestamp ?? 0).toISOString(),
                    communityId: cid,
                  });
                }
              }
            }
          }
        }
      }
      for (const n of await needsReport(v, cid).catch(() => [])) {
        const def = (await rolesOf(v, cid).catch(() => []))
          .find((r) => r.roleId === n.roleId);
        items.push({
          kind: 'report-overdue',
          message: `Report overdue for ${def?.name ?? n.roleId}`,
          ...communityRoute,
          createdAt: new Date(n.since).toISOString(),
          communityId: cid,
        });
      }
    }
  }

  // ADR 020: items from locally muted communities leave the feed.
  const muted = new Set(await getMutedCommunities());
  const preferences = await getNotificationPreferences();
  const visible = items.filter((i) => (!i.communityId || !muted.has(i.communityId)) && notificationEnabled(i.kind, preferences));
  visible.sort((a, b) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime());
  return visible.slice(0, 30);
}
