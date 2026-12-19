'use client';

import { useState } from 'react';
import { useSession } from 'next-auth/react';
import { useQueryClient } from '@tanstack/react-query';
import { Flag } from 'lucide-react';
import { toast } from '@/components/ui/use-toast';

const CATEGORIES = [
  { value: 'hate', label: 'Hate speech' },
  { value: 'violence', label: 'Calls for violence' },
  { value: 'illegal', label: 'Illegal content' },
  { value: 'harassment', label: 'Harassment' },
  { value: 'spam', label: 'Spam' },
  { value: 'community-rule', label: 'Breaks community rules' },
];

// Flag button + inline category picker. The member decides what rule was
// broken; the community decides what happens next.
export function ReportButton({ targetId, targetType = 'comment' }: { targetId: string; targetType?: string }) {
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);

  if (!session?.user) return null;

  const report = async (category: string) => {
    setSending(true);
    try {
      const res = await fetch('/api/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetId, targetType, category }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Failed');
      queryClient.invalidateQueries({ queryKey: ['reports', targetId] });
      toast({ title: 'Reported', description: 'The community will review this.' });
      setOpen(false);
    } catch (err) {
      toast({ title: 'Error', description: (err as Error).message, variant: 'destructive' });
    } finally {
      setSending(false);
    }
  };

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="text-muted-foreground hover:text-destructive transition-colors"
        title="Report this content"
        aria-label="Report"
      >
        <Flag className="h-3.5 w-3.5" />
      </button>
    );
  }

  return (
    <span className="inline-flex flex-col gap-1 rounded-md border bg-background p-2 text-xs">
      <span className="font-medium">What rule does this break?</span>
      {CATEGORIES.map((c) => (
        <button
          key={c.value}
          disabled={sending}
          onClick={() => report(c.value)}
          className="text-left px-2 py-1 rounded hover:bg-accent"
        >
          {c.label}
        </button>
      ))}
      <button onClick={() => setOpen(false)} className="text-muted-foreground underline mt-1">
        Cancel
      </button>
    </span>
  );
}
