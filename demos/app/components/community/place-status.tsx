'use client';

// Round three (ADR 079): place groups. A group that speaks for everyone in
// a place with its own government is advisory with fixed rules; any other
// group can be reported for claiming a place, and its members review it.
import Link from 'next/link';
import { useState } from 'react';
import { useSession } from 'next-auth/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Flag, Landmark } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import { Callout } from '@/components/ds/callout';

export interface PlaceInfo {
  name: string;
  via: 'claim' | 'review';
  notice: string;
}

interface PlaceReportState {
  count: number;
  reviewPollId: string | null;
  reviewOpen: boolean;
  reviewFailed: boolean;
}

export const PLACE_GROUP_TITLE = 'Place group · advisory';
export const PLACE_GROUP_RULES_NOTE =
  'Its rules are fixed so it stays open and fair to newcomers: only the reminder settings can be changed, and no role can be given powers.';

export function PlaceStatus({ communityId, place, isMember }: {
  communityId: string; place: PlaceInfo | null | undefined; isMember: boolean;
}) {
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const { data: reports } = useQuery<PlaceReportState>({
    queryKey: ['reports', communityId, 'community'],
    queryFn: async () => {
      const res = await fetch(`/api/reports?targetId=${encodeURIComponent(communityId)}&targetType=community`);
      if (!res.ok) throw new Error('Failed to load reports');
      return res.json();
    },
    enabled: communityId !== 'global',
  });

  if (communityId === 'global') return null;

  if (place) {
    return (
      <Callout tone="info" icon={Landmark} title={PLACE_GROUP_TITLE}>
        <p>This group speaks for everyone in {place.name}. {place.notice}</p>
        <p className="mt-1">{PLACE_GROUP_RULES_NOTE}</p>
        {place.via === 'review' && (
          <p className="mt-1">Members decided in a review that this group speaks for a place.</p>
        )}
      </Callout>
    );
  }

  const report = async () => {
    setSending(true);
    try {
      const res = await fetch('/api/reports', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetId: communityId, targetType: 'community', category: 'place-claim' }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Report failed');
      queryClient.invalidateQueries({ queryKey: ['reports', communityId, 'community'] });
      toast({ title: 'Reported', description: isMember ? 'Members will review whether this group speaks for a place.' : 'Your report is shown on this page and in the moderation ledger.' });
      setConfirming(false);
    } catch (err) {
      toast({ title: 'Error', description: (err as Error).message, variant: 'destructive' });
    } finally {
      setSending(false);
    }
  };

  const count = reports?.count ?? 0;
  return (
    <div className="space-y-2 text-sm">
      {count > 0 && (
        <Callout tone="warning" icon={Flag} title={`Reported as speaking for a place · ${count} report${count === 1 ? '' : 's'}`}>
          <p>
            {count === 1 ? 'A member says' : `${count} members say`} this group claims to speak for everyone in a place with its own government, but it was not created as a place group.
            {reports?.reviewOpen && reports.reviewPollId && <> Members are reviewing it: <Link href={`/polls/${encodeURIComponent(reports.reviewPollId)}`}>see the review vote</Link>.</>}
            {reports?.reviewFailed && ' Members reviewed it and decided it represents its own members.'}
          </p>
        </Callout>
      )}
      {session?.user && !confirming && (
        <button type="button" onClick={() => setConfirming(true)} className="text-xs text-muted-foreground underline hover:text-foreground">
          Report: this group claims to speak for a place
        </button>
      )}
      {session?.user && confirming && (
        <div className="space-y-2 rounded-2xl border p-3">
          <p>
            Report this group if it claims to speak for everyone in a place with its own government (a city, county, state or province, country, tribal nation or region) without being a place group.
            {isMember ? ' Members then vote on whether it becomes a place group: advisory, with fixed rules.' : ' Your report is shown publicly; only members can open a review.'}
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={sending} onClick={() => void report()}>{sending ? 'Reporting…' : 'Report'}</Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button>
          </div>
        </div>
      )}
    </div>
  );
}
