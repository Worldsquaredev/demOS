'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Landmark, Pencil, Send, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle, DialogTrigger,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/use-toast';
import { ListRow } from '@/components/ds/list-row';
import { SectionHeader } from '@/components/ds/section-header';
import {
  useCommunityInstitutions, type CommunityInstitution,
} from '@/components/submissions/suggest-submission-dialog';

export interface CommunitySubmission {
  id: string;
  title: string;
  status: 'proposed' | 'voting' | 'approved' | 'rejected' | 'submitted';
  sourceType: 'poll' | 'proposal';
  institutionName?: string;
  automatic?: boolean;
  voteEndsAt?: string;
}

const STATUS_BADGE: Record<CommunitySubmission['status'], { variant: 'neutral' | 'info' | 'success' | 'warning' | 'secondary'; label: string }> = {
  proposed: { variant: 'neutral', label: 'Proposed' },
  voting: { variant: 'info', label: 'Voting' },
  approved: { variant: 'success', label: 'Approved' },
  rejected: { variant: 'warning', label: 'Rejected' },
  submitted: { variant: 'secondary', label: 'Submitted' },
};

export function useCommunitySubmissions(communityId: string | undefined, enabled = true) {
  return useQuery<CommunitySubmission[]>({
    queryKey: ['community-submissions', communityId],
    queryFn: async () => {
      const res = await fetch(`/api/submissions?communityId=${communityId}`);
      if (!res.ok) throw new Error('Submissions unavailable');
      return res.json();
    },
    enabled: enabled && !!communityId,
    retry: false,
  });
}

/** Sources the domain can accept: ended community polls and community proposals. */
function useSuggestableSources(communityId: string, enabled: boolean) {
  const polls = useQuery<Array<{ id: string; title: string; communityId?: string; proposalId?: string }>>({
    queryKey: ['ended-community-polls', communityId],
    queryFn: async () => {
      const res = await fetch('/api/polls?state=ended&limit=50');
      if (!res.ok) return [];
      const data = await res.json();
      const list = Array.isArray(data) ? data : data.polls ?? [];
      return list.filter((p: any) => p.communityId === communityId);
    },
    enabled,
  });
  const proposals = useQuery<Array<{ id: string; title: string; communityId?: string; status?: string }>>({
    queryKey: ['proposals'],
    queryFn: async () => {
      const res = await fetch('/api/proposals');
      if (!res.ok) return [];
      return res.json();
    },
    enabled,
  });
  const endedPollIds = new Set((polls.data ?? []).map((p) => p.id));
  const completedProposals = (proposals.data ?? []).filter((p) =>
    p.communityId === communityId &&
    (['ACCEPTED', 'PASSED', 'ARCHIVED'].includes(String(p.status ?? '').toUpperCase()) ||
      (polls.data ?? []).some((poll) => poll.proposalId === p.id)));
  return { polls: polls.data ?? [], proposals: completedProposals, loading: polls.isLoading || proposals.isLoading, endedPollIds };
}

async function apiError(res: Response, fallback: string): Promise<Error> {
  const data = await res.json().catch(() => ({}));
  return new Error((data as any).error || fallback);
}

function SuggestDialog({ communityId, onSuggested }: { communityId: string; onSuggested: () => void }) {
  const [open, setOpen] = useState(false);
  const [sourceType, setSourceType] = useState<'poll' | 'proposal'>('poll');
  const [sourceId, setSourceId] = useState('');
  const [institutionId, setInstitutionId] = useState('');
  const { data: institutions } = useCommunityInstitutions(communityId, open);
  const { polls, proposals, loading } = useSuggestableSources(communityId, open);
  const sources = sourceType === 'poll' ? polls : proposals;

  const mutation = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/submissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ communityId, sourceType, sourceId, institutionId }),
      });
      if (!res.ok) throw await apiError(res, 'Could not suggest this submission');
      return res.json();
    },
    onSuccess: () => {
      toast({ title: 'Submission suggested', description: 'Members can now approve or reject it.' });
      setOpen(false);
      setSourceId('');
      setInstitutionId('');
      onSuggested();
    },
    onError: (err: Error) => toast({ title: 'Could not suggest submission', description: err.message, variant: 'destructive' }),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline"><Send aria-hidden="true" /> Suggest</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Suggest a submission</DialogTitle>
          <DialogDescription>
            Send a completed community decision and its results to a recorded institution. Members
            approve it with a dedicated vote first — nothing is delivered yet.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="suggest-type">Source</Label>
            <Select value={sourceType} onValueChange={(v) => { setSourceType(v as 'poll' | 'proposal'); setSourceId(''); }}>
              <SelectTrigger id="suggest-type"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="poll">Completed poll</SelectItem>
                <SelectItem value="proposal">Completed proposal</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="suggest-source">{sourceType === 'poll' ? 'Poll' : 'Proposal'}</Label>
            <Select value={sourceId} onValueChange={setSourceId} disabled={loading}>
              <SelectTrigger id="suggest-source">
                <SelectValue placeholder={loading ? 'Loading…' : 'Choose a completed decision'} />
              </SelectTrigger>
              <SelectContent>
                {sources.map((s) => <SelectItem key={s.id} value={s.id}>{s.title}</SelectItem>)}
              </SelectContent>
            </Select>
            {!loading && sources.length === 0 && (
              <p className="text-sm text-muted-foreground">
                No completed {sourceType === 'poll' ? 'polls' : 'proposals'} in this community yet.
              </p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="suggest-institution">Send to</Label>
            <Select value={institutionId} onValueChange={setInstitutionId}>
              <SelectTrigger id="suggest-institution"><SelectValue placeholder="Choose an institution" /></SelectTrigger>
              <SelectContent>
                {(institutions ?? []).map((i) => (
                  <SelectItem key={i.id} value={i.id}>
                    {i.name} — {i.deliveryType === 'manual' ? 'manual delivery' : `${i.deliveryType} (delivery not yet available)`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {institutions && institutions.length === 0 && (
              <p className="text-sm text-muted-foreground">Add an institution first below.</p>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button onClick={() => mutation.mutate()} disabled={mutation.isPending || !sourceId || !institutionId}>
            {mutation.isPending ? 'Suggesting…' : 'Suggest submission'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function InstitutionForm({
  communityId,
  existing,
  onDone,
}: {
  communityId: string;
  existing?: CommunityInstitution;
  onDone: () => void;
}) {
  const [name, setName] = useState(existing?.name ?? '');
  const [deliveryType, setDeliveryType] = useState<CommunityInstitution['deliveryType']>(existing?.deliveryType ?? 'manual');
  const [target, setTarget] = useState(existing?.target ?? '');

  const mutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(
        existing ? `/api/communities/${communityId}/institutions/${existing.id}` : `/api/communities/${communityId}/institutions`,
        {
          method: existing ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, deliveryType, target }),
        });
      if (!res.ok) throw await apiError(res, 'Could not save the institution');
      return res.json();
    },
    onSuccess: () => {
      toast({ title: existing ? 'Institution updated' : 'Institution added' });
      onDone();
    },
    onError: (err: Error) => toast({ title: 'Could not save institution', description: err.message, variant: 'destructive' }),
  });

  return (
    <form
      className="space-y-3 rounded-2xl border p-4"
      onSubmit={(e) => { e.preventDefault(); mutation.mutate(); }}
    >
      <div className="space-y-2">
        <Label htmlFor={existing ? `inst-name-${existing.id}` : 'inst-name'}>Name</Label>
        <Input
          id={existing ? `inst-name-${existing.id}` : 'inst-name'}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. City council office"
          maxLength={200}
          required
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor={existing ? `inst-type-${existing.id}` : 'inst-type'}>Delivery</Label>
        <Select value={deliveryType} onValueChange={(v) => setDeliveryType(v as CommunityInstitution['deliveryType'])}>
          <SelectTrigger id={existing ? `inst-type-${existing.id}` : 'inst-type'}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="manual">Manual — a member delivers it</SelectItem>
            <SelectItem value="email">Email (delivery adapter not yet available)</SelectItem>
            <SelectItem value="webhook">Webhook (delivery adapter not yet available)</SelectItem>
          </SelectContent>
        </Select>
        {deliveryType !== 'manual' && (
          <p className="text-xs text-muted-foreground">
            The destination is recorded for later. demOS cannot send {deliveryType} deliveries yet —
            nothing will be emailed or posted automatically.
          </p>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor={existing ? `inst-target-${existing.id}` : 'inst-target'}>
          {deliveryType === 'manual' ? 'Destination or instructions' : deliveryType === 'email' ? 'Email address' : 'Webhook URL (HTTPS)'}
        </Label>
        <Input
          id={existing ? `inst-target-${existing.id}` : 'inst-target'}
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          placeholder={deliveryType === 'manual' ? 'e.g. Hand to the clerk at town hall' : deliveryType === 'email' ? 'name@example.gov' : 'https://example.gov/hook'}
          maxLength={2000}
          required
        />
      </div>
      <Button type="submit" size="sm" disabled={mutation.isPending}>
        {mutation.isPending ? 'Saving…' : existing ? 'Save changes' : 'Add institution'}
      </Button>
    </form>
  );
}

function InstitutionsDialog({ communityId, onChanged }: { communityId: string; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const { data: institutions, isLoading } = useCommunityInstitutions(communityId, open);
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['community-institutions', communityId] });
    onChanged();
  };

  const remove = useMutation({
    mutationFn: async (instId: string) => {
      const res = await fetch(`/api/communities/${communityId}/institutions/${instId}`, { method: 'DELETE' });
      if (!res.ok) throw await apiError(res, 'Could not remove the institution');
    },
    onSuccess: () => {
      toast({ title: 'Institution removed' });
      refresh();
    },
    onError: (err: Error) => toast({ title: 'Could not remove institution', description: err.message, variant: 'destructive' }),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline"><Building2 aria-hidden="true" /> Institutions</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Institutions</DialogTitle>
          <DialogDescription>
            Where this community sends approved decisions. Removal keeps the record so past
            submissions still name their destination.
          </DialogDescription>
        </DialogHeader>
        {isLoading ? (
          <Skeleton className="h-24 w-full rounded-2xl" />
        ) : (
          <div className="space-y-3">
            {(institutions ?? []).map((inst) => (
              <div key={inst.id} className="rounded-2xl border p-4">
                {editingId === inst.id ? (
                  <InstitutionForm
                    communityId={communityId}
                    existing={inst}
                    onDone={() => { setEditingId(null); refresh(); }}
                  />
                ) : (
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold">{inst.name}</p>
                      <p className="mt-0.5 truncate text-sm text-muted-foreground">{inst.target}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {inst.deliveryType === 'manual'
                          ? 'Manual delivery — a member marks it submitted.'
                          : `${inst.deliveryType} — delivery adapter not yet available; recorded only.`}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <Button variant="ghost" size="sm" onClick={() => setEditingId(inst.id)} aria-label={`Edit ${inst.name}`}>
                        <Pencil aria-hidden="true" />
                      </Button>
                      <Button
                        variant="ghost" size="sm" aria-label={`Remove ${inst.name}`}
                        disabled={remove.isPending}
                        onClick={() => { if (window.confirm(`Remove ${inst.name}? Past submissions keep the record.`)) remove.mutate(inst.id); }}
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            ))}
            {institutions && institutions.length === 0 && (
              <p className="text-sm text-muted-foreground">No institutions recorded yet.</p>
            )}
            <InstitutionForm communityId={communityId} onDone={refresh} />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function SubmissionsSection({ communityId, isMember }: { communityId: string; isMember: boolean }) {
  const queryClient = useQueryClient();
  const { data: submissions, isLoading, isError } = useCommunitySubmissions(communityId, isMember);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['community-submissions', communityId] });

  if (!isMember) {
    return (
      <EmptyState
        icon={Landmark}
        title="Members only"
        description="Community submissions are visible to members of this community."
      />
    );
  }

  return (
    <div className="space-y-4">
      <SectionHeader
        title="Submissions"
        description="Send approved community decisions to recorded institutions. Members approve each submission first; delivery to institutions is manual."
        action={
          <div className="flex shrink-0 gap-2">
            <InstitutionsDialog communityId={communityId} onChanged={refresh} />
            <SuggestDialog communityId={communityId} onSuggested={refresh} />
          </div>
        }
      />
      {isLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-16 w-full rounded-2xl" />
          <Skeleton className="h-16 w-full rounded-2xl" />
        </div>
      ) : isError ? (
        <EmptyState
          icon={Landmark}
          title="Submissions unavailable"
          description="Community submissions couldn't be loaded."
        />
      ) : submissions && submissions.length > 0 ? (
        <div className="space-y-2">
          {submissions.map((s) => {
            const badge = STATUS_BADGE[s.status] ?? STATUS_BADGE.proposed;
            return (
              <ListRow
                key={s.id}
                href={`/submissions/${s.id}`}
                icon={Landmark}
                title={s.title}
                meta={`${s.institutionName ?? 'Institution'} · ${s.sourceType}${s.automatic ? ' · automatic' : ''}`}
                trailing={<Badge variant={badge.variant}>{badge.label}</Badge>}
              />
            );
          })}
        </div>
      ) : (
        <EmptyState
          icon={Landmark}
          title="No submissions yet"
          description="Suggest a completed poll or proposal and members will vote on sending it."
        />
      )}
    </div>
  );
}
