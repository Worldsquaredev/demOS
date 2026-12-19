'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle, DialogTrigger,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { toast } from '@/components/ui/use-toast';

export interface CommunityInstitution {
  id: string;
  communityId: string;
  name: string;
  deliveryType: 'manual' | 'email' | 'webhook';
  target: string;
  deliveryStatus: 'manual' | 'pending-delivery';
  active: boolean;
}

export function useCommunityInstitutions(communityId: string | undefined | null, enabled = true) {
  return useQuery<CommunityInstitution[]>({
    queryKey: ['community-institutions', communityId],
    queryFn: async () => {
      const res = await fetch(`/api/communities/${communityId}/institutions`);
      if (!res.ok) throw new Error('Institutions unavailable');
      return res.json();
    },
    enabled: enabled && !!communityId,
    retry: false,
  });
}

/**
 * Member-only "suggest this completed decision for submission" flow.
 * The server is the authority: it re-validates completion, membership and
 * electorate, so the dialog only needs a community, a source and a target.
 */
export function SuggestSubmissionDialog({
  communityId,
  sourceType,
  sourceId,
  trigger,
}: {
  communityId: string;
  sourceType: 'poll' | 'proposal';
  sourceId: string;
  trigger?: React.ReactNode;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [institutionId, setInstitutionId] = useState('');
  const [pending, setPending] = useState(false);
  const { data: institutions } = useCommunityInstitutions(communityId, open);

  const submit = async () => {
    setPending(true);
    try {
      const res = await fetch('/api/submissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ communityId, sourceType, sourceId, institutionId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not suggest this submission');
      toast({ title: 'Submission suggested', description: 'Members can now approve or reject it.' });
      setOpen(false);
      queryClient.invalidateQueries({ queryKey: ['community-submissions', communityId] });
      router.push(`/submissions/${data.id}`);
    } catch (error) {
      toast({
        title: 'Could not suggest submission',
        description: error instanceof Error ? error.message : 'Something went wrong.',
        variant: 'destructive',
      });
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="outline" size="sm" shape="pill">
            <Send aria-hidden="true" /> Suggest submission
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Suggest a community submission</DialogTitle>
          <DialogDescription>
            This sends the completed decision and its results to an institution the community has
            recorded. Members approve it with a dedicated vote first — nothing is delivered yet.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="submission-institution">Send to</Label>
          <Select value={institutionId} onValueChange={setInstitutionId}>
            <SelectTrigger id="submission-institution">
              <SelectValue placeholder="Choose an institution" />
            </SelectTrigger>
            <SelectContent>
              {(institutions ?? []).map((i) => (
                <SelectItem key={i.id} value={i.id}>
                  {i.name} — {i.deliveryType === 'manual' ? 'manual delivery' : `${i.deliveryType} (delivery not yet available)`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {institutions && institutions.length === 0 && (
            <p className="text-sm text-muted-foreground">
              This community has no institutions yet. Add one from the community’s Submissions tab.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button onClick={submit} disabled={pending || !institutionId}>
            {pending ? 'Suggesting…' : 'Suggest submission'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
