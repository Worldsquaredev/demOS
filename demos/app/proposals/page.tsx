'use client';

import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { FileText, Plus, AlertCircle, LogIn, Users } from 'lucide-react';
import { toast } from '@/components/ui/use-toast';
import { richTextToPlain } from '@/components/ui/rich-text-view';

interface Community {
  id: string;
  name: string;
  memberIds?: string[];
}

interface Proposal {
  id: string;
  title: string;
  description?: string;
  updatedAt?: string;
  communityId?: string | null;
}

export default function ProposalsPage() {
  const { data: session, status: sessionStatus } = useSession();
  const queryClient = useQueryClient();

  const { data: proposals, isLoading, isError } = useQuery<Proposal[]>({
    queryKey: ['proposals'],
    queryFn: async () => {
      const res = await fetch('/api/proposals');
      if (!res.ok) throw new Error('Failed to load proposals');
      return res.json();
    },
    enabled: !!session,
  });

  const { data: communities } = useQuery<Community[]>({
    queryKey: ['communities'],
    queryFn: async () => {
      const res = await fetch('/api/communities');
      if (!res.ok) throw new Error('Failed to load communities');
      const json = await res.json();
      return json.data ?? [];
    },
    enabled: !!session,
  });

  const communityName = (id?: string | null) =>
    id ? communities?.find(c => c.id === id)?.name ?? 'a community' : null;

  const userId = session?.user?.id ?? session?.user?.email;
  // Only the user's own communities are valid link targets.
  const memberCommunities = (communities ?? []).filter((c) =>
    (c.memberIds ?? []).includes(userId ?? '')
  );

  const linkMutation = useMutation({
    mutationFn: async ({ proposalId, communityId }: { proposalId: string; communityId: string | null }) => {
      const res = await fetch(`/api/proposals/${proposalId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ communityId }),
      });
      if (!res.ok) throw new Error('Failed to update proposal');
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['proposals'] });
      queryClient.invalidateQueries({ queryKey: ['communities'] });
      toast({ title: 'Proposal updated' });
    },
    onError: (err: Error) => {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    },
  });

  return (
    <div className="container py-8">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-8">
        <div className="flex flex-col space-y-2">
          <h1 className="text-3xl font-bold tracking-tight">Proposals</h1>
          <p className="text-muted-foreground">
            Proposals you've written or are helping with.
          </p>
        </div>
        <Link href="/proposals/new">
          <Button disabled={!session}>
            <Plus className="mr-2 h-4 w-4" />
            New Proposal
          </Button>
        </Link>
      </div>

      {sessionStatus === 'loading' || (session && isLoading) ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
      ) : !session ? (
        <EmptyState
          icon={LogIn}
          title="Sign in to view proposals"
          description="Proposals are visible to their collaborators and communities."
          action={
            <Link href="/login">
              <Button>Sign in</Button>
            </Link>
          }
        />
      ) : isError ? (
        <EmptyState
          icon={AlertCircle}
          title="Error loading proposals"
          description="Something went wrong. Please try again."
        />
      ) : !proposals?.length ? (
        <EmptyState
          icon={FileText}
          title="No proposals yet"
          description="Draft your first proposal to get started."
          action={
            <Link href="/proposals/new">
              <Button>
                <Plus className="mr-2 h-4 w-4" />
                New Proposal
              </Button>
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {proposals.map((proposal) => (
            <Card key={proposal.id} className="h-full">
              <CardHeader>
                <Link href={`/proposals/${proposal.id}`}>
                  <CardTitle className="line-clamp-1 hover:underline">{proposal.title}</CardTitle>
                </Link>
                <CardDescription className="line-clamp-2">
                  {proposal.description ? richTextToPlain(proposal.description) || 'No description' : 'No description'}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {proposal.updatedAt && (
                  <p className="text-xs text-muted-foreground">
                    Updated {new Date(proposal.updatedAt).toLocaleDateString()}
                  </p>
                )}
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-muted-foreground shrink-0" />
                  <select
                    aria-label="Linked community"
                    className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                    value={proposal.communityId ?? ''}
                    disabled={linkMutation.isPending}
                    onChange={(e) =>
                      linkMutation.mutate({
                        proposalId: proposal.id,
                        communityId: e.target.value || null,
                      })
                    }
                  >
                    <option value="">Not linked to a community</option>
                    {memberCommunities.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                    {/* Keep a current link visible even if membership changed */}
                    {proposal.communityId &&
                      !memberCommunities.some((c) => c.id === proposal.communityId) &&
                      communityName(proposal.communityId) && (
                        <option value={proposal.communityId}>
                          {communityName(proposal.communityId)}
                        </option>
                      )}
                  </select>
                </div>
                {communityName(proposal.communityId) && (
                  <p className="text-xs text-muted-foreground">
                    Linked to {communityName(proposal.communityId)}
                  </p>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
