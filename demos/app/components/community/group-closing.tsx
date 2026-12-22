'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { LogOut, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';

/**
 * Leaving and closing a group (owner, 2026-12-21). The creator may delete
 * a group nobody else ever joined; a group with members is archived (made
 * read-only) by a rule change that needs at least two-thirds of the votes.
 * Any member may leave.
 */
export function GroupClosing({ communityId, canDelete, isMember, archived }: {
  communityId: string; canDelete: boolean; isMember: boolean; archived: boolean;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [confirm, setConfirm] = useState<'delete' | 'leave' | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (kind: 'delete' | 'leave') => {
    setBusy(true);
    try {
      const res = await fetch(kind === 'delete' ? `/api/communities/${communityId}` : `/api/communities/${communityId}/leave`,
        { method: kind === 'delete' ? 'DELETE' : 'POST' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Failed');
      toast({ title: kind === 'delete' ? 'Group deleted' : 'You left the group' });
      await queryClient.invalidateQueries();
      router.push('/communities');
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      toast({ title: 'Could not do that', description: reason === 'has-members' ? 'Someone else has joined, so the group can only be archived by a vote.' : reason, variant: 'destructive' });
    } finally { setBusy(false); setConfirm(null); }
  };

  if (!isMember) return null;
  return (
    <section aria-labelledby="group-closing-title" className="mt-6 space-y-3 border-t pt-4">
      <h3 id="group-closing-title" className="font-semibold">Leave or close</h3>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" disabled={busy} onClick={() => setConfirm('leave')}><LogOut aria-hidden="true" /> Leave group</Button>
        {canDelete && <Button variant="outline" size="sm" disabled={busy} onClick={() => setConfirm('delete')} className="text-destructive"><Trash2 aria-hidden="true" /> Delete this group</Button>}
      </div>
      {confirm && (
        <div role="alertdialog" aria-labelledby="group-closing-confirm" className="space-y-2 rounded-2xl border p-3 text-sm">
          <p id="group-closing-confirm">{confirm === 'delete'
            ? 'Nobody else has joined, so you can delete this group. It disappears for good, on every device.'
            : 'Your signed history stays in the group. Rejoining a private group needs a new invitation.'}</p>
          <div className="flex gap-2">
            <Button size="sm" variant={confirm === 'delete' ? 'destructive' : 'default'} disabled={busy} onClick={() => void run(confirm)}>{confirm === 'delete' ? 'Delete' : 'Leave'}</Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>Cancel</Button>
          </div>
        </div>
      )}
      {!canDelete && !archived && (
        <p className="text-sm text-muted-foreground">
          To close a group that has other members, propose “Archive the group (read-only)” in <Link href={`/communities/${communityId}/governance`} className="font-semibold text-link underline">How we decide</Link>. It needs at least two-thirds of the votes.
        </p>
      )}
    </section>
  );
}
