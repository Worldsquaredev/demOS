'use client';

import React, { useState, useEffect, useRef } from 'react';
import { X, Plus, Tag as TagIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

export interface Tag {
  id: string;
  name: string;
  color?: string;
}

interface TagManagerProps {
  tags: Tag[];
  onTagsChange: (tags: Tag[]) => void;
  readOnly?: boolean;
  className?: string;
  availableTags?: Tag[];
  maxTags?: number;
}

const DEFAULT_COLORS = [
  'bg-blue-100 text-blue-800 hover:bg-blue-200',
  'bg-green-100 text-green-800 hover:bg-green-200',
  'bg-yellow-100 text-yellow-800 hover:bg-yellow-200',
  'bg-red-100 text-red-800 hover:bg-red-200',
  'bg-purple-100 text-purple-800 hover:bg-purple-200',
  'bg-pink-100 text-pink-800 hover:bg-pink-200',
  'bg-indigo-100 text-indigo-800 hover:bg-indigo-200',
  'bg-gray-100 text-gray-800 hover:bg-gray-200',
];

export function TagManager({
  tags = [],
  onTagsChange,
  readOnly = false,
  className = '',
  availableTags = [],
  maxTags = 10,
}: TagManagerProps) {
  const [inputValue, setInputValue] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [filteredTags, setFilteredTags] = useState<Tag[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const suggestionsRef = useRef<HTMLDivElement>(null);

  // Filter available tags based on input
  useEffect(() => {
    if (inputValue.trim() === '') {
      setFilteredTags([]);
      return;
    }

    const filtered = availableTags.filter(
      tag => 
        tag.name.toLowerCase().includes(inputValue.toLowerCase()) && 
        !tags.some(existingTag => existingTag.id === tag.id)
    );
    setFilteredTags(filtered);
  }, [inputValue, availableTags, tags]);

  // Close suggestions on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        suggestionsRef.current && 
        !suggestionsRef.current.contains(event.target as Node) &&
        inputRef.current &&
        !inputRef.current.contains(event.target as Node)
      ) {
        setShowSuggestions(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const addTag = (tagName: string) => {
    if (tags.length >= maxTags) {
      return;
    }

    const trimmedTag = tagName.trim();
    if (trimmedTag === '' || tags.some(tag => tag.name.toLowerCase() === trimmedTag.toLowerCase())) {
      return;
    }

    // Check if tag exists in available tags
    const existingTag = availableTags.find(
      tag => tag.name.toLowerCase() === trimmedTag.toLowerCase()
    );

    if (existingTag) {
      onTagsChange([...tags, existingTag]);
    } else {
      // Create new tag with random color
      const randomColor = DEFAULT_COLORS[Math.floor(Math.random() * DEFAULT_COLORS.length)];
      const newTag: Tag = {
        id: `tag-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
        name: trimmedTag,
        color: randomColor,
      };
      onTagsChange([...tags, newTag]);
    }

    setInputValue('');
    setShowSuggestions(false);
  };

  const removeTag = (tagId: string) => {
    onTagsChange(tags.filter(tag => tag.id !== tagId));
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && inputValue) {
      e.preventDefault();
      addTag(inputValue);
    } else if (e.key === 'Backspace' && inputValue === '' && tags.length > 0) {
      removeTag(tags[tags.length - 1].id);
    }
  };

  const selectSuggestion = (tag: Tag) => {
    onTagsChange([...tags, tag]);
    setInputValue('');
    setShowSuggestions(false);
    inputRef.current?.focus();
  };

  return (
    <div className={cn('space-y-2', className)}>
      <div className="flex flex-wrap gap-2 mb-2">
        {tags.map(tag => (
          <Badge 
            key={tag.id} 
            className={cn(
              'flex items-center gap-1 px-2 py-1', 
              tag.color || 'bg-gray-100 text-gray-800 hover:bg-gray-200'
            )}
          >
            <span>{tag.name}</span>
            {!readOnly && (
              <button
                type="button"
                onClick={() => removeTag(tag.id)}
                className="ml-1 rounded-full hover:bg-gray-200 p-0.5"
                aria-label={`Remove ${tag.name} tag`}
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </Badge>
        ))}
      </div>

      {!readOnly && (
        <div className="relative">
          <div className="flex items-center border rounded-md px-2 py-1 focus-within:ring-1 focus-within:ring-primary">
            <TagIcon className="h-4 w-4 text-muted-foreground mr-2" />
            <Input
              ref={inputRef}
              type="text"
              value={inputValue}
              onChange={(e) => {
                setInputValue(e.target.value);
                setShowSuggestions(true);
              }}
              onFocus={() => setShowSuggestions(true)}
              onKeyDown={handleKeyDown}
              placeholder={tags.length >= maxTags ? "Max tags reached" : "Add tag..."}
              className="border-0 p-0 focus-visible:ring-0 focus-visible:ring-offset-0 h-8"
              disabled={tags.length >= maxTags}
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="p-0 h-6 w-6"
              onClick={() => addTag(inputValue)}
              disabled={!inputValue.trim() || tags.length >= maxTags}
            >
              <Plus className="h-4 w-4" />
            </Button>
          </div>

          {showSuggestions && filteredTags.length > 0 && (
            <div
              ref={suggestionsRef}
              className="absolute z-10 mt-1 w-full bg-white border rounded-md shadow-lg max-h-60 overflow-auto"
            >
              {filteredTags.map(tag => (
                <button
                  key={tag.id}
                  type="button"
                  className="w-full text-left px-3 py-2 hover:bg-gray-100 flex items-center gap-2"
                  onClick={() => selectSuggestion(tag)}
                >
                  <Badge 
                    className={cn(
                      'px-2 py-0.5', 
                      tag.color || 'bg-gray-100 text-gray-800'
                    )}
                  >
                    {tag.name}
                  </Badge>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="text-xs text-muted-foreground">
        {tags.length} of {maxTags} tags used
      </div>
    </div>
  );
}

export default TagManager;
