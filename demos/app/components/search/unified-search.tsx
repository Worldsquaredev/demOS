'use client';

import { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { unifiedSearchService, SearchFilters, SearchResult } from '@/lib/search/unified-search.service';
import { unifiedTagService } from '@/lib/tags/unified-tag.service';
import { Tag } from '@/lib/tags/tag.model';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { UnifiedTagManager } from '@/components/ui/unified-tag-manager';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Search as SearchIcon,
  Tag as TagIcon,
  MapPin,
  Calendar,
  Filter,
  ArrowUpDown,
  Loader2,
} from 'lucide-react';

interface UnifiedSearchProps {
  defaultEntityTypes?: string[];
  defaultQuery?: string;
  defaultTags?: string[];
  showFilters?: boolean;
  className?: string;
}

export function UnifiedSearch({
  defaultEntityTypes = ['proposal', 'poll', 'event', 'document', 'project'],
  defaultQuery = '',
  defaultTags = [],
  showFilters = true,
  className = '',
}: UnifiedSearchProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  
  // Search state
  const [query, setQuery] = useState(defaultQuery);
  const [selectedTags, setSelectedTags] = useState<Tag[]>([]);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [totalCount, setTotalCount] = useState(0);
  
  // Filter state
  const [entityTypes, setEntityTypes] = useState<string[]>(defaultEntityTypes);
  const [sortBy, setSortBy] = useState<'relevance' | 'date' | 'popularity'>('relevance');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [limit] = useState(10);
  
  // Load initial state from URL params
  useEffect(() => {
    const q = searchParams.get('q') || defaultQuery;
    const types = searchParams.get('types')?.split(',') || defaultEntityTypes;
    const tagIds = searchParams.get('tags')?.split(',') || defaultTags;
    const sort = searchParams.get('sort') as 'relevance' | 'date' | 'popularity' || 'relevance';
    const dir = searchParams.get('dir') as 'asc' | 'desc' || 'desc';
    const p = parseInt(searchParams.get('page') || '1', 10);
    
    setQuery(q);
    setEntityTypes(types);
    setSortBy(sort);
    setSortDirection(dir);
    setPage(p);
    
    // Load tags from IDs
    const loadTags = async () => {
      if (tagIds.length > 0) {
        const tags: Tag[] = [];
        for (const id of tagIds) {
          const tag = await unifiedTagService.getTagById(id);
          if (tag) tags.push(tag);
        }
        setSelectedTags(tags);
      }
    };
    
    loadTags();
  }, [searchParams, defaultQuery, defaultEntityTypes, defaultTags]);
  
  // Update URL when search params change
  useEffect(() => {
    const params = new URLSearchParams();
    
    if (query) params.set('q', query);
    if (entityTypes.length > 0) params.set('types', entityTypes.join(','));
    if (selectedTags.length > 0) params.set('tags', selectedTags.map(t => t.id).join(','));
    if (sortBy !== 'relevance') params.set('sort', sortBy);
    if (sortDirection !== 'desc') params.set('dir', sortDirection);
    if (page > 1) params.set('page', page.toString());
    
    const url = `${window.location.pathname}?${params.toString()}`;
    window.history.replaceState({}, '', url);
  }, [query, entityTypes, selectedTags, sortBy, sortDirection, page, router]);
  
  // Perform search
  useEffect(() => {
    const performSearch = async () => {
      try {
        setIsLoading(true);
        setError(null);
        
        const filters: SearchFilters = {
          query,
          entityTypes: entityTypes as any[],
          tags: selectedTags.map(tag => tag.id),
          sortBy,
          sortDirection,
          page,
          limit,
        };
        
        const response = await unifiedSearchService.search(filters);
        
        setResults(response.results);
        setTotalCount(response.totalCount);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Search failed');
        console.error('Search error:', err);
      } finally {
        setIsLoading(false);
      }
    };
    
    performSearch();
  }, [query, entityTypes, selectedTags, sortBy, sortDirection, page, limit]);
  
  // Handle search submission
  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1); // Reset to first page on new search
  };
  
  // Handle tag selection
  const handleTagsChange = (tags: Tag[]) => {
    setSelectedTags(tags);
    setPage(1); // Reset to first page when tags change
  };
  
  // Handle entity type filter change
  const handleEntityTypeChange = (type: string) => {
    if (entityTypes.includes(type)) {
      setEntityTypes(entityTypes.filter(t => t !== type));
    } else {
      setEntityTypes([...entityTypes, type]);
    }
    setPage(1); // Reset to first page when filters change
  };
  
  // Handle sort change
  const handleSortChange = (value: string) => {
    const [sort, dir] = value.split('-');
    setSortBy(sort as 'relevance' | 'date' | 'popularity');
    setSortDirection(dir as 'asc' | 'desc');
    setPage(1); // Reset to first page when sort changes
  };
  
  // Handle pagination
  const handleNextPage = () => {
    setPage(prev => prev + 1);
  };
  
  const handlePrevPage = () => {
    setPage(prev => Math.max(1, prev - 1));
  };
  
  // Format entity type for display
  const formatEntityType = (type: string) => {
    return type.charAt(0).toUpperCase() + type.slice(1);
  };
  
  // Get entity type icon
  const getEntityTypeIcon = (type: string) => {
    switch (type) {
      case 'proposal':
        return <TagIcon className="h-4 w-4" />;
      case 'event':
        return <Calendar className="h-4 w-4" />;
      case 'location':
        return <MapPin className="h-4 w-4" />;
      default:
        return <TagIcon className="h-4 w-4" />;
    }
  };
  
  return (
    <div className={`space-y-4 ${className}`}>
      {/* Search form */}
      <form onSubmit={handleSearch} className="flex gap-2">
        <div className="relative flex-grow">
          <SearchIcon className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Search..."
            className="pl-8"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <Button type="submit" disabled={isLoading}>
          {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Search'}
        </Button>
      </form>
      
      {/* Tag selector */}
      <div className="flex flex-wrap gap-2 items-center">
        <TagIcon className="h-4 w-4 text-muted-foreground" />
        <span className="text-sm font-medium">Filter by tags:</span>
        <UnifiedTagManager
          entityType="search"
          entityId="filters"
          onTagsChange={handleTagsChange}
          placeholder="Add tag filters..."
          className="flex-grow"
        />
      </div>
      
      {/* Filters */}
      {showFilters && (
        <div className="flex flex-wrap gap-4 items-center border rounded-md p-3">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-muted-foreground" />
            <span className="text-sm font-medium">Filters:</span>
          </div>
          
          {/* Entity type filters */}
          <div className="flex flex-wrap gap-2">
            {['proposal', 'poll', 'event', 'document', 'project'].map((type) => (
              <Badge
                key={type}
                variant={entityTypes.includes(type) ? 'default' : 'outline'}
                className="cursor-pointer"
                onClick={() => handleEntityTypeChange(type)}
              >
                {formatEntityType(type)}
              </Badge>
            ))}
          </div>
          
          {/* Sort options */}
          <div className="flex items-center gap-2 ml-auto">
            <ArrowUpDown className="h-4 w-4 text-muted-foreground" />
            <Select
              value={`${sortBy}-${sortDirection}`}
              onValueChange={handleSortChange}
            >
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder="Sort by" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="relevance-desc">Most relevant</SelectItem>
                <SelectItem value="date-desc">Newest first</SelectItem>
                <SelectItem value="date-asc">Oldest first</SelectItem>
                <SelectItem value="popularity-desc">Most popular</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      )}
      
      {/* Results */}
      <div className="space-y-4">
        {/* Results count */}
        <div className="text-sm text-muted-foreground">
          {isLoading ? (
            'Searching...'
          ) : error ? (
            <span className="text-destructive">{error}</span>
          ) : (
            `${totalCount} results found`
          )}
        </div>
        
        {/* Results list */}
        {isLoading ? (
          // Loading skeletons
          <div className="space-y-4">
            {Array.from({ length: 3 }).map((_, i) => (
              <Card key={i}>
                <CardHeader>
                  <Skeleton className="h-5 w-1/3" />
                  <Skeleton className="h-4 w-1/4" />
                </CardHeader>
                <CardContent>
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-5/6 mt-2" />
                </CardContent>
                <CardFooter>
                  <Skeleton className="h-4 w-1/4" />
                </CardFooter>
              </Card>
            ))}
          </div>
        ) : results.length === 0 ? (
          // No results
          <div className="text-center py-8">
            <p className="text-muted-foreground">No results found</p>
            <p className="text-sm">Try adjusting your search terms or filters</p>
          </div>
        ) : (
          // Results list
          <div className="space-y-4">
            {results.map((result) => (
              <Card key={result.id}>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <div>
                      <CardTitle>{result.title}</CardTitle>
                      <CardDescription className="flex items-center gap-1">
                        {getEntityTypeIcon(result.entityType)}
                        {formatEntityType(result.entityType)} • {new Date(result.createdAt).toLocaleDateString()}
                      </CardDescription>
                    </div>
                    <Badge variant="outline">{result.createdBy}</Badge>
                  </div>
                </CardHeader>
                <CardContent>
                  {result.description && <p className="text-sm">{result.description}</p>}
                  <div className="flex flex-wrap gap-2 mt-2">
                    {result.tags.map((tag) => (
                      <Badge
                        key={tag.id}
                        variant="outline"
                        className={`${tag.color || 'bg-gray-100 text-gray-800'}`}
                      >
                        {tag.name}
                      </Badge>
                    ))}
                  </div>
                </CardContent>
                <CardFooter className="flex justify-between">
                  <span className="text-sm text-muted-foreground">
                    Relevance score: {result.relevanceScore.toFixed(2)}
                  </span>
                  <Button variant="outline" size="sm" onClick={() => router.push(`/${result.entityType}s/${result.id}`)}>
                    View
                  </Button>
                </CardFooter>
              </Card>
            ))}
          </div>
        )}
        
        {/* Pagination */}
        {totalCount > limit && (
          <div className="flex justify-between items-center mt-4">
            <Button
              variant="outline"
              size="sm"
              onClick={handlePrevPage}
              disabled={page === 1 || isLoading}
            >
              Previous
            </Button>
            <span className="text-sm">
              Page {page} of {Math.ceil(totalCount / limit)}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={handleNextPage}
              disabled={page * limit >= totalCount || isLoading}
            >
              Next
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

