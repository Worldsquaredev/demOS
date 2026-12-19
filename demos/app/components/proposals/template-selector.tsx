'use client';

import { useState, useCallback } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Search, X, Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getTemplates } from '@/lib/templates/proposal-templates';

type Template = {
  id: string;
  name: string;
  description: string;
  icon: string;
  tags: string[];
};

type TemplateSelectorProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectTemplate: (templateId: string) => void;
  selectedTemplateId?: string;
};

export function TemplateSelector({
  open,
  onOpenChange,
  onSelectTemplate,
  selectedTemplateId,
}: TemplateSelectorProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);

  // Get all templates, filtered by search query and selected tag
  const templates = getTemplates(selectedTag || undefined).filter(
    (template) =>
      template.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      template.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
      template.tags.some((tag) =>
        tag.toLowerCase().includes(searchQuery.toLowerCase())
      )
  );

  // Get all unique tags from templates
  const allTags = Array.from(
    new Set(
      getTemplates()
        .flatMap((template) => template.tags)
        .filter((tag): tag is string => !!tag)
    )
  ).sort();

  const handleSelectTemplate = useCallback(
    (templateId: string) => {
      onSelectTemplate(templateId);
      onOpenChange(false);
      setSearchQuery('');
      setSelectedTag(null);
    },
    [onOpenChange, onSelectTemplate]
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[80vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Choose a Template</DialogTitle>
          <DialogDescription>
            Select a template to get started with your proposal
          </DialogDescription>
        </DialogHeader>

        <div className="relative mb-4">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Search templates..."
            className="pl-9"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <Button
              variant="ghost"
              size="icon"
              className="absolute right-2 top-1/2 h-6 w-6 -translate-y-1/2 rounded-full"
              onClick={() => setSearchQuery('')}
            >
              <X className="h-4 w-4" />
              <span className="sr-only">Clear search</span>
            </Button>
          )}
        </div>

        <div className="flex gap-2 mb-4 flex-wrap">
          <Button
            variant={!selectedTag ? 'default' : 'outline'}
            size="sm"
            onClick={() => setSelectedTag(null)}
          >
            All Templates
          </Button>
          {allTags.map((tag) => (
            <Button
              key={tag}
              variant={selectedTag === tag ? 'default' : 'outline'}
              size="sm"
              onClick={() =>
                setSelectedTag(selectedTag === tag ? null : tag)
              }
            >
              {tag.charAt(0).toUpperCase() + tag.slice(1)}
            </Button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 overflow-y-auto pr-2 -mr-2">
          {templates.length > 0 ? (
            templates.map((template) => (
              <div
                key={template.id}
                className={cn(
                  'border rounded-lg p-4 flex flex-col h-full cursor-pointer hover:border-primary transition-colors',
                  selectedTemplateId === template.id && 'border-primary ring-2 ring-primary/20'
                )}
                onClick={() => handleSelectTemplate(template.id)}
              >
                <div className="flex items-start justify-between">
                  <div className="text-2xl mb-2">{template.icon}</div>
                  {selectedTemplateId === template.id && (
                    <div className="bg-primary text-primary-foreground rounded-full p-1">
                      <Check className="h-3 w-3" />
                    </div>
                  )}
                </div>
                <h3 className="font-medium mb-1">{template.name}</h3>
                <p className="text-sm text-muted-foreground flex-1">
                  {template.description}
                </p>
                <div className="mt-3 flex flex-wrap gap-1">
                  {template.tags.slice(0, 3).map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 bg-secondary text-secondary-foreground hover:bg-secondary/80"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedTag(tag);
                      }}
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            ))
          ) : (
            <div className="col-span-full text-center py-8 text-muted-foreground">
              No templates found matching your search.
            </div>
          )}
        </div>

        <div className="flex justify-end pt-4 border-t mt-4">
          <Button
            variant="outline"
            onClick={() => {
              onOpenChange(false);
              setSearchQuery('');
              setSelectedTag(null);
            }}
          >
            Cancel
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default TemplateSelector;
