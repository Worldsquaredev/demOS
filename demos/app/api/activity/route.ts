import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { proposalStorage } from '@/lib/hybrid-storage-proposal';
import { pollStorage } from '@/lib/hybrid-storage-poll-vote';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { commentStorage, reportStorage } from '@/lib/hybrid-storage-social';

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;

// GET /api/activity — the signed-in member's notification feed, computed
// on read (no separate notification objects to drift out of sync):
//   - your proposal was seconded
//   - a vote opened from your proposal
//   - someone commented on your proposal/poll
//   - your content was flagged
export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const [proposals, polls, reports] = await Promise.all([
      proposalStorage.getAll(),
      pollStorage.getAll(),
      reportStorage.getAll(),
    ]);
    const allComments = await Promise.all(
      [...(proposals as any[]), ...(polls as any[])].map((t: any) =>
        commentStorage.getForTarget(t.id)
      )
    ).then((a) => a.flat());

    const mine = (proposals as any[]).filter((p: any) => p.authorId === userId);
    const myPolls = (polls as any[]).filter((p: any) => p.createdById === userId);
    const items: any[] = [];
    // communityId of each target — feeds the per-community mute (ADR 020).
    const communityOf = new Map<string, string | null>();
    for (const p of proposals as any[]) communityOf.set(p.id, p.communityId ?? null);
    for (const p of polls as any[]) communityOf.set(p.id, p.communityId ?? null);

    for (const p of mine) {
      for (const s of p.seconds ?? []) {
        if (s !== userId) {
          items.push({
            kind: 'seconded', message: `Your proposal "${p.title}" was seconded`,
            href: `/proposals/${p.id}`, createdAt: p.updatedAt ?? p.createdAt,
            communityId: p.communityId ?? null,
          });
        }
      }
    }
    for (const poll of (polls as any[])) {
      const closesAt = new Date(poll.endDate ?? '').getTime();
      const remaining = closesAt - Date.now();
      const related = myPolls.some((p: any) => p.id === poll.id) || mine.some((p: any) => p.id === poll.proposalId);
      if (related && poll.status === 'PUBLISHED' && remaining > 0 && remaining <= 86_400_000) {
        items.push({ kind: 'vote-closing', message: `Voting closes within 24 hours on "${poll.title}"`,
          href: `/polls/${poll.id}`, createdAt: new Date(closesAt - 86_400_000).toISOString(),
          communityId: poll.communityId ?? null });
      }
      if (poll.proposalId && mine.some((p: any) => p.id === poll.proposalId)) {
        items.push({
          kind: 'vote-opened', message: `A vote opened on "${poll.title}"`,
          href: `/polls/${poll.id}`, createdAt: poll.createdAt,
          communityId: poll.communityId ?? null,
        });
      }
    }
    for (const c of allComments) {
      const onMine = mine.some((p: any) => p.id === c.targetId) || myPolls.some((p: any) => p.id === c.targetId);
      if (onMine && c.userId !== userId) {
        items.push({
          kind: 'comment', message: `New comment: "${String(c.content).slice(0, 80)}"`,
          href: mine.some((p: any) => p.id === c.targetId) ? `/proposals/${c.targetId}` : `/polls/${c.targetId}`,
          createdAt: c.createdAt,
          communityId: communityOf.get(c.targetId) ?? null,
        });
      }
    }
    // 5d: role duties that wait on the member — a lot draw they must
    // answer, a nomination they may accept or decline, an overdue
    // report members can see. Same derived source as the roles page.
    {
      const { serverView } = await import('@/lib/records/server-view');
      const { rolesOf, roleTerms, needsReport } =
        await import('../../../lib/core/governance/roles');
      const { effectiveRules } = await import('../../../lib/core/records/views');
      const communities = (await communityStorage.getAll?.() ?? []) as any[];
      for (const c of communities) {
        const cid = c.id;
        if (typeof cid !== 'string' || cid === 'global') continue;
        if (!(await communityStorage.isMember(cid, userId).catch(() => false))) continue;
        const rules = await effectiveRules(serverView, cid).catch(() => null);
        if (!rules) continue;
        for (const def of await rolesOf(serverView, cid).catch(() => [])) {
          const terms = await roleTerms(serverView, def.roleId).catch(() => []);
          for (const t of terms) {
            if (t.end <= Date.now()) continue;
            for (const [seat, sel] of t.selections.entries()) {
              const askedMe = sel.candidates.find(
                (x) => x.accountId === userId && x.state === 'asked' && x.askedAt);
              if (askedMe) {
                const by = new Date(askedMe.askedAt! + rules.drawRefusalHours * 3600_000);
                items.push({
                  kind: 'drawn',
                  message: `You were drawn for ${def.name}. Accept by ${by.toLocaleString()}, or say no. Silence counts as no.`,
                  href: `/communities/${cid}`, createdAt: new Date(askedMe.askedAt!).toISOString(),
                  communityId: cid,
                });
              }
              if (sel.phase.startsWith('nominations')) {
                const nom = await serverView.head('nomination',
                  `${def.roleId}|t${t.term}|${userId}`).catch(() => undefined);
                if (nom && (nom as any).data.authorId !== userId) {
                  const resp = await serverView.head('nomination-response',
                    `${def.roleId}|t${t.term}|${userId}|response`).catch(() => undefined);
                  if (!resp) {
                    items.push({
                      kind: 'nominated',
                      message: `You were nominated for ${def.name}, term ${t.term}. Accept or decline on the Roles tab.`,
                      href: `/communities/${cid}`, createdAt: new Date((nom as any).timestamp ?? 0).toISOString(),
                      communityId: cid,
                    });
                  }
                }
              }
            }
          }
        }
      }
      for (const n of await needsReport(serverView, 'global').catch(() => [])) void n;
      // Report-overdue items per community.
      for (const c of communities) {
        const cid = c.id;
        if (typeof cid !== 'string' || cid === 'global') continue;
        if (!(await communityStorage.isMember(cid, userId).catch(() => false))) continue;
        for (const n of await needsReport(serverView, cid).catch(() => [])) {
          const def = (await rolesOf(serverView, cid).catch(() => []))
            .find((r) => r.roleId === n.roleId);
          items.push({
            kind: 'report-overdue',
            message: `Report overdue for ${def?.name ?? n.roleId}`,
            href: `/communities/${cid}`, createdAt: new Date(n.since).toISOString(),
            communityId: cid,
          });
        }
      }
    }

    // 5c/A: a governed proposal's text revision restarts its response
    // rounds — every member of that community is told.
    for (const p of proposals as any[]) {
      if ((typeof p.revision !== 'number' || p.revision < 1) || !p.communityId
          || p.communityId === 'global' || p.ruleChange || p.authorId === userId) continue;
      const isMember = await communityStorage.isMember(p.communityId, userId).catch(() => false);
      if (!isMember) continue;
      items.push({
        kind: 'revised', message: `"${p.title}" was revised: responses started again`,
        href: `/proposals/${p.id}`, createdAt: p.updatedAt ?? p.createdAt,
        communityId: p.communityId ?? null,
      });
    }

    const myTargets = new Set([...mine.map((p: any) => p.id), ...myPolls.map((p: any) => p.id)]);
    for (const r of reports as any[]) {
      if (myTargets.has(r.targetId)) {
        items.push({
          kind: 'flagged', message: `Your content was flagged (${r.category})`,
          href: r.targetType === 'poll' ? `/polls/${r.targetId}` : `/proposals/${r.targetId}`,
          createdAt: r.createdAt,
          communityId: communityOf.get(r.targetId) ?? null,
        });
      }
    }

    items.sort((a, b) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime());
    return NextResponse.json({ items: items.slice(0, 30) });
  } catch (error) {
    console.error('Error fetching activity:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
