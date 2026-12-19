'use client';

import { useState, useEffect, useCallback } from 'react';
import { unifiedTagService } from './unified-tag.service';
import { Tag, TagReference } from './tag.model';

interface UseTagsOptions {
  entityType: TagReference['entityType'];
  entityId?: string;
  category?: Tag['category'];
  limit?: number;
}

/**
 * React hook for working with the unified tag system
 */
export function useTags({
  entityType,
  entityId,
  category,
  limit = 50
}: UseTagsOptions) {
  const [tags, setTags] = useState<Tag[]>([]);
  const [availableTags, setAvailableTags] = useState<Tag[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load entity tags
  const loadEntityTags = useCallback(async () => {
    if (!entityId) {
      setTags([]);
      return;
    }

    try {
      setIsLoading(true);
      setError(null);
      const entityTags = await unifiedTagService.getTagsForEntity(entityType, entityId, category);
      setTags(entityTags);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tags');
      console.error('Error loading tags:', err);
    } finally {
      setIsLoading(false);
    }
  }, [entityType, entityId, category]);

  // Load available tags
  const loadAvailableTags = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      const allTags = await unifiedTagService.getAllTags(category);
      setAvailableTags(allTags.slice(0, limit));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load available tags');
      console.error('Error loading available tags:', err);
    } finally {
      setIsLoading(false);
    }
  }, [category, limit]);

  // Add a tag
  const addTag = useCallback(async (
    tagIdOrName: string,
    tagCategory: Tag['category'] = 'topic'
  ) => {
    if (!entityId) return null;

    try {
      setError(null);
      const tagRef = await unifiedTagService.addTagToEntity(
        entityType,
        entityId,
        tagIdOrName,
        tagCategory
      );
      
      if (tagRef) {
        const tag = await unifiedTagService.getTagById(tagRef.tagId);
        if (tag) {
          setTags(prev => [...prev.filter(t => t.id !== tag.id), tag]);
        }
        return tag || null;
      }
      return null;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add tag');
      console.error('Error adding tag:', err);
      return null;
    }
  }, [entityType, entityId]);

  // Remove a tag
  const removeTag = useCallback(async (tagId: string) => {
    if (!entityId) return false;

    try {
      setError(null);
      const success = await unifiedTagService.removeTagFromEntity(
        entityType,
        entityId,
        tagId
      );
      
      if (success) {
        setTags(prev => prev.filter(tag => tag.id !== tagId));
      }
      
      return success;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove tag');
      console.error('Error removing tag:', err);
      return false;
    }
  }, [entityType, entityId]);

  // Set all tags (replace existing)
  const setEntityTags = useCallback(async (
    newTags: (string | Tag)[],
    tagCategory: Tag['category'] = 'topic'
  ) => {
    if (!entityId) return [];

    try {
      setError(null);
      const updatedTags = await unifiedTagService.setTagsForEntity(
        entityType,
        entityId,
        newTags,
        tagCategory
      );
      
      setTags(updatedTags);
      return updatedTags;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to set tags');
      console.error('Error setting tags:', err);
      return [];
    }
  }, [entityType, entityId]);

  // Search for tags
  const searchTags = useCallback(async (
    query: string,
    searchCategory?: Tag['category']
  ) => {
    try {
      setError(null);
      return await unifiedTagService.searchTags(query, searchCategory || category);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to search tags');
      console.error('Error searching tags:', err);
      return [];
    }
  }, [category]);

  // Get tag recommendations
  const getRecommendedTags = useCallback(async (
    text?: string,
    recommendLimit?: number
  ) => {
    try {
      setError(null);
      const existingTagIds = tags.map(tag => tag.id);
      
      return await unifiedTagService.recommendTags({
        entityType,
        text,
        category,
        limit: recommendLimit || limit,
        existingTags: existingTagIds
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to get tag recommendations');
      console.error('Error getting tag recommendations:', err);
      return [];
    }
  }, [entityType, category, limit, tags]);

  // Create a new tag
  const createTag = useCallback(async (
    name: string,
    tagCategory: Tag['category'] = 'topic',
    color?: string,
    description?: string
  ) => {
    try {
      setError(null);
      const newTag = await unifiedTagService.createTag(
        name,
        tagCategory,
        color,
        description
      );
      
      // Add to available tags if it matches the current category filter
      if (!category || newTag.category === category) {
        setAvailableTags(prev => [...prev.filter(t => t.id !== newTag.id), newTag]);
      }
      
      return newTag;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create tag');
      console.error('Error creating tag:', err);
      return null;
    }
  }, [category]);

  // Import legacy tags
  const importLegacyTags = useCallback(async (
    legacyTags: any[],
    importCategory: Tag['category'] = 'topic'
  ) => {
    if (!entityId) return [];

    try {
      setError(null);
      const importedTags = await unifiedTagService.importLegacyTags(
        legacyTags,
        entityType,
        entityId,
        importCategory
      );
      
      setTags(prev => {
        // Merge with existing tags, avoiding duplicates
        const existingIds = new Set(prev.map(t => t.id));
        const newTags = importedTags.filter(t => !existingIds.has(t.id));
        return [...prev, ...newTags];
      });
      
      return importedTags;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import legacy tags');
      console.error('Error importing legacy tags:', err);
      return [];
    }
  }, [entityType, entityId]);

  // Load data on initial render and when dependencies change
  useEffect(() => {
    loadAvailableTags();
  }, [loadAvailableTags]);

  useEffect(() => {
    if (entityId) {
      loadEntityTags();
    }
  }, [entityId, loadEntityTags]);

  return {
    tags,
    availableTags,
    isLoading,
    error,
    addTag,
    removeTag,
    setTags: setEntityTags,
    searchTags,
    getRecommendedTags,
    createTag,
    importLegacyTags,
    refresh: loadEntityTags
  };
}
