'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, FileText, Plus, ShieldAlert, ThumbsUp, Vote } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Callout } from '@/components/ds/callout';
import { ListRow } from '@/components/ds/list-row';
import { SectionHeader } from '@/components/ds/section-header';
import { toast } from '@/components/ui/use-toast';
import { PHASE_LABEL, proposalPhase, voteKind } from '@/lib/ui/proposal-stage';
import { resolveCommunityRules, ruleChangeGate } from '@/lib/community-governance';
import { isVoteOpen, type CommunityDetail } from './use-community';
import { useGlobalPolls } from './global-polls';

const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">{children}</p>
);

export function ProposalsSection({ community, isMember }: { community: CommunityDetail; isMember: boolean }) {
  const queryClient = useQueryClient();
  const { data: myProposals } = useQuery<Array<{ id: string; title: string; communityId?: string | null }>>({
    queryKey: ['proposals'],
    queryFn: async () => {
      const res = await fetch('/api/proposals');
      if (!res.ok) throw new Error('Failed to load proposals');
      return res.json();
    },
    enabled: isMember,
  });
  const unlinked = (myProposals ?? []).filter((p) => !p.communityId);
  const link = useMutation({
    mutationFn: async (proposalId: string) => {
      const res = await fetch(`/api/proposals/${proposalId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ communityId: community.id }),
      });
      if (!res.ok) throw new Error('Failed to link proposal');
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['community', community.id] });
      queryClient.invalidateQueries({ queryKey: ['proposals'] });
      toast({ title: 'Proposal linked to community' });
    },
    onError: (err: Error) => toast({ title: 'Error', description: err.message, variant: 'destructive' }),
  });

  return (
    <section className="space-y-3" aria-label="Proposals">
      <SectionHeader
        title="Proposals"
        description="Ideas in front of the community. Seconding means it’s worth a vote, not agreement."
        action={
          isMember ? (
            <Button asChild size="sm" variant="outline" shape="pill">
              <Link href={`/proposals/new?communityId=${community.id}`}><Plus aria-hidden="true" /> New</Link>
            </Button>
          ) : undefined
        }
      />
      {isMember && unlinked.length > 0 && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const v = (new FormData(e.currentTarget).get('proposal') as string) || '';
            if (v) link.mutate(v);
          }}
        >
          <label className="min-w-0 flex-1 text-sm font-medium">
            Link one of your proposals
            <select name="proposal" defaultValue="" className="mt-1 h-11 w-full rounded-xl border border-input bg-card px-3 text-sm">
              <option value="" disabled>Choose a proposal…</option>
              {unlinked.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select>
          </label>
          <Button type="submit" variant="outline" disabled={link.isPending}>Link</Button>
        </form>
      )}
      {community.proposals.length === 0 ? (
        <Empty>No proposals yet.</Empty>
      ) : (
        <ul className="grid gap-2.5 md:grid-cols-2">
          {community.proposals.map((p) => {
            const rules = resolveCommunityRules(community.memberCount, community.rules);
            const gate = p.ruleChange ? ruleChangeGate(rules)
              : { secondsRequired: rules.secondsRequired };
            const validSeconds = [...new Set(p.seconds ?? [])].filter(
              (s) => s !== p.authorId && community.memberIds.includes(s)
            );
            const phase = proposalPhase({ seconds: validSeconds, secondsRequired: gate.secondsRequired, votes: community.polls.filter((v) => v.proposalId === p.id) });
            const seconds = validSeconds.length;
            return (
              <li key={p.id}>
                <ListRow
                  href={`/proposals/${p.id}`}
                  icon={FileText}
                  tone="teal"
                  title={p.title}
                  meta={
                    <span className="inline-flex items-center gap-1.5">
                      {PHASE_LABEL[phase]} · <ThumbsUp className="h-3 w-3" aria-hidden="true" /> {seconds}/{gate.secondsRequired} second{gate.secondsRequired === 1 ? '' : 's'}
                    </span>
                  }
                />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const KIND_LABEL = { rules: 'Rule change vote', removal: 'Removal vote', proposal: 'Proposal vote', poll: 'Poll' };

export function PollsSection({ community, isMember }: { community: CommunityDetail; isMember: boolean }) {
  const isGlobal = community.id === 'global';
  // ADR 046: the catalogue polls are ordinary polls of the global
  // community — same row, after the community's own (newer) polls.
  const { data: gpolls } = useGlobalPolls(isGlobal);
  const catalogue = isGlobal ? (gpolls?.polls ?? []) : [];
  return (
    <section className="space-y-3" aria-label="Polls and votes">
      <SectionHeader
        title="Polls and votes"
        description="Quick questions, proposal votes, and rule changes."
        action={
          isMember ? (
            <Button asChild size="sm" variant="outline" shape="pill">
              <Link href={`/polls/create?communityId=${community.id}`}><Plus aria-hidden="true" /> New poll</Link>
            </Button>
          ) : undefined
        }
      />
      {community.polls.length === 0 && catalogue.length === 0 ? (
        <Empty>No polls yet.</Empty>
      ) : (
        <ul className="grid gap-2.5 md:grid-cols-2">
          {community.polls.map((p) => (
            <li key={p.id}>
              <ListRow
                href={`/polls/${p.id}`}
                icon={BarChart3}
                tone="violet"
                title={p.title}
                meta={KIND_LABEL[voteKind(p.proposalId)]}
                trailing={<Badge variant={isVoteOpen(p) ? 'success' : 'neutral'}>{isVoteOpen(p) ? 'Open' : p.status === 'DRAFT' ? 'Draft' : 'Closed'}</Badge>}
              />
            </li>
          ))}
          {catalogue.map((p) => (
            <li key={p.id}>
              <ListRow
                href={`/polls/${p.id}`}
                icon={BarChart3}
                tone="violet"
                title={p.question}
                meta={KIND_LABEL.poll}
                trailing={<Badge variant="success">Open</Badge>}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ElectionsSection({
  community,
  isMember,
  onCreate,
}: {
  community: CommunityDetail;
  isMember: boolean;
  onCreate: () => void;
}) {
  return (
    <section className="space-y-3" aria-label="Elections">
      <SectionHeader
        title="Elections"
        action={isMember ? <Button size="sm" variant="outline" shape="pill" onClick={onCreate}><Plus aria-hidden="true" /> New election</Button> : undefined}
      />
      <Callout tone="warning" icon={ShieldAlert} title="Available · Unverified">
        Community elections work for internal decisions. Candidate identity and results are not independently
        verified — they are not for public office.
      </Callout>
      {community.elections.length === 0 ? (
        <Empty>No elections yet.</Empty>
      ) : (
        <ul className="grid gap-2.5 md:grid-cols-2">
          {community.elections.map((e) => (
            <li key={e.id}>
              <ListRow
                href={`/elections/${e.id}`}
                icon={Vote}
                tone="blue"
                title={e.title}
                meta={[e.electionType?.replaceAll('_', ' ').toLowerCase(), e.status?.toLowerCase().replaceAll('_', ' ')].filter(Boolean).join(' · ')}
                trailing={<Badge variant="warning">Unverified</Badge>}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
