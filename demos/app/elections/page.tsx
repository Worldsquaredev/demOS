'use client';

import { useCallback } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Search, Plus, RefreshCw, AlertCircle, Award, Loader2, ChevronLeft, ChevronRight } from 'lucide-react';
import { ElectionCard, ElectionCardSkeleton } from '@/components/elections/election-card';
import { EmptyState } from '@/components/ui/empty-state';
import { getElections } from '@/lib/api/elections';
import { Election, ElectionStatus, PaginatedResponse } from '@/types/elections';
import type { ElectionFilters } from '@/lib/validations/elections';
import { useDebounce } from '@/hooks/use-debounce';
import { toast } from '@/components/ui/use-toast';

const DEFAULT_PAGE_SIZE = 9;

// Canonical lifecycle statuses only — the API reports these verbatim.
type StatusFilter = 'all' | ElectionStatus;

interface ElectionsPageProps {}

export default function ElectionsPage({}: ElectionsPageProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  // The URL is the source of truth, including on back/forward. Only user
  // actions write it: mounting or reading history must never push history.
  const searchQuery = searchParams.get('search') || '';
  const statusFilter = (searchParams.get('status') || 'all') as StatusFilter;
  const page = Math.max(1, Number(searchParams.get('page')) || 1);
  const debouncedSearchQuery = useDebounce(searchQuery, 500);

  const updateUrl = useCallback((changes: Record<string, string>) => {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(changes)) {
      if (!value || (key === 'status' && value === 'all') || (key === 'page' && value === '1')) params.delete(key);
      else params.set(key, value);
    }
    if (params.toString() === searchParams.toString()) return;
    const queryString = params.toString();
    router.push(queryString ? `/elections?${queryString}` : '/elections', { scroll: false });
  }, [searchParams, router]);

  const { data, isLoading, isError, error, isFetching, refetch } = useQuery<PaginatedResponse<Election>, Error>({
    queryKey: ['elections', { status: statusFilter, search: debouncedSearchQuery, page }],
    queryFn: () =>
      getElections({
        status: statusFilter === 'all' ? undefined : (statusFilter as ElectionFilters['status']),
        search: debouncedSearchQuery || undefined,
        page,
        limit: DEFAULT_PAGE_SIZE,
      }),
    keepPreviousData: true,
    staleTime: 1000 * 60 * 5, // 5 minutes
    onError: (err: Error) => {
      console.error('Error fetching elections:', err);
      toast({
        title: 'Error',
        description: 'Failed to load elections. Please try again.',
        variant: 'destructive',
      });
    },
  });

  const renderLoadingState = () => (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
      {Array.from({ length: 6 }).map((_, i) => (
        <ElectionCardSkeleton key={i} />
      ))}
    </div>
  );

  const renderErrorState = () => (
    <EmptyState
      icon={AlertCircle}
      title="Error loading elections"
      description={error?.message || 'An error occurred while loading elections. Please try again.'}
      action={
        <Button
          variant="outline"
          onClick={() => refetch()}
          disabled={isFetching}
        >
          {isFetching ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="mr-2 h-4 w-4" />
          )}
          Retry
        </Button>
      }
    />
  );

  const renderEmptyState = () => (
    <EmptyState
      icon={Award}
      title="No elections found"
      description={
        statusFilter === 'all'
          ? 'There are no elections at the moment.'
          : `There are no ${statusFilter.toLowerCase().replace('_', ' ')} elections.`
      }
      action={
        <Button asChild variant="outline"><Link href="/communities"><Plus className="mr-2 h-4 w-4" />Start one in a community</Link></Button>
      }
    />
  );

  const totalPages = data?.total ? Math.ceil(data.total / DEFAULT_PAGE_SIZE) : 0;
  const startItem = data?.items?.length ? (page - 1) * DEFAULT_PAGE_SIZE + 1 : 0;
  const endItem = Math.min(page * DEFAULT_PAGE_SIZE, data?.total || 0);

  return (
    <div className="container py-8">
      <div className="flex flex-col space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">Elections</h1>
        <p className="text-muted-foreground">
          Elections for your communities — every election shows what has and
          hasn't been independently verified.
        </p>
      </div>

      <div className="my-6 rounded-2xl border border-warning/35 bg-warning/8 px-4 py-3 text-sm">
        Community elections work, but they&apos;re unverified: results aren&apos;t independently verified and aren&apos;t
        for public office. Elections are started inside a community, from its Elections tab.{' '}
        <Link href="/communities" className="font-semibold text-link underline">Choose a community</Link>
      </div>

      <div className="flex flex-col md:flex-row gap-4 mb-6 justify-between items-start">
        <div className="relative w-full max-w-md">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Search elections..."
            className="w-full pl-9"
            value={searchQuery}
            onChange={(e) => updateUrl({ search: e.target.value })}
            disabled={isLoading || isFetching}
            aria-label="Search elections"
          />
        </div>
        <Button asChild variant="outline"><Link href="/communities"><Plus className="mr-2 h-4 w-4" />Start one in a community</Link></Button>
      </div>

      <Tabs
        defaultValue="all"
        value={statusFilter}
        onValueChange={(value) => { updateUrl({ status: value, page: '1' }); }}
        className="w-full space-y-4"
      >
        <TabsList className="w-full overflow-x-auto">
          <TabsTrigger value="all">All</TabsTrigger>
          <TabsTrigger value="DRAFT">Draft</TabsTrigger>
          <TabsTrigger value="SCHEDULED">Scheduled</TabsTrigger>
          <TabsTrigger value="IN_PROGRESS">Voting</TabsTrigger>
          <TabsTrigger value="COMPLETED">Completed</TabsTrigger>
          <TabsTrigger value="CANCELLED">Cancelled</TabsTrigger>
        </TabsList>

        <TabsContent value={statusFilter} className="space-y-6">
          {isLoading ? (
            renderLoadingState()
          ) : isError ? (
            renderErrorState()
          ) : !data?.items?.length ? (
            renderEmptyState()
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {data.items.map((election) => (
                  <ElectionCard key={election.id} election={election} />
                ))}
              </div>

              <div className="mt-8 flex flex-col sm:flex-row items-center justify-between gap-4">
                <p className="text-sm text-muted-foreground">
                  Showing <span className="font-medium">{startItem}</span> to{' '}
                  <span className="font-medium">{endItem}</span> of{' '}
                  <span className="font-medium">{data.total}</span> elections
                </p>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    onClick={() => updateUrl({ page: String(Math.max(page - 1, 1)) })}
                    disabled={page === 1 || isFetching}
                    className="gap-1"
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    <span className="sr-only sm:not-sr-only">Previous</span>
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => updateUrl({ page: String(page + 1) })}
                    disabled={!data.hasMore || isFetching}
                    className="gap-1"
                    aria-label="Next page"
                  >
                    <span className="sr-only sm:not-sr-only">Next</span>
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
