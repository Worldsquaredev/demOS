'use client';

import { useState, useEffect } from 'react';
import { feedService, FeedItem, FeedOptions } from '@/lib/feed/feed.service';
import { unifiedTagService } from '@/lib/tags/unified-tag.service';
import { Tag } from '@/lib/tags/tag.model';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { UnifiedTagManager } from '@/components/ui/unified-tag-manager';
import {
  RefreshCw,
  Tag as TagIcon,
  MapPin,
  Calendar,
  Clock,
  ThumbsUp,
  MessageSquare,
  Loader2,
} from 'lucide-react';

interface PersonalizedFeedProps {
  userId?: string;
  defaultEntityTypes?: string[];
  defaultTab?: string;
  className?: string;
}

export function PersonalizedFeed({
  userId,
  defaultEntityTypes = ['proposal', 'poll', 'event', 'document', 'project'],
  defaultTab = 'for-you',
  className = '',
}: PersonalizedFeedProps) {
  // Feed state
  const [activeTab, setActiveTab] = useState(defaultTab);
  const [feedItems, setFeedItems] = useState<FeedItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [limit] = useState(5);
  
  // Filter state
  const [interestTags, setInterestTags] = useState<Tag[]>([]);
  const [locationTags, setLocationTags] = useState<Tag[]>([]);
  const [selectedTopicTag, setSelectedTopicTag] = useState<Tag | null>(null);
  const [selectedLocationTag, setSelectedLocationTag] = useState<Tag | null>(null);
  
  // Load user interests and locations
  useEffect(() => {
    const loadUserTags = async () => {
      if (!userId) return;
      
      try {
        // Load user interest tags
        const interests = await unifiedTagService.getTagsForEntity('user', userId, 'interest');
        setInterestTags(interests);
        
        // Load user location tags
        const locations = await unifiedTagService.getTagsForEntity('user', userId, 'location');
        setLocationTags(locations);
        
        // Set default location if available
        if (locations.length > 0 && !selectedLocationTag) {
          setSelectedLocationTag(locations[0]);
        }
      } catch (err) {
        console.error('Error loading user tags:', err);
      }
    };
    
    loadUserTags();
  }, [userId, selectedLocationTag]);
  
  // Load feed based on active tab
  useEffect(() => {
    const loadFeed = async () => {
      try {
        setIsLoading(true);
        setError(null);
        
        let feedOptions: FeedOptions = {
          userId,
          entityTypes: defaultEntityTypes as any[],
          page,
          limit,
        };
        
        let response;
        
        switch (activeTab) {
          case 'for-you':
            // Personalized feed based on user interests and location
            response = await feedService.getFeed(feedOptions);
            break;
            
          case 'topics':
            // Topic-based feed
            if (selectedTopicTag) {
              response = await feedService.getTopicFeed(
                [selectedTopicTag.id],
                { ...feedOptions, personalized: false }
              );
            } else {
              // No topic selected, return empty results
              response = { items: [], totalCount: 0, page, limit, hasMore: false };
            }
            break;
            
          case 'local':
            // Location-based feed
            if (selectedLocationTag) {
              response = await feedService.getLocationFeed(
                selectedLocationTag.id,
                { ...feedOptions, personalized: false }
              );
            } else {
              // No location selected, return empty results
              response = { items: [], totalCount: 0, page, limit, hasMore: false };
            }
            break;
            
          default:
            // Default to personalized feed
            response = await feedService.getFeed(feedOptions);
        }
        
        setFeedItems(response.items);
        setTotalCount(response.totalCount);
        setHasMore(response.hasMore);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load feed');
        console.error('Feed error:', err);
      } finally {
        setIsLoading(false);
      }
    };
    
    loadFeed();
  }, [activeTab, userId, defaultEntityTypes, page, limit, selectedTopicTag, selectedLocationTag]);
  
  // Handle tab change
  const handleTabChange = (value: string) => {
    setActiveTab(value);
    setPage(1); // Reset to first page on tab change
  };
  
  // Handle topic selection
  const handleTopicChange = (tags: Tag[]) => {
    setSelectedTopicTag(tags.length > 0 ? tags[0] : null);
    setPage(1); // Reset to first page on topic change
  };
  
  // Handle location selection
  const handleLocationChange = (tags: Tag[]) => {
    setSelectedLocationTag(tags.length > 0 ? tags[0] : null);
    setPage(1); // Reset to first page on location change
  };
  
  // Handle refresh
  const handleRefresh = () => {
    // Clear cache and reload feed
    feedService.clearUserInterestsCache(userId);
    setPage(1);
    
    // Force re-fetch
    const loadFeed = async () => {
      try {
        setIsLoading(true);
        setError(null);
        
        const feedOptions: FeedOptions = {
          userId,
          entityTypes: defaultEntityTypes as any[],
          page: 1,
          limit,
        };
        
        let response;
        
        switch (activeTab) {
          case 'for-you':
            response = await feedService.getFeed(feedOptions);
            break;
          case 'topics':
            if (selectedTopicTag) {
              response = await feedService.getTopicFeed(
                [selectedTopicTag.id],
                { ...feedOptions, personalized: false }
              );
            } else {
              response = { items: [], totalCount: 0, page: 1, limit, hasMore: false };
            }
            break;
          case 'local':
            if (selectedLocationTag) {
              response = await feedService.getLocationFeed(
                selectedLocationTag.id,
                { ...feedOptions, personalized: false }
              );
            } else {
              response = { items: [], totalCount: 0, page: 1, limit, hasMore: false };
            }
            break;
          default:
            response = await feedService.getFeed(feedOptions);
        }
        
        setFeedItems(response.items);
        setTotalCount(response.totalCount);
        setHasMore(response.hasMore);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to refresh feed');
        console.error('Feed refresh error:', err);
      } finally {
        setIsLoading(false);
      }
    };
    
    loadFeed();
  };
  
  // Handle load more
  const handleLoadMore = () => {
    setPage(prev => prev + 1);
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
      case 'poll':
        return <ThumbsUp className="h-4 w-4" />;
      case 'document':
        return <MessageSquare className="h-4 w-4" />;
      case 'project':
        return <Clock className="h-4 w-4" />;
      default:
        return <TagIcon className="h-4 w-4" />;
    }
  };
  
  return (
    <div className={`space-y-4 ${className}`}>
      {/* Feed tabs */}
      <Tabs value={activeTab} onValueChange={handleTabChange}>
        <div className="flex justify-between items-center">
          <TabsList>
            <TabsTrigger value="for-you">For You</TabsTrigger>
            <TabsTrigger value="topics">Topics</TabsTrigger>
            <TabsTrigger value="local">Local</TabsTrigger>
          </TabsList>
          
          <Button variant="ghost" size="sm" onClick={handleRefresh} disabled={isLoading}>
            <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
        
        <TabsContent value="for-you" className="space-y-4">
          <div className="text-sm text-muted-foreground">
            Personalized content based on your interests and location
          </div>
          
          {/* Interest tags display */}
          {interestTags.length > 0 && (
            <div className="flex flex-wrap gap-2 items-center">
              <TagIcon className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm font-medium">Your interests:</span>
              {interestTags.map(tag => (
                <Badge key={tag.id} variant="outline" className={tag.color || ''}>
                  {tag.name}
                </Badge>
              ))}
            </div>
          )}
          
          {/* Location display */}
          {locationTags.length > 0 && (
            <div className="flex flex-wrap gap-2 items-center">
              <MapPin className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm font-medium">Your location:</span>
              {locationTags.map(tag => (
                <Badge key={tag.id} variant="outline" className={tag.color || ''}>
                  {tag.name}
                </Badge>
              ))}
            </div>
          )}
        </TabsContent>
        
        <TabsContent value="topics" className="space-y-4">
          {/* Topic selector */}
          <div className="flex flex-wrap gap-2 items-center">
            <TagIcon className="h-4 w-4 text-muted-foreground" />
            <span className="text-sm font-medium">Select topic:</span>
            <UnifiedTagManager
              entityType="feed"
              entityId="topic-filter"
              category="topic"
              maxTags={1}
              onTagsChange={handleTopicChange}
              placeholder="Select a topic..."
              className="flex-grow"
            />
          </div>
          
          {!selectedTopicTag && (
            <div className="text-center py-4 text-muted-foreground">
              Select a topic to see related content
            </div>
          )}
        </TabsContent>
        
        <TabsContent value="local" className="space-y-4">
          {/* Location selector */}
          <div className="flex flex-wrap gap-2 items-center">
            <MapPin className="h-4 w-4 text-muted-foreground" />
            <span className="text-sm font-medium">Select location:</span>
            <UnifiedTagManager
              entityType="feed"
              entityId="location-filter"
              category="location"
              maxTags={1}
              onTagsChange={handleLocationChange}
              placeholder="Select a location..."
              className="flex-grow"
            />
          </div>
          
          {!selectedLocationTag && (
            <div className="text-center py-4 text-muted-foreground">
              Select a location to see local content
            </div>
          )}
        </TabsContent>
      </Tabs>
      
      {/* Feed content */}
      <div className="space-y-4">
        {isLoading && page === 1 ? (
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
        ) : error ? (
          // Error state
          <div className="text-center py-4">
            <p className="text-destructive">{error}</p>
            <Button variant="outline" size="sm" onClick={handleRefresh} className="mt-2">
              Try Again
            </Button>
          </div>
        ) : feedItems.length === 0 ? (
          // Empty state
          <div className="text-center py-8">
            <p className="text-muted-foreground">No content found</p>
            {activeTab === 'for-you' && (
              <p className="text-sm mt-2">
                Try adding more interests to your profile or changing your location
              </p>
            )}
          </div>
        ) : (
          // Feed items
          <div className="space-y-4">
            {feedItems.map((item) => (
              <Card key={item.id}>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <div>
                      <CardTitle>{item.title}</CardTitle>
                      <CardDescription className="flex items-center gap-1">
                        {getEntityTypeIcon(item.entityType)}
                        {formatEntityType(item.entityType)} • {new Date(item.createdAt).toLocaleDateString()}
                      </CardDescription>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  {item.description && <p className="text-sm">{item.description}</p>}
                  <div className="flex flex-wrap gap-2 mt-2">
                    {item.tags.map((tag) => (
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
                    {item.feedReason}
                  </span>
                  <Button variant="outline" size="sm">
                    View
                  </Button>
                </CardFooter>
              </Card>
            ))}
            
            {/* Load more button */}
            {hasMore && (
              <div className="flex justify-center mt-4">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleLoadMore}
                  disabled={isLoading}
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Loading...
                    </>
                  ) : (
                    'Load More'
                  )}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

