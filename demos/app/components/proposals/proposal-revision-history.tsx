'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { History } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';

interface ProposalVersion {
  id: string;
  version: number;
  title: string;
  description?: string;
  sections?: Array<{ id?: string; title?: string; content?: string; order?: number }>;
  createdAt?: string;
}

/**
 * Read-only revision history. Every save is snapshotted server-side, so
 * readers can see how the text evolved; restoring is not offered.
 */
export function ProposalRevisionHistory({ proposalId }: { proposalId: string }) {
  const [open, setOpen] = useState(false);
  const { data: versions, isLoading, isError } = useQuery<ProposalVersion[]>({
    queryKey: ['proposal-versions', proposalId],
    queryFn: async () => {
      const res = await fetch(`/api/proposals/${proposalId}/versions`);
      if (!res.ok) throw new Error('Failed to load revisions');
      return res.json();
    },
    enabled: open,
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <History aria-hidden="true" /> Revision history
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[80vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Revision history</DialogTitle>
          <DialogDescription>
            Every saved version of this proposal is retained. Once voting opens the proposal freezes, so everyone votes on the same text.
          </DialogDescription>
        </DialogHeader>
        {isLoading ? (
          <p className="py-4 text-sm text-muted-foreground">Loading revisions…</p>
        ) : isError ? (
          <p role="alert" className="py-4 text-sm text-destructive">Could not load revision history.</p>
        ) : versions && versions.length > 0 ? (
          <ol className="space-y-2">
            {versions.map((v) => (
              <li key={v.id}>
                <details className="group rounded-xl border p-3">
                  <summary className="cursor-pointer text-sm font-medium focus-ring rounded-lg">
                    Version {v.version}
                    {v.createdAt && (
                      <span className="ml-2 font-normal text-muted-foreground">
                        {new Date(v.createdAt).toLocaleString()}
                      </span>
                    )}
                  </summary>
                  <div className="mt-3 space-y-3 text-sm">
                    <p className="font-semibold">{v.title}</p>
                    {v.description && <p className="text-muted-foreground">{v.description}</p>}
                    {(v.sections ?? [])
                      .slice()
                      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
                      .map((s, i) => (
                        <div key={s.id ?? i} className="rounded-lg bg-accent/50 p-3">
                          <p className="font-medium">{s.title || `Section ${i + 1}`}</p>
                          <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{s.content || 'No content.'}</p>
                        </div>
                      ))}
                  </div>
                </details>
              </li>
            ))}
          </ol>
        ) : (
          <p className="py-4 text-sm text-muted-foreground">No saved revisions yet.</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
