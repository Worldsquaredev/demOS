import React, { useMemo } from 'react';
// @ts-expect-error — the 'diff' package ships no type declarations
import { diffLines } from 'diff';

// The 'diff' package ships no type declarations — local equivalent of its
// Change type (value + added/removed flags, count).
interface Change {
  value: string;
  added?: boolean;
  removed?: boolean;
  count?: number;
}
import { Card, CardContent } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { format } from 'date-fns';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { User } from './version-history';

export interface Version {
  id: string;
  version: number;
  content: string;
  updatedAt: Date;
  updatedBy: User;
}

interface VersionDiffViewProps {
  oldVersion: Version;
  newVersion: Version;
  viewMode?: 'side-by-side' | 'unified';
}

export function VersionDiffView({
  oldVersion,
  newVersion,
  viewMode = 'side-by-side',
}: VersionDiffViewProps) {
  // Calculate diff between versions
  const diff = useMemo<Change[]>(() => {
    return diffLines(oldVersion.content, newVersion.content) as Change[];
  }, [oldVersion.content, newVersion.content]);

  // Split diff into added, removed, and unchanged parts
  const { added, removed, unchanged } = useMemo(() => {
    const added: Change[] = [];
    const removed: Change[] = [];
    const unchanged: Change[] = [];

    diff.forEach((part) => {
      if (part.added) {
        added.push(part);
      } else if (part.removed) {
        removed.push(part);
      } else {
        unchanged.push(part);
      }
    });

    return { added, removed, unchanged };
  }, [diff]);

  // Format version date
  const formatVersionDate = (date: Date) => {
    return format(new Date(date), 'MMM d, yyyy h:mm a');
  };

  // Render version header
  const renderVersionHeader = (version: Version) => (
    <div className="flex items-center gap-2 mb-2">
      <Avatar className="h-6 w-6">
        <AvatarImage src={version.updatedBy.avatar} alt={version.updatedBy.name} />
        <AvatarFallback>
          {version.updatedBy.name.charAt(0).toUpperCase()}
        </AvatarFallback>
      </Avatar>
      <div>
        <div className="text-sm font-medium">v{version.version}</div>
        <div className="text-xs text-muted-foreground">
          {formatVersionDate(version.updatedAt)} by {version.updatedBy.name}
        </div>
      </div>
    </div>
  );

  // Render side-by-side diff
  const renderSideBySideDiff = () => {
    // Create line-by-line arrays for both versions
    const oldLines: { content: string; type: 'unchanged' | 'removed' | 'added' }[] = [];
    const newLines: { content: string; type: 'unchanged' | 'removed' | 'added' }[] = [];

    // Process the diff to create aligned line arrays
    diff.forEach((part) => {
      const lines = part.value.split('\n').filter((line, i, arr) => {
        // Keep all lines except the last one if it's empty and at the end of the array
        return i < arr.length - 1 || line !== '';
      });

      if (part.added) {
        // Add empty lines to old version to maintain alignment
        oldLines.push(...lines.map(() => ({ content: '', type: 'unchanged' as const })));
        // Add new lines to new version
        newLines.push(...lines.map(line => ({ content: line, type: 'added' as const })));
      } else if (part.removed) {
        // Add removed lines to old version
        oldLines.push(...lines.map(line => ({ content: line, type: 'removed' as const })));
        // Add empty lines to new version to maintain alignment
        newLines.push(...lines.map(() => ({ content: '', type: 'unchanged' as const })));
      } else {
        // Add unchanged lines to both versions
        oldLines.push(...lines.map(line => ({ content: line, type: 'unchanged' as const })));
        newLines.push(...lines.map(line => ({ content: line, type: 'unchanged' as const })));
      }
    });

    // Ensure both arrays have the same length
    const maxLength = Math.max(oldLines.length, newLines.length);
    while (oldLines.length < maxLength) {
      oldLines.push({ content: '', type: 'unchanged' });
    }
    while (newLines.length < maxLength) {
      newLines.push({ content: '', type: 'unchanged' });
    }

    return (
      <div className="grid grid-cols-2 gap-4">
        <div>
          {renderVersionHeader(oldVersion)}
          <Card>
            <CardContent className="p-0 overflow-hidden">
              <ScrollArea className="h-[500px] w-full">
                <pre className="p-4 text-xs font-mono">
                  {oldLines.map((line, i) => (
                    <div 
                      key={`old-${i}`}
                      className={`py-1 pl-2 ${
                        line.type === 'removed' 
                          ? 'bg-red-50 text-red-900 border-l-2 border-red-500' 
                          : ''
                      }`}
                    >
                      {line.content}
                    </div>
                  ))}
                </pre>
              </ScrollArea>
            </CardContent>
          </Card>
        </div>
        <div>
          {renderVersionHeader(newVersion)}
          <Card>
            <CardContent className="p-0 overflow-hidden">
              <ScrollArea className="h-[500px] w-full">
                <pre className="p-4 text-xs font-mono">
                  {newLines.map((line, i) => (
                    <div 
                      key={`new-${i}`}
                      className={`py-1 pl-2 ${
                        line.type === 'added' 
                          ? 'bg-green-50 text-green-900 border-l-2 border-green-500' 
                          : ''
                      }`}
                    >
                      {line.content}
                    </div>
                  ))}
                </pre>
              </ScrollArea>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  };

  // Render unified diff
  const renderUnifiedDiff = () => {
    return (
      <div>
        <div className="flex justify-between items-center mb-2">
          <div className="flex items-center gap-2">
            <Avatar className="h-6 w-6">
              <AvatarImage src={oldVersion.updatedBy.avatar} alt={oldVersion.updatedBy.name} />
              <AvatarFallback>
                {oldVersion.updatedBy.name.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <div>
              <div className="text-sm font-medium">v{oldVersion.version}</div>
              <div className="text-xs text-muted-foreground">
                {formatVersionDate(oldVersion.updatedAt)} by {oldVersion.updatedBy.name}
              </div>
            </div>
          </div>
          <div className="text-sm">→</div>
          <div className="flex items-center gap-2">
            <Avatar className="h-6 w-6">
              <AvatarImage src={newVersion.updatedBy.avatar} alt={newVersion.updatedBy.name} />
              <AvatarFallback>
                {newVersion.updatedBy.name.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <div>
              <div className="text-sm font-medium">v{newVersion.version}</div>
              <div className="text-xs text-muted-foreground">
                {formatVersionDate(newVersion.updatedAt)} by {newVersion.updatedBy.name}
              </div>
            </div>
          </div>
        </div>
        <Card>
          <CardContent className="p-0 overflow-hidden">
            <ScrollArea className="h-[500px] w-full">
              <pre className="p-4 text-xs font-mono">
                {diff.map((part, i) => (
                  <div 
                    key={i}
                    className={`${
                      part.added 
                        ? 'bg-green-50 text-green-900 border-l-2 border-green-500' 
                        : part.removed 
                          ? 'bg-red-50 text-red-900 border-l-2 border-red-500' 
                          : ''
                    }`}
                  >
                    {part.value.split('\n').map((line, j) => (
                      <div key={`${i}-${j}`} className="py-1 pl-2">
                        {line}
                      </div>
                    ))}
                  </div>
                ))}
              </pre>
            </ScrollArea>
          </CardContent>
        </Card>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <Tabs defaultValue={viewMode} className="w-full">
        <TabsList className="grid grid-cols-2">
          <TabsTrigger value="side-by-side">Side by Side</TabsTrigger>
          <TabsTrigger value="unified">Unified</TabsTrigger>
        </TabsList>
        <TabsContent value="side-by-side" className="mt-4">
          {renderSideBySideDiff()}
        </TabsContent>
        <TabsContent value="unified" className="mt-4">
          {renderUnifiedDiff()}
        </TabsContent>
      </Tabs>
    </div>
  );
}

