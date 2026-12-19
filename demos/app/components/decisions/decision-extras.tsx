'use client';
// 5b/I+J: challenge and follow-through blocks for a decided proposal.
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSession } from 'next-auth/react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';

interface ChallengeState {
  challenge: { id: string; reason: string; authorId: string } | null;
  supportCount: number;
  supportedBy: string[];
  needed: number;
  met: boolean;
  outcomeState: string | null;
  windowDays: number;
  closedAt: number | null;
}
interface FollowState { follow: { responsibleId: string; status: string } | null }

const STATUS_LABEL: Record<string, string> = {
  'proposed': 'Waiting for the named member to accept',
  'not-started': 'Not started',
  'under-way': 'Under way',
  'done': 'Done',
};

export function DecisionExtras({ proposalId, proposalAuthorId, memberIds, memberNames }: {
  proposalId: string;
  proposalAuthorId?: string;
  memberIds: string[];
  memberNames?: Record<string, string>;
}) {
  const { data: session } = useSession();
  const userId = session?.user?.id ?? session?.user?.email;
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');

  const { data: ch } = useQuery<ChallengeState>({
    queryKey: ['challenge', proposalId],
    queryFn: async () => (await fetch(`/api/proposals/${proposalId}/challenge`)).json(),
  });
  const { data: fl } = useQuery<FollowState>({
    queryKey: ['follow', proposalId],
    queryFn: async () => (await fetch(`/api/proposals/${proposalId}/follow`)).json(),
  });

  const challengeMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/proposals/${proposalId}/challenge`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      });
      if (!res.ok) throw new Error((await res.text()) || 'Could not challenge');
    },
    onSuccess: () => {
      setReason('');
      toast({ title: 'Challenge published' });
      void queryClient.invalidateQueries({ queryKey: ['challenge', proposalId] });
      void queryClient.invalidateQueries({ queryKey: ['proposal', proposalId] });
    },
    onError: (e: Error) => toast({ title: 'Could not challenge', description: e.message, variant: 'destructive' }),
  });
  const supportMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/challenges/${ch!.challenge!.id}/support`, { method: 'POST' });
      if (!res.ok) throw new Error((await res.text()) || 'Could not support');
    },
    onSuccess: () => {
      toast({ title: 'Support added' });
      void queryClient.invalidateQueries({ queryKey: ['challenge', proposalId] });
    },
    onError: (e: Error) => toast({ title: 'Could not support', description: e.message, variant: 'destructive' }),
  });
  const followCreate = useMutation({
    mutationFn: async (responsibleId: string) => {
      const res = await fetch(`/api/proposals/${proposalId}/follow`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ responsibleId }),
      });
      if (!res.ok) throw new Error((await res.text()) || 'Could not name a member');
    },
    onSuccess: () => {
      toast({ title: 'Follow-through named' });
      void queryClient.invalidateQueries({ queryKey: ['follow', proposalId] });
    },
    onError: (e: Error) => toast({ title: 'Could not name a member', description: e.message, variant: 'destructive' }),
  });
  const followUpdate = useMutation({
    mutationFn: async (status: string) => {
      const res = await fetch(`/api/proposals/${proposalId}/follow`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error((await res.text()) || 'Could not update');
    },
    onSuccess: () => {
      toast({ title: 'Follow-through updated' });
      void queryClient.invalidateQueries({ queryKey: ['follow', proposalId] });
    },
    onError: (e: Error) => toast({ title: 'Could not update', description: e.message, variant: 'destructive' }),
  });

  const decided = ch && ['adopted', 'not-adopted', 'challenged', 'overturned', 'confirmed', 'kept-after-review'].includes(ch.outcomeState ?? '');
  if (!decided) return null;
  const name = (id: string) => memberNames?.[id] ?? 'a member';
  const windowOpen = ch!.closedAt != null && Date.now() <= ch!.closedAt + ch!.windowDays * 86400000;
  const challengeable = windowOpen && ['adopted', 'not-adopted'].includes(ch!.outcomeState ?? '');
  const mySupport = !!userId && ch!.supportedBy.includes(userId);

  return (
    <Card className="space-y-4 p-4 sm:p-5" aria-label="Challenge and follow-through">
      {ch!.challenge ? (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-foreground">
            Challenged{ch!.met ? ' — a challenge vote is opening' : ` — ${ch!.supportCount} of ${Math.max(1, ch!.needed)} supporting members`}
          </p>
          <p className="text-sm text-muted-foreground break-words">{ch!.challenge.reason}</p>
          {!mySupport && !ch!.met && (
            <Button size="sm" shape="pill" variant="outline"
              disabled={supportMutation.isPending}
              onClick={() => supportMutation.mutate()}>
              Support this challenge
            </Button>
          )}
        </div>
      ) : challengeable ? (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-foreground">Challenge this outcome</p>
          <p className="text-xs text-muted-foreground">
            If enough members support a challenge within {ch!.windowDays} days of the decision, the outcome is put to a challenge vote.
          </p>
          <textarea
            rows={2} value={reason} onChange={(e) => setReason(e.target.value)}
            maxLength={2000} aria-label="Reason for the challenge"
            placeholder="Why should this outcome be reconsidered?"
            className="w-full rounded-xl border bg-transparent px-3 py-2 text-sm"
          />
          <Button size="sm" shape="pill" variant="outline"
            disabled={!reason.trim() || challengeMutation.isPending}
            onClick={() => challengeMutation.mutate()}>
            Publish challenge
          </Button>
        </div>
      ) : null}

      {ch!.outcomeState === 'adopted' && (
        <div className="space-y-2 border-t pt-3">
          <p className="text-sm font-semibold text-foreground">Follow-through</p>
          {fl?.follow ? (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">
                {name(fl.follow.responsibleId)} is responsible · {STATUS_LABEL[fl.follow.status] ?? fl.follow.status}
              </p>
              {userId === fl.follow.responsibleId && (
                <div className="flex flex-wrap gap-2">
                  {fl.follow.status === 'proposed' && (
                    <Button size="sm" shape="pill" variant="outline" disabled={followUpdate.isPending}
                      onClick={() => followUpdate.mutate('not-started')}>Accept</Button>
                  )}
                  {fl.follow.status === 'not-started' && (
                    <Button size="sm" shape="pill" variant="outline" disabled={followUpdate.isPending}
                      onClick={() => followUpdate.mutate('under-way')}>Mark under way</Button>
                  )}
                  {fl.follow.status === 'under-way' && (
                    <Button size="sm" shape="pill" variant="outline" disabled={followUpdate.isPending}
                      onClick={() => followUpdate.mutate('done')}>Mark done</Button>
                  )}
                </div>
              )}
            </div>
          ) : userId === proposalAuthorId ? (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">Name the member responsible for carrying this out.</p>
              <select
                aria-label="Responsible member" defaultValue=""
                className="rounded-xl border bg-transparent px-3 py-2 text-sm"
                onChange={(e) => e.target.value && followCreate.mutate(e.target.value)}
              >
                <option value="" disabled>Choose a member</option>
                {memberIds.map((m) => <option key={m} value={m}>{name(m)}</option>)}
              </select>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No member has been named yet.</p>
          )}
        </div>
      )}
    </Card>
  );
}
