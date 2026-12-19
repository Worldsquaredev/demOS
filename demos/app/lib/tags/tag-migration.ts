import { unifiedTagService } from './unified-tag.service';
import { Tag, TagReference } from './tag.model';

/**
 * Utility functions to help migrate from legacy tagging systems to the unified tagging system
 */

/**
 * Migrate user profile location to the unified tag system
 * 
 * @param userId User ID
 * @param location User location string
 * @returns The created location tag
 */
export async function migrateUserLocation(userId: string, location: string): Promise<Tag | null> {
  if (!location || !userId) return null;
  
  try {
    const tagRef = await unifiedTagService.addTagToEntity(
      'user',
      userId,
      location,
      'location'
    );
    
    if (tagRef) {
      return await unifiedTagService.getTagById(tagRef.tagId);
    }
    
    return null;
  } catch (error) {
    console.error('Failed to migrate user location:', error);
    return null;
  }
}

/**
 * Migrate user interests to the unified tag system
 * 
 * @param userId User ID
 * @param interests Array of user interest strings
 * @returns Array of created interest tags
 */
export async function migrateUserInterests(userId: string, interests: string[]): Promise<Tag[]> {
  if (!interests || !interests.length || !userId) return [];
  
  try {
    const importedTags = await unifiedTagService.importLegacyTags(
      interests,
      'user',
      userId,
      'interest'
    );
    
    return importedTags;
  } catch (error) {
    console.error('Failed to migrate user interests:', error);
    return [];
  }
}

/**
 * Migrate proposal tags from the legacy system
 * 
 * @param proposalId Proposal ID
 * @param legacyTags Array of legacy tag strings
 * @returns Array of created tags
 */
export async function migrateProposalTags(proposalId: string, legacyTags: string[]): Promise<Tag[]> {
  if (!legacyTags || !legacyTags.length || !proposalId) return [];
  
  try {
    const importedTags = await unifiedTagService.importLegacyTags(
      legacyTags,
      'proposal',
      proposalId,
      'topic'
    );
    
    return importedTags;
  } catch (error) {
    console.error('Failed to migrate proposal tags:', error);
    return [];
  }
}

/**
 * Migrate poll tags from the legacy system
 * 
 * @param pollId Poll ID
 * @param legacyTags Array of legacy tag strings
 * @returns Array of created tags
 */
export async function migratePollTags(pollId: string, legacyTags: string[]): Promise<Tag[]> {
  if (!legacyTags || !legacyTags.length || !pollId) return [];
  
  try {
    const importedTags = await unifiedTagService.importLegacyTags(
      legacyTags,
      'poll',
      pollId,
      'topic'
    );
    
    return importedTags;
  } catch (error) {
    console.error('Failed to migrate poll tags:', error);
    return [];
  }
}

/**
 * Migrate event tags/categories from the legacy system
 * 
 * @param eventId Event ID
 * @param categories Array of event category strings
 * @returns Array of created tags
 */
export async function migrateEventCategories(eventId: string, categories: string[]): Promise<Tag[]> {
  if (!categories || !categories.length || !eventId) return [];
  
  try {
    const importedTags = await unifiedTagService.importLegacyTags(
      categories,
      'event',
      eventId,
      'topic'
    );
    
    return importedTags;
  } catch (error) {
    console.error('Failed to migrate event categories:', error);
    return [];
  }
}

/**
 * Migrate country information to the unified tag system
 * 
 * @param entityType Type of entity (user, organization, etc.)
 * @param entityId Entity ID
 * @param country Country string or code
 * @returns The created country tag
 */
export async function migrateCountryInfo(
  entityType: TagReference['entityType'],
  entityId: string,
  country: string
): Promise<Tag | null> {
  if (!country || !entityId) return null;
  
  try {
    const tagRef = await unifiedTagService.addTagToEntity(
      entityType,
      entityId,
      country,
      'location'
    );
    
    if (tagRef) {
      return await unifiedTagService.getTagById(tagRef.tagId);
    }
    
    return null;
  } catch (error) {
    console.error('Failed to migrate country info:', error);
    return null;
  }
}

/**
 * Bulk migrate tags for multiple entities of the same type
 * 
 * @param entityType Type of entity
 * @param entities Map of entity IDs to their tags
 * @param category Tag category
 * @returns Map of entity IDs to their migrated tags
 */
export async function bulkMigrateTags(
  entityType: TagReference['entityType'],
  entities: Record<string, string[]>,
  category: Tag['category'] = 'topic'
): Promise<Record<string, Tag[]>> {
  const results: Record<string, Tag[]> = {};
  
  for (const [entityId, tags] of Object.entries(entities)) {
    try {
      const importedTags = await unifiedTagService.importLegacyTags(
        tags,
        entityType,
        entityId,
        category
      );
      
      results[entityId] = importedTags;
    } catch (error) {
      console.error(`Failed to migrate tags for ${entityType} ${entityId}:`, error);
      results[entityId] = [];
    }
  }
  
  return results;
}

/**
 * Migrate tags from CRDT-based models
 * 
 * @param entityType Type of entity
 * @param entityId Entity ID
 * @param crdtMap Map-like object containing tags
 * @param category Tag category
 * @returns Array of created tags
 */
export async function migrateCRDTTags(
  entityType: TagReference['entityType'],
  entityId: string,
  crdtMap: Record<string, any>,
  category: Tag['category'] = 'topic'
): Promise<Tag[]> {
  if (!crdtMap || !entityId) return [];
  
  try {
    // Extract tags from CRDT map (typically stored as keys with truthy values)
    const tagStrings = Object.entries(crdtMap)
      .filter(([_, value]) => value)
      .map(([key]) => key);
    
    const importedTags = await unifiedTagService.importLegacyTags(
      tagStrings,
      entityType,
      entityId,
      category
    );
    
    return importedTags;
  } catch (error) {
    console.error(`Failed to migrate CRDT tags for ${entityType} ${entityId}:`, error);
    return [];
  }
}
