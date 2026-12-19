import { unifiedTagService } from '../tags/unified-tag.service';
import { unifiedSearchService, SearchableEntityType, SearchResult } from '../search/unified-search.service';
import { Tag } from '../tags/tag.model';

export interface FeedItem extends SearchResult {
  feedScore: number;
  feedReason: string;
}

export interface FeedOptions {
  userId?: string;
  entityTypes?: SearchableEntityType[];
  excludeIds?: string[];
  includeTagIds?: string[];
  excludeTagIds?: string[];
  page?: number;
  limit?: number;
  personalized?: boolean;
}

export interface FeedResponse {
  items: FeedItem[];
  totalCount: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

/**
 * FeedService - A service for generating personalized content feeds using the unified tagging system
 */
class FeedService {
  private static instance: FeedService;
  
  // Cache for user interests
  private userInterestsCache: Map<string, Tag[]> = new Map();
  
  private constructor() {}
  
  /**
   * Get the singleton instance
   */
  public static getInstance(): FeedService {
    if (!FeedService.instance) {
      FeedService.instance = new FeedService();
    }
    return FeedService.instance;
  }
  
  /**
   * Get a personalized feed for a user
   */
  public async getFeed(options: FeedOptions = {}): Promise<FeedResponse> {
    const {
      userId,
      entityTypes = ['proposal', 'poll', 'event', 'document', 'project'],
      excludeIds = [],
      includeTagIds = [],
      excludeTagIds = [],
      page = 1,
      limit = 10,
      personalized = true,
    } = options;
    
    try {
      // Step 1: Get user interests if personalized feed is requested
      let userInterests: Tag[] = [];
      let userLocation: Tag | null = null;
      
      if (personalized && userId) {
        // Try to get from cache first
        if (this.userInterestsCache.has(userId)) {
          userInterests = this.userInterestsCache.get(userId) || [];
        } else {
          // Get user interests from unified tag service
          userInterests = await unifiedTagService.getTagsForEntity('user', userId, 'interest');
          
          // Cache the result
          this.userInterestsCache.set(userId, userInterests);
        }
        
        // Get user location
        const userLocations = await unifiedTagService.getTagsForEntity('user', userId, 'location');
        userLocation = userLocations.length > 0 ? userLocations[0] : null;
      }
      
      // Step 2: Build tag filters for search
      const tagFilters = [...includeTagIds];
      
      // Add user interest tags if personalized
      if (personalized && userInterests.length > 0) {
        tagFilters.push(...userInterests.map(tag => tag.id));
      }
      
      // Step 3: Search for content based on tags
      const searchResults = await unifiedSearchService.search({
        tags: tagFilters.length > 0 ? tagFilters : undefined,
        entityTypes,
        page,
        limit: limit * 3, // Get more results than needed to allow for filtering and scoring
      });
      
      // Step 4: Filter and score results
      let feedItems: FeedItem[] = [];
      
      for (const result of searchResults.results) {
        // Skip excluded items
        if (excludeIds.includes(result.id)) {
          continue;
        }
        
        // Skip items with excluded tags
        const hasExcludedTag = result.tags.some(tag => excludeTagIds.includes(tag.id));
        if (hasExcludedTag) {
          continue;
        }
        
        // Calculate feed score
        const feedScore = this.calculateFeedScore(result, userInterests, userLocation);
        
        // Generate reason for showing this item
        const feedReason = this.generateFeedReason(result, userInterests, userLocation);
        
        feedItems.push({
          ...result,
          feedScore,
          feedReason,
        });
      }
      
      // Step 5: Sort by feed score
      feedItems.sort((a, b) => b.feedScore - a.feedScore);
      
      // Step 6: Paginate results
      const startIndex = (page - 1) * limit;
      const endIndex = Math.min(startIndex + limit, feedItems.length);
      const paginatedItems = feedItems.slice(startIndex, endIndex);
      
      return {
        items: paginatedItems,
        totalCount: feedItems.length,
        page,
        limit,
        hasMore: endIndex < feedItems.length,
      };
    } catch (error) {
      console.error('Feed generation error:', error);
      throw new Error('Failed to generate feed');
    }
  }
  
  /**
   * Get a topic-based feed
   */
  public async getTopicFeed(
    topicTagIds: string[],
    options: Omit<FeedOptions, 'includeTagIds'> = {}
  ): Promise<FeedResponse> {
    return this.getFeed({
      ...options,
      includeTagIds: topicTagIds,
      personalized: false, // Topic feeds are not personalized by default
    });
  }
  
  /**
   * Get a location-based feed
   */
  public async getLocationFeed(
    locationTagId: string,
    options: Omit<FeedOptions, 'includeTagIds'> = {}
  ): Promise<FeedResponse> {
    return this.getFeed({
      ...options,
      includeTagIds: [locationTagId],
      personalized: false, // Location feeds are not personalized by default
    });
  }
  
  /**
   * Calculate a feed score for an item based on user interests and other factors
   */
  private calculateFeedScore(
    item: SearchResult,
    userInterests: Tag[],
    userLocation: Tag | null
  ): number {
    let score = item.relevanceScore || 1;
    
    // Boost score based on tag matches with user interests
    if (userInterests.length > 0) {
      const userInterestIds = new Set(userInterests.map(tag => tag.id));
      
      // Count matching interest tags
      const matchingInterests = item.tags.filter(tag => 
        userInterestIds.has(tag.id) || 
        (tag.category === 'interest' && userInterests.some(ui => ui.name.toLowerCase() === tag.name.toLowerCase()))
      );
      
      if (matchingInterests.length > 0) {
        // Boost score based on number of matching interests
        const interestBoost = 1 + (matchingInterests.length / userInterests.length);
        score *= interestBoost;
      }
    }
    
    // Boost score for items matching user location
    if (userLocation) {
      const hasLocationMatch = item.tags.some(tag => 
        tag.id === userLocation.id || 
        (tag.category === 'location' && tag.name.toLowerCase() === userLocation.name.toLowerCase())
      );
      
      if (hasLocationMatch) {
        score *= 1.5; // 50% boost for location match
      }
    }
    
    // Boost score for recent content
    const ageInDays = (Date.now() - item.createdAt.getTime()) / (1000 * 60 * 60 * 24);
    const recencyBoost = Math.max(0.5, 1 - ageInDays / 30); // Higher for newer content, minimum 0.5x
    score *= recencyBoost;
    
    // In a real implementation, additional factors would be considered:
    // - User engagement history
    // - Content popularity
    // - Social connections
    // - Content quality metrics
    
    return score;
  }
  
  /**
   * Generate a human-readable reason for showing an item in the feed
   */
  private generateFeedReason(
    item: SearchResult,
    userInterests: Tag[],
    userLocation: Tag | null
  ): string {
    // Check for matching interests
    if (userInterests.length > 0) {
      const userInterestNames = userInterests.map(tag => tag.name.toLowerCase());
      
      const matchingInterests = item.tags
        .filter(tag => 
          tag.category === 'interest' && 
          userInterestNames.includes(tag.name.toLowerCase())
        )
        .map(tag => tag.name);
      
      if (matchingInterests.length > 0) {
        if (matchingInterests.length === 1) {
          return `Based on your interest in ${matchingInterests[0]}`;
        } else if (matchingInterests.length === 2) {
          return `Based on your interests in ${matchingInterests.join(' and ')}`;
        } else {
          return 'Based on your interests';
        }
      }
    }
    
    // Check for location match
    if (userLocation) {
      const hasLocationMatch = item.tags.some(tag => 
        tag.category === 'location' && 
        tag.name.toLowerCase() === userLocation.name.toLowerCase()
      );
      
      if (hasLocationMatch) {
        return `Happening in ${userLocation.name}`;
      }
    }
    
    // Default reasons based on content type
    switch (item.entityType) {
      case 'proposal':
        return 'New proposal you might be interested in';
      case 'poll':
        return 'Active poll you can participate in';
      case 'event':
        return 'Upcoming event';
      case 'document':
        return 'Recently updated document';
      case 'project':
        return 'Active project you might want to join';
      default:
        return 'Recommended for you';
    }
  }
  
  /**
   * Clear the user interests cache for a specific user or all users
   */
  public clearUserInterestsCache(userId?: string): void {
    if (userId) {
      this.userInterestsCache.delete(userId);
    } else {
      this.userInterestsCache.clear();
    }
  }
}

export const feedService = FeedService.getInstance();
