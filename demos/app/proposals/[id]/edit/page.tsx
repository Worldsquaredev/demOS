'use client';

import { use } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/use-toast';
import { PageHeader } from '@/components/ds/page-header';
import { ProposalEditorEnhanced } from '@/components/proposals/proposal-editor-enhanced';

interface ProposalSection {
  id?: string;
  title?: string;
  content?: string;
  order?: number;
  attachments?: unknown[];
  lastUpdatedAt?: string | Date;
}

interface ProposalDetail {
  id: string;
  title: string;
  description?: string;
  authorId?: string;
  sections?: ProposalSection[];
  collaborators?: Array<{ userId: string; role: string }>;
  tags?: Array<{ id: string; name: string }>;
}

export default function ProposalEditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: session, status: sessionStatus } = useSession();
  const router = useRouter();
  const userId = session?.user?.id ?? session?.user?.email;

  const { data: proposal, isLoading, isError, error } = useQuery<ProposalDetail, Error>({
    queryKey: ['proposal', id],
    queryFn: async () => {
      const res = await fetch(`/api/proposals/${id}`);
      if (res.status === 404) throw new Error('not-found');
      if (res.status === 403) throw new Error('forbidden');
      if (!res.ok) throw new Error('load-error');
      return res.json();
    },
    enabled: !!session,
    retry: false,
  });

  const { data: linkedPolls } = useQuery<Array<{ id: string }>>({
    queryKey: ['proposal-polls', id],
    queryFn: async () => {
      const res = await fetch(`/api/polls?proposalId=${id}`);
      if (!res.ok) return [];
      const data = await res.json();
      return data.data ?? [];
    },
    enabled: !!proposal,
  });
  const frozen = (linkedPolls?.length ?? 0) > 0;

  const role = proposal?.authorId === userId
    ? 'author'
    : proposal?.collaborators?.find(
        (c: any) => c.userId === userId &&
          (c.status ?? (c.acceptedAt ? 'accepted' : 'pending')) === 'accepted'
      )?.role ?? null;
  const canEdit = role === 'author' || role === 'admin' || role === 'editor';

  const handleSave = async (data: { title: string; sections: any[]; tags?: Array<{ id: string; name: string }> }) => {
    const firstContent = data.sections.find((s) => (s.content ?? '').trim().length > 0)?.content ?? '';
    const res = await fetch(`/api/proposals/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: data.title,
        description: firstContent.slice(0, 500),
        sections: data.sections.map((s, i) => ({
          id: s.id,
          title: s.title,
          content: s.content,
          order: s.order ?? i,
          attachments: s.attachments ?? [],
        })),
        // The tag contract: existing tag ids plus new names — the server
        // resolves ids and slug-dedupes/creates names.
        tags: (data.tags ?? []).map((t) => ({ id: t.id, name: t.name })),
      }),
    });
    if (!res.ok) {
      const message = (await res.text()) || 'Failed to save the proposal.';
      toast({ title: 'Could not save', description: message, variant: 'destructive' });
      throw new Error(message);
    }
    toast({ title: 'Proposal updated' });
    router.push(`/proposals/${id}`);
  };

  // linkedPolls only fetches once a proposal exists — a missing or
  // forbidden proposal leaves it permanently undefined, so it must not
  // hold the skeleton up on its own.
  if (sessionStatus === 'loading' || (session && (isLoading || (!!proposal && linkedPolls === undefined)))) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-6">
        <Skeleton className="h-10 w-3/4 rounded-xl" />
        <Skeleton className="h-28 w-full rounded-2xl" />
        <Skeleton className="h-48 w-full rounded-2xl" />
      </div>
    );
  }

  if (!session) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <EmptyState
          icon={AlertCircle}
          title="Sign in required"
          description="Sign in to edit this proposal."
          action={<Button asChild><Link href="/login">Sign in</Link></Button>}
        />
      </div>
    );
  }

  if (isError || !proposal) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <EmptyState
          icon={AlertCircle}
          title="Proposal unavailable"
          description={
            error?.message === 'not-found'
              ? "This proposal doesn't exist."
              : error?.message === 'forbidden'
                ? "You don't have access to this proposal."
                : 'This proposal could not be loaded.'
          }
          action={<Button asChild variant="outline"><Link href="/proposals">Back to proposals</Link></Button>}
        />
      </div>
    );
  }

  if (frozen) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <EmptyState
          icon={Lock}
          title="Proposal frozen for voting"
          description="Voting has opened, so the text everyone is deciding on can no longer change."
          action={<Button asChild variant="outline"><Link href={`/proposals/${id}`}>Back to proposal</Link></Button>}
        />
      </div>
    );
  }

  if (!canEdit) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <EmptyState
          icon={AlertCircle}
          title="Editing not allowed"
          description="Only the author and collaborators with an editor or admin role can edit this proposal."
          action={<Button asChild variant="outline"><Link href={`/proposals/${id}`}>Back to proposal</Link></Button>}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-5 sm:px-6 lg:py-8">
      <PageHeader
        back={{ href: `/proposals/${id}`, label: 'Proposal' }}
        eyebrow="Proposal"
        title="Edit proposal"
      />
      <ProposalEditorEnhanced
        documentId={id}
        initialTitle={proposal.title}
        initialTags={proposal.tags ?? []}
        initialSections={(proposal.sections ?? [])
          .slice()
          .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
          .map((s, i) => ({
            id: s.id ?? `section-${i}`,
            title: s.title ?? '',
            content: s.content ?? '',
            order: s.order ?? i,
            attachments: (s.attachments ?? []).map((a: any) => ({
              ...a,
              // Never trust a stored URL: always rebuild the canonical route.
              url:
                typeof a?.id === 'string' && a.id.length > 0 && a.id.length <= 200 && !/[/\\\x00-\x1f\x7f]/.test(a.id)
                  ? `/api/proposals/${id}/attachments/${encodeURIComponent(a.id)}`
                  : undefined,
            })) as any,
            isExpanded: true,
            lastUpdatedAt: s.lastUpdatedAt ? new Date(s.lastUpdatedAt) : new Date(),
          }))}
        onSave={handleSave}
      />
    </div>
  );
}
