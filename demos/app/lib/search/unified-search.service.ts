import { unifiedTagService } from '../tags/unified-tag.service';
import { Tag, TagReference } from '../tags/tag.model';

export type SearchableEntityType = 'proposal' | 'poll' | 'event' | 'user' | 'document' | 'project' | 'organization';

export interface SearchFilters {
  tags?: string[];
  categories?: Tag['category'][];
  entityTypes?: SearchableEntityType[];
  createdAfter?: Date;
  createdBefore?: Date;
  createdBy?: string;
  location?: string;
  query?: string;
  sortBy?: 'relevance' | 'date' | 'popularity';
  sortDirection?: 'asc' | 'desc';
  page?: number;
  limit?: number;
}

export interface SearchResult<T = any> {
  id: string;
  entityType: SearchableEntityType;
  title: string;
  description?: string;
  tags: Tag[];
  createdAt: Date;
  createdBy: string;
  relevanceScore: number;
  data: T;
}

export interface SearchResponse {
  results: SearchResult[];
  totalCount: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

/**
 * UnifiedSearchService - A service for searching across different entity types using the unified tagging system
 */
class UnifiedSearchService {
  private static instance: UnifiedSearchService;
  
  // Mock data storage - in a real implementation, this would be replaced with API calls
  private mockEntities: Record<SearchableEntityType, Record<string, any>> = {
    proposal: {},
    poll: {},
    event: {},
    user: {},
    document: {},
    project: {},
    organization: {},
  };
  
  private constructor() {
    this.initializeMockData();
  }
  
  /**
   * Get the singleton instance
   */
  public static getInstance(): UnifiedSearchService {
    if (!UnifiedSearchService.instance) {
      UnifiedSearchService.instance = new UnifiedSearchService();
    }
    return UnifiedSearchService.instance;
  }
  
  /**
   * Initialize mock data for testing
   * In a real implementation, this would be replaced with actual data from APIs
   */
  private initializeMockData(): void {
    // This is just for demonstration purposes
    // In a real implementation, data would come from backend services
  }
  
  /**
   * Search across all entity types using unified tags and other filters
   */
  public async search(filters: SearchFilters = {}): Promise<SearchResponse> {
    const {
      tags = [],
      categories = [],
      entityTypes = ['proposal', 'poll', 'event', 'document', 'project'],
      query = '',
      page = 1,
      limit = 10,
      sortBy = 'relevance',
      sortDirection = 'desc',
    } = filters;
    
    try {
      // Step 1: If tags are provided, find entities with those tags using the unified tag service
      let entityMatches: { entityType: string; entityId: string }[] = [];
      
      if (tags.length > 0) {
        entityMatches = await unifiedTagService.findEntitiesByTags(tags);
        
        // Filter by entity types if specified
        if (entityTypes.length > 0) {
          entityMatches = entityMatches.filter(match => 
            entityTypes.includes(match.entityType as SearchableEntityType)
          );
        }
        
        // If no matches found, return empty results
        if (entityMatches.length === 0) {
          return {
            results: [],
            totalCount: 0,
            page,
            limit,
            hasMore: false,
          };
        }
      }
      
      // Step 2: Fetch full entity data for the matches
      // In a real implementation, this would make API calls to fetch the actual entities
      const results: SearchResult[] = [];
      
      // If we have tag-based entity matches, use those
      if (tags.length > 0 && entityMatches.length > 0) {
        for (const match of entityMatches) {
          const { entityType, entityId } = match;
          
          // In a real implementation, fetch the entity data from an API
          // For now, we'll use mock data if available
          const entity = this.mockEntities[entityType as SearchableEntityType]?.[entityId];
          
          if (entity) {
            // Get tags for this entity
            const entityTags = await unifiedTagService.getTagsForEntity(
              entityType as TagReference['entityType'],
              entityId
            );
            
            // Calculate relevance score (simplified for demo)
            const relevanceScore = this.calculateRelevanceScore(entity, query, entityTags);
            
            results.push({
              id: entityId,
              entityType: entityType as SearchableEntityType,
              title: entity.title || entity.name || 'Untitled',
              description: entity.description || entity.summary || undefined,
              tags: entityTags,
              createdAt: new Date(entity.createdAt || Date.now()),
              createdBy: entity.createdBy || entity.author || 'Unknown',
              relevanceScore,
              data: entity,
            });
          }
        }
      } else {
        // If no tags specified, search across all entities of the specified types
        // In a real implementation, this would use a text search API
        // For now, we'll just return some mock data
        
        // Simulate API call delay
        await new Promise(resolve => setTimeout(resolve, 100));
        
        // Return empty results for now
        // In a real implementation, this would return actual search results
      }
      
      // Step 3: Sort results
      this.sortResults(results, sortBy, sortDirection);
      
      // Step 4: Paginate results
      const startIndex = (page - 1) * limit;
      const endIndex = startIndex + limit;
      const paginatedResults = results.slice(startIndex, endIndex);
      
      return {
        results: paginatedResults,
        totalCount: results.length,
        page,
        limit,
        hasMore: endIndex < results.length,
      };
    } catch (error) {
      console.error('Search error:', error);
      throw new Error('Failed to perform search');
    }
  }
  
  /**
   * Search for entities by text query and optional filters
   */
  public async searchByText(
    query: string,
    filters: Omit<SearchFilters, 'query'> = {}
  ): Promise<SearchResponse> {
    return this.search({ ...filters, query });
  }
  
  /**
   * Search for entities by tags
   */
  public async searchByTags(
    tags: string[],
    filters: Omit<SearchFilters, 'tags'> = {}
  ): Promise<SearchResponse> {
    return this.search({ ...filters, tags });
  }
  
  /**
   * Search for entities by location
   */
  public async searchByLocation(
    location: string,
    filters: Omit<SearchFilters, 'location'> = {}
  ): Promise<SearchResponse> {
    // Find location tag
    const locationTags = await unifiedTagService.searchTags(location, 'location');
    
    if (locationTags.length === 0) {
      return {
        results: [],
        totalCount: 0,
        page: filters.page || 1,
        limit: filters.limit || 10,
        hasMore: false,
      };
    }
    
    // Use the first matching location tag
    const locationTagId = locationTags[0].id;
    
    return this.search({ 
      ...filters, 
      tags: [locationTagId],
    });
  }
  
  /**
   * Calculate relevance score for a search result
   * This is a simplified implementation for demonstration purposes
   */
  private calculateRelevanceScore(
    entity: any,
    query: string,
    tags: Tag[]
  ): number {
    if (!query) return 1; // Default score if no query
    
    let score = 0;
    const normalizedQuery = query.toLowerCase();
    
    // Check title match
    if (entity.title && entity.title.toLowerCase().includes(normalizedQuery)) {
      score += 5;
    }
    
    // Check description match
    if (entity.description && entity.description.toLowerCase().includes(normalizedQuery)) {
      score += 3;
    }
    
    // Check tag matches
    for (const tag of tags) {
      if (tag.name.toLowerCase().includes(normalizedQuery)) {
        score += 4;
      }
    }
    
    // Boost score based on recency (simplified)
    if (entity.createdAt) {
      const ageInDays = (Date.now() - new Date(entity.createdAt).getTime()) / (1000 * 60 * 60 * 24);
      const recencyBoost = Math.max(0, 1 - ageInDays / 30); // Higher for newer content
      score *= (1 + recencyBoost);
    }
    
    return Math.max(0.1, score); // Ensure minimum score
  }
  
  /**
   * Sort search results based on specified criteria
   */
  private sortResults(
    results: SearchResult[],
    sortBy: SearchFilters['sortBy'] = 'relevance',
    sortDirection: SearchFilters['sortDirection'] = 'desc'
  ): void {
    const direction = sortDirection === 'asc' ? 1 : -1;
    
    results.sort((a, b) => {
      switch (sortBy) {
        case 'date':
          return direction * (a.createdAt.getTime() - b.createdAt.getTime());
        case 'popularity':
          // In a real implementation, this would use actual popularity metrics
          return direction * ((b.data.viewCount || 0) - (a.data.viewCount || 0));
        case 'relevance':
        default:
          return direction * (b.relevanceScore - a.relevanceScore);
      }
    });
  }
  
  /**
   * Register an entity with the search service
   * This would be called when entities are created or updated
   */
  public async registerEntity(
    entityType: SearchableEntityType,
    entityId: string,
    entityData: any
  ): Promise<void> {
    // In a real implementation, this might update a search index
    // For our mock implementation, we'll just store it in memory
    if (!this.mockEntities[entityType]) {
      this.mockEntities[entityType] = {};
    }
    
    this.mockEntities[entityType][entityId] = entityData;
  }
  
  /**
   * Remove an entity from the search service
   */
  public async unregisterEntity(
    entityType: SearchableEntityType,
    entityId: string
  ): Promise<void> {
    // In a real implementation, this might update a search index
    if (this.mockEntities[entityType] && this.mockEntities[entityType][entityId]) {
      delete this.mockEntities[entityType][entityId];
    }
  }
}

export const unifiedSearchService = UnifiedSearchService.getInstance();
