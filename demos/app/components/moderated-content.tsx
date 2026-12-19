'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Flag, EyeOff, Trash2 } from 'lucide-react';

const LABELS: Record<string, string> = {
  hate: 'hate speech',
  violence: 'calls for violence',
  illegal: 'illegal content',
  harassment: 'harassment',
  spam: 'spam',
  'community-rule': 'community rules',
};

// Wraps user content with moderation state:
//   flagged → blurred + warning; each member chooses to reveal (soft-hide)
//   hidden/removed → replaced by a notice; content never rendered (hard-hide)
// M6d: illegal-flagged content also offers "Purge from this node" — a
// sovereign local delete by fingerprint (ADR 024/043). Other nodes keep
// their own copies; the purge is logged publicly without the content.
export function ModeratedContent({
  targetId, targetType = 'comment', children,
}: { targetId: string; targetType?: string; children: React.ReactNode }) {
  const [revealed, setRevealed] = useState(false);
  const [purged, setPurged] = useState(false);
  const [purging, setPurging] = useState(false);
  const [purgeError, setPurgeError] = useState('');
  const queryClient = useQueryClient();
  const { data } = useQuery<{
    status: string; categories: string[]; reviewPollId?: string | null;
    reviewEndsAt?: string | null; reviewOpen?: boolean; reviewFailed?: boolean;
  }>({
    queryKey: ['reports', targetId],
    queryFn: async () => {
      const res = await fetch(`/api/reports?targetId=${targetId}&targetType=${targetType}`);
      if (!res.ok) return { status: 'clean', categories: [] };
      return res.json();
    },
  });

  const purge = async () => {
    setPurging(true);
    setPurgeError('');
    try {
      const res = await fetch('/api/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'purge', targetId, targetType }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Failed');
      setPurged(true);
      queryClient.invalidateQueries({ queryKey: ['reports-ledger'] });
    } catch (err) {
      setPurgeError((err as Error).message);
    } finally {
      setPurging(false);
    }
  };

  const status = purged ? 'purged' : (data?.status ?? 'clean');
  if (status === 'clean') return <>{children}</>;

  if (status === 'purged') {
    return (
      <p className="text-sm italic text-muted-foreground flex items-center gap-2">
        <EyeOff className="h-4 w-4" />
        Purged from this node — content withheld by fingerprint.
      </p>
    );
  }

  if (status === 'hidden' || status === 'removed') {
    const illegal = data!.categories.includes('illegal');
    return (
      <div>
        <p className="text-sm italic text-muted-foreground flex items-center gap-2">
          <EyeOff className="h-4 w-4" />
          {status === 'removed'
            ? 'Removed by community vote.'
            : `Hidden pending review — reported for ${data!.categories.map((c) => LABELS[c] ?? c).join(', ')}.`}
          {status !== 'removed' && data?.reviewOpen && data?.reviewEndsAt &&
            ` Removal review closes ${new Date(data.reviewEndsAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.`}
          {status !== 'removed' && data?.reviewFailed && ' The community did not vote to remove this.'}
        </p>
        {illegal && (
          <p className="text-xs text-muted-foreground mt-1 flex items-center gap-2">
            <button
              onClick={purge}
              disabled={purging}
              className="inline-flex items-center gap-1 underline decoration-dotted hover:text-destructive"
              title="Refuse to hold or serve this content on this node — logged publicly by fingerprint only. Other nodes are not compelled."
            >
              <Trash2 className="h-3 w-3" />
              {purging ? 'Purging…' : 'Purge from this node'}
            </button>
            {purgeError && <span role="alert" className="text-destructive">{purgeError}</span>}
          </p>
        )}
      </div>
    );
  }

  // flagged → soft-hide
  return (
    <div>
      <p className="text-xs text-amber-600 dark:text-amber-500 flex items-center gap-1.5 mb-1">
        <Flag className="h-3 w-3" />
        Flagged for {data!.categories.map((c) => LABELS[c] ?? c).join(', ')} — under community review.
        {data?.reviewOpen && data?.reviewEndsAt &&
          ` Removal review closes ${new Date(data.reviewEndsAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.`}
        {data?.reviewFailed && ' The community did not vote to remove this.'}
        {data?.reviewOpen && data?.reviewPollId && (
          <>
            {' '}<a href={`/polls/${data.reviewPollId}`} className="underline">Vote on removal</a>
          </>
        )}
      </p>
      {revealed ? (
        <div>{children}</div>
      ) : (
        <button
          onClick={() => setRevealed(true)}
          className="text-sm text-muted-foreground italic underline decoration-dotted"
        >
          Content flagged by members — click to view
        </button>
      )}
    </div>
  );
}
