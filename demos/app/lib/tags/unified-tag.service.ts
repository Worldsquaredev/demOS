import { Tag, TagReference, TAG_CATEGORIES, createTag, createTagReference, createTagSlug } from './tag.model';

/**
 * UnifiedTagService - A singleton service for managing tags across the entire application
 * 
 * This service provides a unified interface for working with tags across different entity types
 * (proposals, users, polls, events, etc.) and different tag categories (topics, locations, interests, etc.).
 * 
 * It serves as a central point for:
 * - Creating, updating, and deleting tags
 * - Assigning tags to entities
 * - Searching for entities by tags
 * - Recommending tags based on context
 */
class UnifiedTagService {
  private static instance: UnifiedTagService;
  private tags: Map<string, Tag> = new Map();
  private tagReferences: Map<string, TagReference> = new Map();
  
  // Cache for quick lookups
  private tagsByCategory: Map<string, Tag[]> = new Map();
  private tagsByEntity: Map<string, Set<string>> = new Map(); // entityType:entityId -> Set of tagIds
  private entitiesByTag: Map<string, Set<string>> = new Map(); // tagId -> Set of entityType:entityId
  
  private constructor() {
    this.initializeDefaultTags();
  }
  
  /**
   * Get the singleton instance
   */
  public static getInstance(): UnifiedTagService {
    if (!UnifiedTagService.instance) {
      UnifiedTagService.instance = new UnifiedTagService();
    }
    return UnifiedTagService.instance;
  }
  
  /**
   * Initialize default tags from predefined categories
   */
  private initializeDefaultTags(): void {
    // Add all predefined tags from categories
    Object.values(TAG_CATEGORIES).forEach(categoryTags => {
      categoryTags.forEach(tagData => {
        const tag: Tag = {
          id: tagData.id,
          name: tagData.name,
          slug: createTagSlug(tagData.name),
          category: 'category' in tagData ? tagData.category as Tag['category'] : 'topic',
          color: 'color' in tagData ? tagData.color : undefined,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        
        this.tags.set(tag.id, tag);
        
        // Add to category cache
        const category = tag.category;
        if (!this.tagsByCategory.has(category)) {
          this.tagsByCategory.set(category, []);
        }
        this.tagsByCategory.get(category)?.push(tag);
      });
    });
  }
  
  /**
   * Get all available tags
   * @param category Optional category filter
   */
  public async getAllTags(category?: Tag['category']): Promise<Tag[]> {
    if (category) {
      return this.tagsByCategory.get(category) || [];
    }
    return Array.from(this.tags.values());
  }
  
  /**
   * Get a specific tag by ID
   */
  public async getTagById(id: string): Promise<Tag | null> {
    return this.tags.get(id) || null;
  }
  
  /**
   * Search for tags by name or slug
   */
  public async searchTags(query: string, category?: Tag['category']): Promise<Tag[]> {
    const normalizedQuery = query.toLowerCase();
    let tags = Array.from(this.tags.values());
    
    if (category) {
      tags = tags.filter(tag => tag.category === category);
    }
    
    return tags.filter(tag => 
      tag.name.toLowerCase().includes(normalizedQuery) || 
      tag.slug.includes(normalizedQuery)
    );
  }
  
  /**
   * Create a new tag
   */
  public async createTag(
    name: string, 
    category: Tag['category'] = 'topic',
    color?: string,
    description?: string
  ): Promise<Tag> {
    // Check if a similar tag already exists
    const existingTag = Array.from(this.tags.values()).find(
      tag => tag.name.toLowerCase() === name.toLowerCase() && tag.category === category
    );
    
    if (existingTag) {
      return existingTag;
    }
    
    const newTag = createTag(name, category, color, description);
    this.tags.set(newTag.id, newTag);
    
    // Update category cache
    if (!this.tagsByCategory.has(category)) {
      this.tagsByCategory.set(category, []);
    }
    this.tagsByCategory.get(category)?.push(newTag);
    
    return newTag;
  }
  
  /**
   * Update an existing tag
   */
  public async updateTag(id: string, updates: Partial<Tag>): Promise<Tag | null> {
    const tag = this.tags.get(id);
    if (!tag) return null;
    
    const updatedTag = {
      ...tag,
      ...updates,
      id, // Ensure ID doesn't change
      updatedAt: new Date().toISOString(),
    };
    
    // If category changed, update category cache
    if (updates.category && updates.category !== tag.category) {
      // Remove from old category
      const oldCategoryTags = this.tagsByCategory.get(tag.category) || [];
      this.tagsByCategory.set(
        tag.category, 
        oldCategoryTags.filter(t => t.id !== id)
      );
      
      // Add to new category
      if (!this.tagsByCategory.has(updates.category)) {
        this.tagsByCategory.set(updates.category, []);
      }
      this.tagsByCategory.get(updates.category)?.push(updatedTag);
    }
    
    this.tags.set(id, updatedTag);
    return updatedTag;
  }
  
  /**
   * Delete a tag
   */
  public async deleteTag(id: string): Promise<boolean> {
    const tag = this.tags.get(id);
    if (!tag) return false;
    
    // Remove from category cache
    const categoryTags = this.tagsByCategory.get(tag.category) || [];
    this.tagsByCategory.set(
      tag.category, 
      categoryTags.filter(t => t.id !== id)
    );
    
    // Remove all references to this tag
    const tagRefs = Array.from(this.tagReferences.values())
      .filter(ref => ref.tagId === id);
      
    tagRefs.forEach(ref => {
      this.tagReferences.delete(ref.id);
      
      // Update entity cache
      const entityKey = `${ref.entityType}:${ref.entityId}`;
      const entityTags = this.tagsByEntity.get(entityKey);
      if (entityTags) {
        entityTags.delete(id);
        if (entityTags.size === 0) {
          this.tagsByEntity.delete(entityKey);
        }
      }
      
      // Update tag cache
      const tagEntities = this.entitiesByTag.get(id);
      if (tagEntities) {
        tagEntities.delete(entityKey);
        if (tagEntities.size === 0) {
          this.entitiesByTag.delete(id);
        }
      }
    });
    
    this.tags.delete(id);
    return true;
  }
  
  /**
   * Add a tag to an entity
   */
  public async addTagToEntity(
    entityType: TagReference['entityType'],
    entityId: string,
    tagIdOrName: string,
    category: Tag['category'] = 'topic',
    createdBy?: string
  ): Promise<TagReference | null> {
    // Check if tag exists or create it
    let tag: Tag | null = null;
    
    // If it looks like an ID, try to get the tag directly
    if (tagIdOrName.startsWith('tag-')) {
      tag = await this.getTagById(tagIdOrName);
    }
    
    // If not found by ID, search by name
    if (!tag) {
      const matchingTags = await this.searchTags(tagIdOrName, category);
      tag = matchingTags[0] || null;
    }
    
    // If still not found, create a new tag
    if (!tag) {
      tag = await this.createTag(tagIdOrName, category);
    }
    
    // Check if this entity already has this tag
    const entityKey = `${entityType}:${entityId}`;
    const entityTags = this.tagsByEntity.get(entityKey) || new Set();
    
    if (entityTags.has(tag.id)) {
      // Tag already exists for this entity
      const existingRef = Array.from(this.tagReferences.values()).find(
        ref => ref.entityType === entityType && ref.entityId === entityId && ref.tagId === tag!.id
      );
      return existingRef || null;
    }
    
    // Create new tag reference
    const tagRef = createTagReference(entityType, entityId, tag.id, createdBy);
    this.tagReferences.set(tagRef.id, tagRef);
    
    // Update entity cache
    entityTags.add(tag.id);
    this.tagsByEntity.set(entityKey, entityTags);
    
    // Update tag cache
    const tagEntities = this.entitiesByTag.get(tag.id) || new Set();
    tagEntities.add(entityKey);
    this.entitiesByTag.set(tag.id, tagEntities);
    
    return tagRef;
  }
  
  /**
   * Remove a tag from an entity
   */
  public async removeTagFromEntity(
    entityType: TagReference['entityType'],
    entityId: string,
    tagId: string
  ): Promise<boolean> {
    const entityKey = `${entityType}:${entityId}`;
    const entityTags = this.tagsByEntity.get(entityKey);
    
    if (!entityTags || !entityTags.has(tagId)) {
      return false;
    }
    
    // Find the reference
    const tagRef = Array.from(this.tagReferences.values()).find(
      ref => ref.entityType === entityType && ref.entityId === entityId && ref.tagId === tagId
    );
    
    if (!tagRef) return false;
    
    // Remove reference
    this.tagReferences.delete(tagRef.id);
    
    // Update entity cache
    entityTags.delete(tagId);
    if (entityTags.size === 0) {
      this.tagsByEntity.delete(entityKey);
    } else {
      this.tagsByEntity.set(entityKey, entityTags);
    }
    
    // Update tag cache
    const tagEntities = this.entitiesByTag.get(tagId);
    if (tagEntities) {
      tagEntities.delete(entityKey);
      if (tagEntities.size === 0) {
        this.entitiesByTag.delete(tagId);
      } else {
        this.entitiesByTag.set(tagId, tagEntities);
      }
    }
    
    return true;
  }
  
  /**
   * Get all tags for an entity
   */
  public async getTagsForEntity(
    entityType: TagReference['entityType'],
    entityId: string,
    category?: Tag['category']
  ): Promise<Tag[]> {
    const entityKey = `${entityType}:${entityId}`;
    const tagIds = this.tagsByEntity.get(entityKey) || new Set();
    
    let tags = Array.from(tagIds)
      .map(id => this.tags.get(id))
      .filter(Boolean) as Tag[];
    
    if (category) {
      tags = tags.filter(tag => tag.category === category);
    }
    
    return tags;
  }
  
  /**
   * Set all tags for an entity (replaces existing tags)
   */
  public async setTagsForEntity(
    entityType: TagReference['entityType'],
    entityId: string,
    tags: (string | Tag)[],
    category: Tag['category'] = 'topic',
    createdBy?: string
  ): Promise<Tag[]> {
    // Remove all existing tags for this entity
    const existingTags = await this.getTagsForEntity(entityType, entityId);
    for (const tag of existingTags) {
      await this.removeTagFromEntity(entityType, entityId, tag.id);
    }
    
    // Add new tags
    const addedTags: Tag[] = [];
    for (const tagInput of tags) {
      const tagIdOrName = typeof tagInput === 'string' ? tagInput : tagInput.id;
      const tagCategory = typeof tagInput === 'string' ? category : (tagInput.category || category);
      
      const tagRef = await this.addTagToEntity(
        entityType,
        entityId,
        tagIdOrName,
        tagCategory,
        createdBy
      );
      
      if (tagRef) {
        const tag = await this.getTagById(tagRef.tagId);
        if (tag) addedTags.push(tag);
      }
    }
    
    return addedTags;
  }
  
  /**
   * Find entities by tags
   */
  public async findEntitiesByTags(
    tagIds: string[],
    entityType?: TagReference['entityType']
  ): Promise<{ entityType: string; entityId: string }[]> {
    if (tagIds.length === 0) return [];
    
    // Find entities that have ALL the specified tags
    const entitySets: Set<string>[] = [];
    
    for (const tagId of tagIds) {
      const entities = this.entitiesByTag.get(tagId);
      if (!entities || entities.size === 0) {
        return []; // No entities have this tag, so result is empty
      }
      entitySets.push(entities);
    }
    
    // Find intersection of all entity sets
    const [firstSet, ...restSets] = entitySets;
    if (!firstSet) return [];
    
    const commonEntities = new Set([...firstSet]);
    
    for (const set of restSets) {
      for (const entity of commonEntities) {
        if (!set.has(entity)) {
          commonEntities.delete(entity);
        }
      }
    }
    
    // Convert to result format and filter by entity type if specified
    return Array.from(commonEntities)
      .map(key => {
        const [type, id] = key.split(':');
        return { entityType: type, entityId: id };
      })
      .filter(entity => !entityType || entity.entityType === entityType);
  }
  
  /**
   * Recommend tags based on context
   */
  public async recommendTags(
    context: {
      entityType?: TagReference['entityType'];
      text?: string;
      category?: Tag['category'];
      limit?: number;
      existingTags?: string[];
    }
  ): Promise<Tag[]> {
    const { 
      entityType, 
      text, 
      category,
      limit = 10,
      existingTags = []
    } = context;
    
    // Simple recommendation based on tag frequency for the entity type
    const tagCounts = new Map<string, number>();
    
    // Count tag occurrences by entity type
    if (entityType) {
      Array.from(this.tagReferences.values())
        .filter(ref => ref.entityType === entityType)
        .forEach(ref => {
          const count = tagCounts.get(ref.tagId) || 0;
          tagCounts.set(ref.tagId, count + 1);
        });
    }
    
    // Filter by category if specified
    let candidateTags = Array.from(this.tags.values())
      .filter(tag => !existingTags.includes(tag.id))
      .filter(tag => !category || tag.category === category);
    
    // If text is provided, do simple keyword matching
    if (text) {
      const normalizedText = text.toLowerCase();
      
      // Boost score for tags whose name appears in the text
      candidateTags.forEach(tag => {
        if (normalizedText.includes(tag.name.toLowerCase())) {
          const count = tagCounts.get(tag.id) || 0;
          tagCounts.set(tag.id, count + 5); // Boost matching tags
        }
      });
    }
    
    // Sort by frequency
    candidateTags.sort((a, b) => {
      const countA = tagCounts.get(a.id) || 0;
      const countB = tagCounts.get(b.id) || 0;
      return countB - countA;
    });
    
    return candidateTags.slice(0, limit);
  }
  
  /**
   * Import tags from legacy systems
   */
  public async importLegacyTags(
    legacyTags: any[],
    entityType: TagReference['entityType'],
    entityId: string,
    category: Tag['category'] = 'topic',
    createdBy?: string
  ): Promise<Tag[]> {
    const importedTags: Tag[] = [];
    
    for (const legacyTag of legacyTags) {
      // Handle different legacy tag formats
      let tagName: string;
      
      if (typeof legacyTag === 'string') {
        tagName = legacyTag;
      } else if (typeof legacyTag === 'object' && legacyTag !== null) {
        tagName = legacyTag.name || legacyTag.label || legacyTag.value || legacyTag.tag || '';
      } else {
        continue; // Skip invalid tags
      }
      
      if (!tagName) continue;
      
      // Create or get tag
      const tagRef = await this.addTagToEntity(
        entityType,
        entityId,
        tagName,
        category,
        createdBy
      );
      
      if (tagRef) {
        const tag = await this.getTagById(tagRef.tagId);
        if (tag) importedTags.push(tag);
      }
    }
    
    return importedTags;
  }
}

export const unifiedTagService = UnifiedTagService.getInstance();
