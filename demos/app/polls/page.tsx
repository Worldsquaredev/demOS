'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useInView } from 'react-intersection-observer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Plus, Search, Tag, X, BarChart2 } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { Poll as PollComponent } from '@/components/polls/Poll';
import { usePollContext } from '@/contexts/PollContext';
import { PollWithResults, PollStatus } from '@/types/polls';
import { ListRow } from '@/components/ds/list-row';
import { useGlobalPolls } from '@/components/community/global-polls';
import { useMutedCommunities } from '@/components/shell/use-workspace-data';
import { browseCataloguePolls } from '@/lib/polls-feed';

type TabType = 'all' | 'active' | 'upcoming' | 'ended' | 'drafts' | 'participated' | 'created';

export default function PollsPage() {
  const { data: session } = useSession();
  const { polls, loading, error, fetchPolls } = usePollContext();
  const [filteredPolls, setFilteredPolls] = useState<PollWithResults[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<TabType>('all');
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [isInitialLoad, setIsInitialLoad] = useState(true);
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [availableTags, setAvailableTags] = useState<string[]>([]);
  const { data: gpolls } = useGlobalPolls();
  const muted = useMutedCommunities();
  
  const { ref, inView } = useInView({
    triggerOnce: false,
    threshold: 0.1,
    rootMargin: '200px',
  });

  // "Participated"/"Created" filter server-side; "Ended" needs its own
  // server query too — the default feed drops endDate-expired polls, so
  // filtering the feed locally can never show them. The remaining tabs
  // filter the fetched list client-side.
  const mineParam = activeTab === 'created' ? 'created' : activeTab === 'participated' ? 'voted' : null;
  const stateParam = activeTab === 'ended' ? ('ended' as const) : null;

  // Fetch polls when filters change
  const loadPolls = useCallback(async () => {
    try {
      setIsInitialLoad(true);
      const result = await fetchPolls(1, 10, tagFilter, mineParam, stateParam);
      setFilteredPolls(result);
      setHasMore(result.length >= 10); // If we got 10 or more polls, assume there might be more
      setPage(1);
      
      // Extract all unique tags from polls for the tag filter dropdown
      const allTags = result
        .flatMap((poll: PollWithResults) => poll.tags || [])
        .filter((tag: string, index: number, self: string[]) => tag && self.indexOf(tag) === index);
      setAvailableTags(allTags);
    } catch (error) {
      console.error('Failed to fetch polls:', error);
    } finally {
      setIsInitialLoad(false);
    }
  }, [tagFilter, mineParam, stateParam, fetchPolls]);

  // Load more polls when scrolling or clicking load more
  const loadMorePolls = useCallback(async () => {
    if (loading) return;

    try {
      const nextPage = page + 1;
      const result = await fetchPolls(nextPage, 10, tagFilter, mineParam, stateParam);
      
      if (result.length > 0) {
        setFilteredPolls(prev => [...prev, ...result]);
        setPage(nextPage);
        setHasMore(result.length >= 10);
      } else {
        setHasMore(false);
      }
    } catch (error) {
      console.error('Failed to load more polls:', error);
    }
  }, [page, tagFilter, mineParam, stateParam, fetchPolls, loading]);

  // Initial load + refetch when any server-side filter changes. Do NOT
  // depend on loadPolls/fetchPolls: their identities change on every
  // state update, which re-fires the fetch in a render loop.
  useEffect(() => {
    loadPolls();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tagFilter, mineParam, stateParam]);

  // Infinite scroll
  useEffect(() => {
    if (inView && hasMore && !loading && !isInitialLoad) {
      loadMorePolls();
    }
  }, [inView, hasMore, loading, isInitialLoad, loadMorePolls]);

  // Filter polls based on search query and active tab
  useEffect(() => {
    let result = [...polls];
    
    // Apply search filter
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      result = result.filter(
        (poll: PollWithResults) => 
          poll.question?.toLowerCase().includes(query) ||
          poll.description?.toLowerCase().includes(query) ||
          (poll.options && poll.options.some((option: any) => 
            option.text?.toLowerCase().includes(query) ||
            option.description?.toLowerCase().includes(query)
          )) ||
          (poll.tags && poll.tags.some((tag: string) => 
            tag.toLowerCase().includes(query)
          ))
      );
    }
    
    // Apply tab filter
    if (activeTab === 'active') {
      const now = new Date();
      result = result.filter((poll: PollWithResults) => {
        const hasStarted = !poll.startsAt || new Date(poll.startsAt) <= now;
        const hasEnded = poll.endsAt && new Date(poll.endsAt) < now;
        return poll.status === PollStatus.ACTIVE && hasStarted && !hasEnded;
      });
    } else if (activeTab === 'upcoming') {
      const now = new Date();
      result = result.filter((poll: PollWithResults) => {
        const hasStarted = poll.startsAt && new Date(poll.startsAt) > now;
        return poll.status === PollStatus.ACTIVE && hasStarted;
      });
    } else if (activeTab === 'ended') {
      // The Ended feed comes from ?state=ended on the server (closed,
      // archived, or past endDate); this filter is a same-rule guard on
      // the normalized shapes, not the primary source.
      const now = new Date();
      result = result.filter((poll: PollWithResults) => {
        const hasEnded = !!poll.endsAt && new Date(poll.endsAt) < now;
        return poll.status === PollStatus.COMPLETED || poll.status === PollStatus.ARCHIVED || hasEnded;
      });
    } else if (activeTab === 'drafts') {
      result = result.filter((poll: PollWithResults) => poll.status === PollStatus.DRAFT);
    }
    
    setFilteredPolls(result);
  }, [polls, searchQuery, activeTab]);

  // The global catalogue follows the account's own polls (ADR 046) —
  // a failed catalogue fetch leaves the user polls alone.
  const cataloguePolls = browseCataloguePolls({
    polls: gpolls?.polls ?? [],
    tab: activeTab,
    query: searchQuery,
    tagActive: tagFilter !== null,
    muted,
  });

  if (isInitialLoad) {
    return (
      <div className="container mx-auto py-8 px-4 max-w-4xl">
        <div className="flex flex-col space-y-8">
          {[...Array(3)].map((_, i) => (
            <Skeleton key={i} className="h-64 w-full rounded-lg" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="container mx-auto py-8 px-4 max-w-4xl">
        <div className="text-center py-12">
          <h2 className="text-2xl font-bold text-red-600 mb-2">Error loading polls</h2>
          <p className="text-muted-foreground">{error.message}</p>
          <Button 
            variant="outline" 
            className="mt-4"
            onClick={() => window.location.reload()}
          >
            Try again
          </Button>
        </div>
      </div>
    );
  }



  return (
    <div className="container mx-auto py-8 px-4 max-w-6xl">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Polls</h1>
          <p className="text-muted-foreground mt-1">
            Quick questions for your communities
          </p>
        </div>
        <div className="flex items-center gap-2 w-full md:w-auto">
          {session ? (
            <Button asChild>
              <Link href="/polls/create" className="flex items-center gap-2">
                <Plus className="h-4 w-4" />
                Create Poll
              </Link>
            </Button>
          ) : (
            <Button variant="outline" asChild>
              <Link href="/login">Sign in to create a poll</Link>
            </Button>
          )}
        </div>
      </div>

      <div className="mb-6">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6">
          <div className="grid w-full md:w-auto grid-cols-3 md:grid-cols-5 gap-2">
            <Button 
              variant={activeTab === 'all' ? "default" : "outline"}
              onClick={() => setActiveTab('all')}
              size="sm"
            >
              All Polls
            </Button>
            <Button 
              variant={activeTab === 'active' ? "default" : "outline"}
              onClick={() => setActiveTab('active')}
              size="sm"
            >
              Active
            </Button>
            <Button 
              variant={activeTab === 'upcoming' ? "default" : "outline"}
              onClick={() => setActiveTab('upcoming')}
              size="sm"
            >
              Upcoming
            </Button>
            <Button 
              variant={activeTab === 'ended' ? "default" : "outline"}
              onClick={() => setActiveTab('ended')}
              size="sm"
            >
              Ended
            </Button>
            <Button 
              variant={activeTab === 'participated' ? "default" : "outline"}
              onClick={() => setActiveTab('participated')}
            >
              Participated
            </Button>
            <Button
              variant={activeTab === 'created' ? "default" : "outline"}
              onClick={() => setActiveTab('created')}
            >
              Created
            </Button>
            <Button
              variant={activeTab === 'drafts' ? "default" : "outline"}
              onClick={() => setActiveTab('drafts')}
              size="sm"
            >
              My Drafts
            </Button>
          </div>
          
          <div className="relative w-full md:w-64">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              aria-label="Search polls"
              placeholder="Search polls..."
              className="w-full pl-9"
              value={searchQuery}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>
        
        {/* Tag filter section */}
        {availableTags.length > 0 && (
          <div className="mb-6">
            <h3 className="text-sm font-medium mb-2 flex items-center">
              <Tag className="h-4 w-4 mr-2" />
              Filter by tag:
            </h3>
            <div className="flex flex-wrap gap-2">
              {availableTags.map((tag: string) => (
                <Badge 
                  key={tag} 
                  variant={tagFilter === tag ? "default" : "outline"}
                  className="cursor-pointer flex items-center gap-1"
                  onClick={() => setTagFilter(tagFilter === tag ? null : tag)}
                >
                  {tag}
                  {tagFilter === tag && (
                    <X className="h-3 w-3 ml-1" />
                  )}
                </Badge>
              ))}
              {tagFilter && (
                <Button 
                  variant="ghost" 
                  size="sm" 
                  className="text-xs h-7 px-2"
                  onClick={() => setTagFilter(null)}
                >
                  Clear filter
                </Button>
              )}
            </div>
          </div>
        )}

        {loading && isInitialLoad ? (
          <div className="flex items-center justify-center py-12">
            <div className="text-center">
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto mb-4"></div>
              <p className="text-muted-foreground">Loading polls...</p>
            </div>
          </div>
        ) : filteredPolls.length > 0 || cataloguePolls.length > 0 ? (
          <div className="space-y-6">
            {filteredPolls.map((poll: PollWithResults) => (
              <PollComponent
                key={poll.id}
                poll={poll}
              />
            ))}
            {cataloguePolls.map((p) => (
              <ListRow
                key={p.id}
                href={`/polls/${p.id}`}
                icon={BarChart2}
                tone="violet"
                title={p.question}
                meta="Poll · Global"
                trailing={<Badge variant="success">Open</Badge>}
              />
            ))}
          </div>
        ) : (
          <div className="text-center py-12 border rounded-lg">
            <BarChart2 className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
            <h3 className="text-lg font-medium">No polls found</h3>
            <p className="text-muted-foreground mt-1">
              {searchQuery 
                ? 'No polls match your search. Try a different query.'
                : tagFilter
                  ? `No polls found with tag "${tagFilter}"`
                  : 'There are no polls available at the moment.'}
            </p>
          </div>
        )}
      </div>

      {hasMore && !loading && (
        <div ref={ref} className="flex justify-center py-8">
          <Button 
            variant="outline" 
            onClick={loadMorePolls}
            disabled={loading}
          >
            {loading ? 'Loading...' : 'Load more'}
          </Button>
        </div>
      )}
    </div>
  );
}
