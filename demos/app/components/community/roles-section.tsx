'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Info, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SectionHeader } from '@/components/ds/section-header';
import { toast } from '@/components/ui/use-toast';

const short = (id: string) => (id.length > 20 ? `${id.slice(0, 10)}…${id.slice(-4)}` : id);

const fmt = (ms: number) => new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
const fmtTime = (ms: number) => new Date(ms).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

interface CandidateState { accountId: string; state: string; askedAt: number | null; refuseBy?: number }
interface SelectionState {
  kind: string; openAt: number; phase: string; filled: string[];
  electionPollId?: string; nominationsCloseAt?: number;
  candidates: CandidateState[]; acceptedNominees: string[];
}
interface RoleTermState {
  term: number; start: number; end: number; state: string;
  holders: string[]; chair: string | null; needsReport: string[]; selections: SelectionState[];
}
interface RoleState {
  roleId: string; name: string; purpose: string; seats: number; termDays: number;
  method: 'lot' | 'election' | 'rotation'; pool: 'all' | 'volunteers';
  powers: string[]; mandate?: string;
  terms: RoleTermState[];
  viewerIsHolder: boolean;
  viewerAskedToServe: { roleId: string; term: number }[];
}
interface RolesPayload {
  roles: RoleState[];
  pins: { cid: string; by: string; at: number }[];
  mandateProposals?: { id: string; title: string; status?: string; mandateRoleId: string }[];
  reports?: { roleId: string; term: number; by: string; text: string; at: number }[];
  statements: Record<string, { text: string; at: number }>;
  questions: { id: string; roleId: string; term: number; by: string; text: string; at: number; answers: { by: string; text: string }[] }[];
  names: Record<string, string>;
  nominationsForViewer: { roleId: string; term: number }[];
  canOpenSelection: string[];
  viewerId: string;
  asked: { roleId: string; term: number; seat: number }[];
  canVolunteerFor: string[];
}

const PHASE_LABEL: Record<string, string> = {
  nominations: 'Nominations open',
  'nominations-reopen': 'Nominations reopened (not enough candidates)',
  'election-pending': 'Election being set up',
  'election-open': 'Election running',
  asking: 'Asking drawn members',
  filled: 'Filled',
  vacant: 'No one accepted',
};

function useRoles(communityId: string) {
  return useQuery<RolesPayload>({
    queryKey: ['roles', communityId],
    queryFn: async () => {
      const res = await fetch(`/api/communities/${communityId}/roles`);
      if (!res.ok) throw new Error('Failed to load roles');
      return res.json();
    },
    refetchInterval: 30_000,
  });
}

/** Records a 'pin' power holder pinned, shown above the feed (5.8). */
export function PinnedStrip({ communityId }: { communityId: string }) {
  const { data } = useRoles(communityId);
  const pins = data?.pins ?? [];
  const names = data?.names ?? {};
  if (pins.length === 0) return null;
  return (
    <div className="space-y-1 rounded-2xl border border-primary/30 p-3" aria-label="Pinned">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Pinned</p>
      {pins.map((p) => (
        <p key={p.cid} className="truncate font-mono text-xs" title={p.cid}>
          Record {short(p.cid)} · pinned by {names[p.by] ?? short(p.by)}
        </p>
      ))}
    </div>
  );
}

export function RolesSection({ communityId, isMember, memberIds }: { communityId: string; isMember: boolean; memberIds?: string[] }) {
  const { data } = useRoles(communityId);
  const queryClient = useQueryClient();
  const [nomineePick, setNomineePick] = useState<Record<string, string>>({});
  const [removalFor, setRemovalFor] = useState('');
  const [statementFor, setStatementFor] = useState('');
  const [questionFor, setQuestionFor] = useState('');

  const act = useMutation({
    mutationFn: async (body: Record<string, unknown>) => {
      const res = await fetch(`/api/communities/${communityId}/roles`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Failed');
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['roles', communityId] });
      toast({ title: 'Done' });
    },
    onError: (e: Error) => toast({ title: 'Not accepted', description: e.message, variant: 'destructive' }),
  });

  const proposeRemoval = useMutation({
    mutationFn: async ({ roleId, holderId, roleName }: { roleId: string; holderId: string; roleName: string }) => {
      const res = await fetch('/api/proposals', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: `Remove a ${roleName}`,
          communityId, removal: { roleId, holderId },
        }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Failed');
      return res.json();
    },
    onSuccess: () => toast({ title: 'Removal proposal published' }),
    onError: (e: Error) => toast({ title: 'Not accepted', description: e.message, variant: 'destructive' }),
  });

  const roles = data?.roles ?? [];
  if (!data) return null;
  const nameOf = (id: string) => data.names[id] ?? short(id);
  const roleNameOf = (roleId: string) => roles.find((x) => x.roleId === roleId)?.name ?? roleId;

  const textPost = (body: Record<string, unknown>, okMsg: string) =>
    act.mutateAsync(body).then(() => toast({ title: okMsg })).catch(() => undefined);

  return (
    <section className="space-y-3" aria-label="Roles">
      <SectionHeader
        title="Roles"
        description="Community roles chosen by lot, rotation or election, exactly as the adopted rules say."
      />
      {roles.length === 0 && (
        <p className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
          No roles yet. A community creates roles by changing its rules, the same way it decides anything else.
        </p>
      )}
      {roles.map((r) => (
        <div key={r.roleId} className="space-y-3 rounded-2xl border p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="font-medium">{r.name}</p>
              <p className="text-sm text-muted-foreground">{r.purpose}</p>
              <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                <Users className="size-3" /> {r.seats} seat{r.seats === 1 ? '' : 's'} · chosen by {r.method}
                {r.pool === 'volunteers' ? ' from volunteers' : ''} · {Math.round(r.termDays / 30)}-month terms
              </p>
              {r.powers.length > 0 && (
                <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                  <BadgeCheck className="size-3" /> Powers: {r.powers.join(', ')}
                </p>
              )}
            </div>
            {isMember && (
              <div className="flex flex-wrap gap-2">
                {data.canVolunteerFor.includes(r.roleId) && (
                  <Button size="sm" variant="outline"
                    onClick={() => act.mutate({ action: 'volunteer', roleId: r.roleId })}>
                    Volunteer
                  </Button>
                )}
                {data.canOpenSelection.includes(r.roleId) && (
                  <Button size="sm" variant="outline"
                    disabled={act.isPending}
                    onClick={() => act.mutate({ action: 'open-selection', roleId: r.roleId })}>
                    Open a selection
                  </Button>
                )}
                {r.viewerIsHolder && (
                  <Button size="sm" variant="outline"
                    onClick={() => act.mutate({ action: 'resign', roleId: r.roleId })}>
                    Resign
                  </Button>
                )}
              </div>
            )}
          </div>

          {r.terms.map((t) => (
            <div key={t.term} className="space-y-1 rounded-xl bg-muted/40 p-3 text-sm">
              <p className="font-medium">Term {t.term} · {fmt(t.start)} to {fmt(t.end)} · {t.state}</p>
              {t.chair && t.holders.length > 1 && (
                <p className="text-xs text-muted-foreground">
                  Chair this term: {nameOf(t.chair)} (rotates each term)
                </p>
              )}
              {t.holders.length > 0 && (
                <div className="space-y-1">
                  {t.holders.map((h) => (
                    <div key={h} className="flex flex-wrap items-center gap-2">
                      <span>{nameOf(h)}</span>
                      {t.needsReport.includes(h) && (
                        <span className="text-xs font-medium text-amber-700 dark:text-amber-400">· report overdue</span>
                      )}
                      {isMember && h !== data.viewerId && (
                        <Button size="sm" variant="ghost" className="h-6 px-2 text-xs"
                          onClick={() => setRemovalFor(`${r.roleId}|${h}`)}>
                          Propose removal
                        </Button>
                      )}
                    </div>
                  ))}
                  {removalFor.startsWith(`${r.roleId}|`) && (
                    <div className="flex items-center gap-2 pt-1">
                      <Button size="sm" variant="outline"
                        disabled={proposeRemoval.isPending}
                        onClick={() => {
                          const holderId = removalFor.slice(r.roleId.length + 1);
                          proposeRemoval.mutate({ roleId: r.roleId, holderId, roleName: r.name });
                          setRemovalFor('');
                        }}>
                        Publish removal proposal
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setRemovalFor('')}>Cancel</Button>
                    </div>
                  )}
                </div>
              )}
              {t.selections.map((s, i) => (
                <div key={i} className="space-y-2 pt-1 text-xs text-muted-foreground">
                  <p>{s.kind === 'vacancy' ? 'Filling a vacancy' : 'Scheduled selection'} · {PHASE_LABEL[s.phase] ?? s.phase}</p>
                  {s.nominationsCloseAt && (
                    <p>Nominations close {fmtTime(s.nominationsCloseAt)}.</p>
                  )}
                  {s.phase === 'asking' && s.candidates.some((c) => c.state === 'asked') && (
                    <p>Waiting on {s.candidates.filter((c) => c.state === 'asked').map((c) => nameOf(c.accountId)).join(', ')}</p>
                  )}
                  {s.phase === 'election-open' && s.electionPollId && (
                    <p>
                      <Link href={`/polls/${s.electionPollId}`} className="font-medium text-link underline">
                        Vote in the election
                      </Link>
                    </p>
                  )}
                  {s.phase.startsWith('nominations') && (
                    <div className="space-y-2">
                      <p>Accepted nominees: {s.acceptedNominees.length === 0
                        ? 'none yet'
                        : s.acceptedNominees.map(nameOf).join(', ')}</p>
                      {isMember && memberIds && memberIds.length > 0 && (
                        <div className="flex items-center gap-2">
                          <select
                            aria-label="Nominate a member"
                            className="h-7 rounded-md border bg-transparent px-2 text-xs"
                            value={nomineePick[`${r.roleId}|${t.term}`] ?? ''}
                            onChange={(e) => setNomineePick((m) => ({ ...m, [`${r.roleId}|${t.term}`]: e.target.value }))}
                          >
                            <option value="">Nominate a member…</option>
                            {memberIds.map((mid) => (
                              <option key={mid} value={mid}>{nameOf(mid)}</option>
                            ))}
                          </select>
                          <Button size="sm" variant="outline" className="h-7 text-xs"
                            disabled={!nomineePick[`${r.roleId}|${t.term}`] || act.isPending}
                            onClick={() => act.mutate({
                              action: 'nominate', roleId: r.roleId, term: t.term,
                              nomineeId: nomineePick[`${r.roleId}|${t.term}`],
                            })}>
                            Nominate
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                  {(s.phase === 'election-open' || s.phase.startsWith('nominations')) &&
                    s.acceptedNominees.map((n) => {
                      const key = `${r.roleId}|${t.term}|${n}`;
                      const st = data.statements[key];
                      return (
                        <div key={n} className="rounded-lg border bg-card p-2 text-foreground">
                          <p className="font-medium">{nameOf(n)}</p>
                          {st
                            ? <p className="mt-0.5 break-words text-muted-foreground">{st.text}</p>
                            : <p className="mt-0.5 italic text-muted-foreground">No statement yet.</p>}
                        </div>
                      );
                    })}
                  {s.phase === 'election-open' && isMember && (
                    <details className="space-y-2">
                      <summary className="cursor-pointer font-medium text-foreground">Questions for the candidates</summary>
                      <div className="space-y-2 pt-1">
                        {data.questions.filter((q) => q.roleId === r.roleId && q.term === t.term).map((q) => (
                          <div key={q.id} className="rounded-lg border bg-card p-2 text-foreground">
                            <p className="break-words">{q.text}</p>
                            <p className="mt-0.5 text-muted-foreground">asked by {nameOf(q.by)}</p>
                            {q.answers.map((a) => (
                              <p key={a.by} className="mt-1 break-words pl-2 text-muted-foreground">
                                {nameOf(a.by)}: {a.text}
                              </p>
                            ))}
                            {isMember && s.acceptedNominees.includes(data.viewerId) &&
                              !q.answers.some((a) => a.by === data.viewerId) && (
                                <form
                                  className="mt-1 flex items-center gap-2"
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    const text = new FormData(e.currentTarget).get('a');
                                    if (typeof text !== 'string' || !text.trim()) return;
                                    void textPost({ action: 'answer', roleId: r.roleId, term: t.term, questionId: q.id, text: text.trim() }, 'Answer published');
                                  }}
                                >
                                  <Input name="a" placeholder="Your answer as a candidate…" className="h-7 text-xs" maxLength={2000} />
                                  <Button type="submit" size="sm" className="h-7 text-xs">Answer</Button>
                                </form>
                              )}
                          </div>
                        ))}
                        {questionFor === `${r.roleId}|${t.term}` ? (
                          <form
                            className="flex items-center gap-2"
                            onSubmit={(e) => {
                              e.preventDefault();
                              const text = new FormData(e.currentTarget).get('q');
                              if (typeof text !== 'string' || !text.trim()) return;
                              void textPost({ action: 'ask', roleId: r.roleId, term: t.term, text: text.trim() }, 'Question published');
                              setQuestionFor('');
                            }}
                          >
                            <Input name="q" placeholder="Ask all candidates…" className="h-7 text-xs" maxLength={2000} />
                            <Button type="submit" size="sm" className="h-7 text-xs">Ask</Button>
                          </form>
                        ) : (
                          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs"
                            onClick={() => setQuestionFor(`${r.roleId}|${t.term}`)}>
                            Ask a question
                          </Button>
                        )}
                      </div>
                    </details>
                  )}
                </div>
              ))}
            </div>
          ))}

          {/* The viewer's own pending actions for this role */}
          {data.nominationsForViewer.some((n) => n.roleId === r.roleId) && (
            <div className="space-y-2 rounded-xl border border-primary/40 p-3 text-sm">
              <p className="font-medium">You were nominated</p>
              {data.nominationsForViewer.filter((n) => n.roleId === r.roleId).map((n) => (
                <div key={`${n.roleId}|${n.term}`} className="flex flex-wrap items-center gap-2">
                  <span>{r.name}, term {n.term}</span>
                  <Button size="sm" disabled={act.isPending}
                    onClick={() => act.mutate({ action: 'accept-nomination', roleId: n.roleId, term: n.term })}>
                    Accept nomination
                  </Button>
                  <Button size="sm" variant="outline" disabled={act.isPending}
                    onClick={() => act.mutate({ action: 'decline-nomination', roleId: n.roleId, term: n.term })}>
                    Decline
                  </Button>
                </div>
              ))}
            </div>
          )}
          {r.terms.some((t) => t.selections.some((s) =>
            s.acceptedNominees.includes(data.viewerId) &&
            !data.statements[`${r.roleId}|${t.term}|${data.viewerId}`])) && (
            <div className="space-y-2">
              {statementFor === r.roleId ? (
                <form
                  className="space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const text = new FormData(e.currentTarget).get('stmt');
                    const t = r.terms.find((x) => x.selections.some((s) => s.acceptedNominees.includes(data.viewerId)));
                    if (typeof text !== 'string' || !text.trim() || !t) return;
                    void textPost({ action: 'statement', roleId: r.roleId, term: t.term, text: text.trim() }, 'Statement published');
                    setStatementFor('');
                  }}
                >
                  <label className="text-sm font-medium" htmlFor="stmt">Your candidate statement</label>
                  <textarea id="stmt" name="stmt" rows={3} maxLength={2000}
                    className="w-full rounded-xl border bg-transparent px-3 py-2 text-sm"
                    placeholder="What you would do in the role, shown to voters on the election page." />
                  <div className="flex gap-2">
                    <Button type="submit" size="sm">Publish statement</Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setStatementFor('')}>Cancel</Button>
                  </div>
                </form>
              ) : (
                <Button size="sm" variant="outline" onClick={() => setStatementFor(r.roleId)}>
                  Write your candidate statement
                </Button>
              )}
            </div>
          )}
          {(data.mandateProposals ?? []).filter((p) => p.mandateRoleId === r.roleId).length > 0 && (
            <div className="space-y-1 text-sm">
              <p className="font-medium">Proposals reported to this role</p>
              {(data.mandateProposals ?? []).filter((p) => p.mandateRoleId === r.roleId).map((p) => (
                <p key={p.id}>
                  <Link href={`/proposals/${p.id}`} className="text-link underline">{p.title}</Link>
                  {p.status ? ` · ${p.status}` : ''}
                </p>
              ))}
            </div>
          )}
          {(data.reports ?? []).filter((x) => x.roleId === r.roleId).length > 0 && (
            <div className="space-y-1 text-sm">
              <p className="font-medium">Reports</p>
              {(data.reports ?? []).filter((x) => x.roleId === r.roleId).map((x) => (
                <p key={`${x.by}|${x.at}`} className="text-muted-foreground">
                  {nameOf(x.by)}, term {x.term}: {x.text}
                </p>
              ))}
            </div>
          )}
          {r.viewerIsHolder && r.terms.some((t) => t.needsReport.length > 0 || r.mandate) && (
            <ReportForm roleId={r.roleId} term={r.terms[0]?.term ?? 1} act={act} />
          )}
        </div>
      ))}

      {(data.asked.length > 0) && (
        <div className="space-y-2 rounded-2xl border border-primary/40 p-4">
          <p className="flex items-center gap-2 font-medium"><Info className="size-4" /> You were drawn for a role</p>
          {data.asked.map((a) => {
            const role = roles.find((x) => x.roleId === a.roleId);
            const askedCand = role?.terms.find((t) => t.term === a.term)
              ?.selections[a.seat]?.candidates.find((c) => c.state === 'asked');
            return (
              <div key={`${a.roleId}|${a.term}|${a.seat}`} className="space-y-1 text-sm">
                <p>
                  {roleNameOf(a.roleId)}, term {a.term}
                  {askedCand?.refuseBy ? ` — answer by ${fmtTime(askedCand.refuseBy)}` : ''}
                </p>
                <p className="text-xs text-muted-foreground">
                  Say yes to take the seat, or say no. Staying silent counts as no.
                </p>
                <div className="flex gap-2">
                  <Button size="sm" disabled={act.isPending}
                    onClick={() => act.mutate({ action: 'accept-draw', roleId: a.roleId, term: a.term, seat: a.seat })}>
                    Accept
                  </Button>
                  <Button size="sm" variant="outline" disabled={act.isPending}
                    onClick={() => act.mutate({ action: 'refuse-draw', roleId: a.roleId, term: a.term, seat: a.seat })}>
                    Say no
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function ReportForm({ roleId, term, act }: {
  roleId: string; term: number;
  act: { mutateAsync: (b: Record<string, unknown>) => Promise<unknown>; isPending: boolean };
}) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const communityId = roleId.split('|')[0]; // unused placeholder — report goes via roles API
  void communityId;
  void queryClient;
  if (!open) {
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Write a role report</Button>
    );
  }
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        const text = new FormData(e.currentTarget).get('report');
        if (typeof text !== 'string' || !text.trim()) return;
        void act.mutateAsync({ action: 'report', roleId, term, text: text.trim() })
          .then(() => toast({ title: 'Report published' })).catch(() => undefined);
        setOpen(false);
      }}
    >
      <label className="text-sm font-medium" htmlFor="report">Your report on the role's work</label>
      <textarea id="report" name="report" rows={3} maxLength={10000}
        className="w-full rounded-xl border bg-transparent px-3 py-2 text-sm"
        placeholder="What the role has done since the last report." />
      <div className="flex gap-2">
        <Button type="submit" size="sm">Publish report</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  );
}
