'use client';

import { useState, useEffect, useRef } from 'react';
import { Tag, TagReference } from '@/lib/tags/tag.model';
import { useTags } from '@/lib/tags/use-tags';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { TagIcon, X, Plus, Check } from 'lucide-react';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';

const VALID_ENTITY_TYPES = [
  'user', 'proposal', 'poll', 'event', 'comment',
  'document', 'project', 'organization', 'other',
] as const;

interface UnifiedTagManagerProps {
  entityType: string;
  entityId?: string;
  category?: string;
  maxTags?: number;
  readOnly?: boolean;
  showTagCount?: boolean;
  onTagsChange?: (tags: Tag[]) => void;
  className?: string;
  placeholder?: string;
  emptyMessage?: string;
}

export function UnifiedTagManager({
  entityType,
  entityId,
  category,
  maxTags = 10,
  readOnly = false,
  showTagCount = true,
  onTagsChange,
  className = '',
  placeholder = 'Add tags...',
  emptyMessage = 'No tags found',
}: UnifiedTagManagerProps) {
  const [open, setOpen] = useState(false);
  const [inputValue, setInputValue] = useState('');
  const [suggestions, setSuggestions] = useState<Tag[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  const {
    tags,
    availableTags,
    isLoading,
    addTag,
    removeTag,
    searchTags,
    getRecommendedTags,
    createTag,
  } = useTags({
    // Callers pass loose display scopes ('feed', 'search', 'demo') that are
    // not tag-entity types — fall back to 'other' for anything unrecognized.
    entityType: (VALID_ENTITY_TYPES as readonly string[]).includes(entityType)
      ? (entityType as TagReference['entityType'])
      : 'other',
    entityId,
    category: category as Tag['category'],
  });

  // Notify parent component when tags change
  useEffect(() => {
    if (onTagsChange) {
      onTagsChange(tags);
    }
  }, [tags, onTagsChange]);

  // Update suggestions when input changes
  useEffect(() => {
    const updateSuggestions = async () => {
      if (!inputValue.trim()) {
        // Show recommended tags when input is empty
        const recommended = await getRecommendedTags();
        setSuggestions(recommended);
        return;
      }

      // Search for tags matching input
      const results = await searchTags(inputValue);
      setSuggestions(results);
    };

    updateSuggestions();
  }, [inputValue, getRecommendedTags, searchTags]);

  // Handle tag selection
  const handleSelectTag = async (selectedTag: Tag) => {
    if (tags.length >= maxTags) {
      return;
    }

    await addTag(selectedTag.id, selectedTag.category);
    setInputValue('');
    setOpen(false);
  };

  // Handle tag creation
  const handleCreateTag = async () => {
    if (!inputValue.trim() || tags.length >= maxTags) {
      return;
    }

    const newTag = await createTag(
      inputValue.trim(),
      category as Tag['category']
    );
    
    if (newTag) {
      await addTag(newTag.id, newTag.category);
      setInputValue('');
      setOpen(false);
    }
  };

  // Handle tag removal
  const handleRemoveTag = async (tagId: string) => {
    await removeTag(tagId);
  };

  // Get tag color class or default
  const getTagColorClass = (tag: Tag) => {
    return tag.color || 'bg-gray-100 text-gray-800';
  };

  return (
    <div className={`space-y-2 ${className}`}>
      <div className="flex flex-wrap gap-2 mb-2">
        {tags.length === 0 && (
          <div className="text-sm text-muted-foreground italic">
            No tags added
          </div>
        )}
        
        {tags.map((tag) => (
          <Badge
            key={tag.id}
            className={`${getTagColorClass(tag)} flex items-center gap-1 px-2 py-1`}
            variant="outline"
          >
            <TagIcon className="h-3 w-3" />
            <span>{tag.name}</span>
            {!readOnly && (
              <X
                className="h-3 w-3 cursor-pointer"
                onClick={() => handleRemoveTag(tag.id)}
              />
            )}
          </Badge>
        ))}
        
        {showTagCount && tags.length > 0 && (
          <span className="text-xs text-muted-foreground mt-1">
            {tags.length} / {maxTags}
          </span>
        )}
      </div>

      {!readOnly && (
        <div className="flex gap-2">
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                className="flex items-center gap-1"
                disabled={tags.length >= maxTags}
              >
                <TagIcon className="h-4 w-4" />
                <span>{placeholder}</span>
              </Button>
            </PopoverTrigger>
            <PopoverContent className="p-0 w-[300px]" align="start">
              <Command>
                <CommandInput
                  placeholder="Search or create tag..."
                  value={inputValue}
                  onValueChange={setInputValue}
                  ref={inputRef}
                />
                <CommandList>
                  <CommandEmpty>
                    {inputValue.trim() ? (
                      <div className="flex flex-col items-center justify-center p-4">
                        <p className="text-sm text-muted-foreground mb-2">
                          No tags found. Create new tag?
                        </p>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={handleCreateTag}
                          className="flex items-center gap-1"
                        >
                          <Plus className="h-4 w-4" />
                          <span>Create "{inputValue}"</span>
                        </Button>
                      </div>
                    ) : (
                      <p className="p-2 text-sm text-muted-foreground">
                        {emptyMessage}
                      </p>
                    )}
                  </CommandEmpty>
                  <CommandGroup heading="Suggestions">
                    {suggestions.map((tag) => {
                      const isSelected = tags.some((t) => t.id === tag.id);
                      return (
                        <CommandItem
                          key={tag.id}
                          value={tag.name}
                          onSelect={() => !isSelected && handleSelectTag(tag)}
                          disabled={isSelected}
                          className={isSelected ? 'opacity-50' : ''}
                        >
                          <div className="flex items-center gap-2 w-full">
                            <Badge
                              className={`${getTagColorClass(tag)} h-2 w-2 rounded-full p-0`}
                            />
                            <span>{tag.name}</span>
                            {tag.category !== 'topic' && (
                              <Badge variant="outline" className="ml-auto text-xs">
                                {tag.category}
                              </Badge>
                            )}
                            {isSelected && (
                              <Check className="h-4 w-4 ml-auto" />
                            )}
                          </div>
                        </CommandItem>
                      );
                    })}
                  </CommandGroup>
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>

          {inputValue.trim() && (
            <Button
              size="sm"
              variant="outline"
              onClick={handleCreateTag}
              disabled={tags.length >= maxTags}
            >
              <Plus className="h-4 w-4 mr-1" />
              Create
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

