'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, ExternalLink, FileText, Info, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Callout } from '@/components/ds/callout';
import { UserAvatar } from '@/components/ds/avatars';
import { SectionHeader } from '@/components/ds/section-header';
import { RuleAmendment } from '@/components/rule-amendment';
import { resolveCommunityRules } from '@/lib/community-governance';
import { describeRuleChange } from '@/lib/ui/proposal-stage';
import { toast } from '@/components/ui/use-toast';
import type { CommunityDetail, CommunityDocument, CommunityEvent } from './use-community';

const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">{children}</p>
);

function usePost(url: string, invalidate: unknown[], done: () => void, title: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: Record<string, unknown>) => {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Failed');
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: invalidate });
      done();
      toast({ title });
    },
    onError: (err: Error) => toast({ title: 'Error', description: err.message, variant: 'destructive' }),
  });
}

export function DocumentsSection({ communityId, isMember, documents }: { communityId: string; isMember: boolean; documents: CommunityDocument[] }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ title: '', body: '', url: '' });
  const save = usePost(`/api/communities/${communityId}/documents`, ['documents', communityId], () => {
    setForm({ title: '', body: '', url: '' });
    setOpen(false);
  }, 'Document added');

  return (
    <section className="space-y-3" aria-label="Documents">
      <SectionHeader
        title="Documents"
        description="The community’s written record: minutes, budgets, charters. Link files from anywhere; uploads come later."
        action={isMember ? <Button size="sm" variant="outline" shape="pill" onClick={() => setOpen(!open)}>{open ? 'Cancel' : <><Plus aria-hidden="true" /> Add</>}</Button> : undefined}
      />
      {open && (
        <form className="surface space-y-3 p-4" onSubmit={(e) => { e.preventDefault(); save.mutate({ ...form, url: form.url || undefined }); }}>
          <div className="space-y-1.5"><Label htmlFor="doc-title">Title</Label><Input id="doc-title" placeholder="e.g. March meeting minutes" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
          <div className="space-y-1.5"><Label htmlFor="doc-body">Contents (optional)</Label><Textarea id="doc-body" rows={4} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} /></div>
          <div className="space-y-1.5"><Label htmlFor="doc-url">Link to a file (optional)</Label><Input id="doc-url" type="url" placeholder="https://…" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} /></div>
          <Button type="submit" disabled={form.title.trim().length < 3 || save.isPending}>{save.isPending ? 'Saving…' : 'Save document'}</Button>
        </form>
      )}
      {documents.length === 0 ? <Empty>No documents yet.</Empty> : (
        <ul className="space-y-2.5">
          {documents.map((d) => (
            <li key={d.id} className="surface p-4">
              <p className="flex items-center gap-2 font-semibold"><FileText className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" /> {d.title}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {d.createdAt ? new Date(d.createdAt).toLocaleDateString() : ''}
                {d.url && <> · <a href={d.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-link underline">Open linked file <ExternalLink className="h-3 w-3" aria-hidden="true" /></a></>}
              </p>
              {d.body && <p className="mt-2 whitespace-pre-wrap text-sm">{d.body}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function MeetingsSection({ communityId, isMember, events }: { communityId: string; isMember: boolean; events: CommunityEvent[] }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ title: '', start: '', link: '' });
  const save = usePost(`/api/communities/${communityId}/events`, ['events', communityId], () => {
    setForm({ title: '', start: '', link: '' });
    setOpen(false);
  }, 'Meeting scheduled');
  const sorted = [...events].sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());

  return (
    <section className="space-y-3" aria-label="Meetings">
      <SectionHeader
        title="Meetings"
        action={isMember ? <Button size="sm" variant="outline" shape="pill" onClick={() => setOpen(!open)}>{open ? 'Cancel' : <><Plus aria-hidden="true" /> Schedule</>}</Button> : undefined}
      />
      {open && (
        <form className="surface space-y-3 p-4" onSubmit={(e) => { e.preventDefault(); save.mutate({ title: form.title, start: new Date(form.start).toISOString(), link: form.link || undefined }); }}>
          <div className="space-y-1.5"><Label htmlFor="ev-title">Meeting title</Label><Input id="ev-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
          <div className="space-y-1.5"><Label htmlFor="ev-start">Starts</Label><Input id="ev-start" type="datetime-local" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} /></div>
          <div className="space-y-1.5"><Label htmlFor="ev-link">Meeting link (Zoom, Google Meet…)</Label><Input id="ev-link" type="url" placeholder="https://…" value={form.link} onChange={(e) => setForm({ ...form, link: e.target.value })} /></div>
          <Button type="submit" disabled={form.title.trim().length < 3 || !form.start || save.isPending}>{save.isPending ? 'Saving…' : 'Schedule'}</Button>
        </form>
      )}
      {sorted.length === 0 ? <Empty>Nothing scheduled yet.</Empty> : (
        <ul className="space-y-2.5">
          {sorted.map((e) => (
            <li key={e.id} className="surface flex items-center gap-3 p-4">
              <CalendarDays className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{e.title}</span>
                <span className="block text-sm text-muted-foreground">{new Date(e.start).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span>
              </span>
              {e.link && <a href={e.link} target="_blank" rel="noreferrer" className="shrink-0 text-sm font-semibold text-link underline">Join link</a>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function MembersSection({
  members,
}: {
  members: Array<{ id: string; name: string | null; image: string | null }>;
}) {
  return (
    <section className="space-y-3" aria-label="Members">
      <SectionHeader title="Members" description={`${members.length} member${members.length === 1 ? '' : 's'}.`} />
      {members.length === 0 ? <Empty>No members yet.</Empty> : (
        <ul className="surface divide-y">
          {members.map((member, index) => (
            <li key={member.id} className="flex items-center gap-3 px-4 py-3 text-sm">
              <UserAvatar name={member.name || 'Member'} />
              <span className="font-medium">{member.name || `Member ${index + 1}`}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function RulesSection({ community }: { community: CommunityDetail }) {
  // Only the keys adopted rule changes actually changed — the resolved
  // rulebook always carries every key, so it cannot label "(adopted rule)".
  const adopted = community.ruleOverrides ?? {};
  const resolved = resolveCommunityRules(community.memberCount, community.rules ?? adopted);
  const history = community.ruleHistory ?? [];
  return (
    <section className="space-y-3" aria-label="How we decide">
      <SectionHeader title="How we decide" description="This community’s rulebook, changed the same way it decides anything else: by vote." />
      <div className="surface space-y-4 p-4 sm:p-5">
        <ul className="list-disc space-y-1.5 pl-5 text-sm">
          <li>Any member can write a proposal and share it here.</li>
          {resolved.decisionMethod === 'classic' ? (
            <>
              <li>A proposal needs <b>{resolved.secondsRequired}</b> second{resolved.secondsRequired === 1 ? '' : 's'} before a vote{adopted.secondsRequired !== undefined || adopted.secondsPercent !== undefined ? ' (adopted rule)' : ' (default: 2% of members)'}.</li>
              <li>Proposals are discussed for <b>{resolved.discussionPeriodDays} day{resolved.discussionPeriodDays === 1 ? '' : 's'}</b> before a vote can open{adopted.discussionPeriodDays !== undefined ? ' (adopted rule)' : ' (default)'}.</li>
              <li>Votes stay open <b>{resolved.votingPeriodDays} day{resolved.votingPeriodDays === 1 ? '' : 's'}</b>{adopted.votingPeriodDays !== undefined ? ' (adopted rule)' : ' (default)'}.</li>
            </>
          ) : (
            <>
              <li>{resolved.agendaBar === 'none'
                ? 'A proposal reaches every member at once.'
                : resolved.agendaBar === 'one-second'
                  ? 'A proposal needs one second before it is decided.'
                  : <>A proposal needs <b>{resolved.secondsRequired}</b> second{resolved.secondsRequired === 1 ? '' : 's'} before it is decided.</>}
                {adopted.agendaBar !== undefined || adopted.secondsPercent !== undefined ? ' (adopted rule)' : ' (default)'}</li>
              <li>Members have <b>{resolved.responseWindowHours} hours</b> to respond to a proposal{adopted.responseWindowHours !== undefined ? ' (adopted rule)' : ' (default)'}.</li>
              <li>{resolved.decisionMethod === 'majority' || resolved.decisionMethod === 'supermajority'
                ? 'Decisions are made by an anonymous vote.'
                : 'A proposal is adopted unless a member objects; an objection opens an anonymous vote.'}</li>
            </>
          )}
          <li>{resolved.quorumPercent > 0
            ? <>Quorum: <b>{resolved.quorumPercent}%</b> of members must vote{adopted.quorumPercent !== undefined ? ' (adopted rule)' : ' (default)'}.</>
            : <>No turnout quorum{adopted.quorumPercent !== undefined ? ' (adopted rule)' : ' (default)'}.</>}</li>
          <li>Rule changes need at least <b>{resolved.ruleChangeThresholdPercent}%</b> of valid ballots For{adopted.ruleChangeThresholdPercent !== undefined ? ' (adopted rule)' : ' (default)'}{!resolved.decisionMethod || resolved.decisionMethod === 'classic' ? '; ordinary decisions need more For than Against' : ''}.</li>
          <li>There’s no leader role: the community runs on these shared rules.</li>
        </ul>
        <Callout tone="info" icon={Info} title="Enforced automatically">
          Rules are adopted automatically when a rule-change vote closes and passes — there is no apply step.
          A vote keeps the eligible voters, quorum, approval rule, and voting period that were set when it opened.
        </Callout>
        {history.length > 0 && (
          <div className="space-y-2 border-t pt-3">
            <p className="text-sm font-medium">Rule history</p>
            <ul className="space-y-1.5 text-sm text-muted-foreground">
              {history.map((h) => (
                <li key={h.pollId}>
                  <span className="font-medium text-foreground">{new Date(h.appliedAt).toLocaleDateString()}</span>
                  {' — '}
                  {describeRuleChange(h.changes).join('; ')}
                  {' '}
                  <span className="text-xs">({h.forCount} For, {h.againstCount} Against{h.quorumRequired > 0 ? `, quorum ${h.quorumRequired}` : ''})</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="text-sm">
          <Link href={`/communities/${community.id}/governance`} className="text-primary underline">
            Ways to decide
          </Link>
          {' '}<span className="text-muted-foreground">: documented variations and templates, with the evidence for and against each.</span>
        </p>
        <p className="text-sm">
          <Link href={`/communities/${community.id}/decisions`} className="text-primary underline">
            Decisions
          </Link>
          {' '}<span className="text-muted-foreground">: the register of outcomes this community has reached.</span>
        </p>
        <RuleAmendment community={community} />
      </div>
    </section>
  );
}
