'use client';

import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { History } from 'lucide-react';
import { EnhancedVersionHistory } from './enhanced-version-history';
import { User } from './version-history';

export interface VersionChange {
  type: 'added' | 'removed' | 'modified';
  description: string;
}

export interface EnhancedVersion {
  id: string;
  version: number;
  content: string;
  updatedAt: Date;
  updatedBy: User;
  changes?: VersionChange[];
  summary?: string;
}

interface ProposalVersionHistoryProps {
  versions: EnhancedVersion[];
  onRestore: (versionId: string) => Promise<boolean>;
  currentVersionId?: string;
  buttonVariant?: 'default' | 'outline' | 'ghost' | 'link';
  buttonSize?: 'default' | 'sm' | 'lg' | 'icon';
  buttonClassName?: string;
}

export function ProposalVersionHistory({
  versions,
  onRestore,
  currentVersionId,
  buttonVariant = 'outline',
  buttonSize = 'sm',
  buttonClassName = '',
}: ProposalVersionHistoryProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  // Process versions to include change summaries if they don't already have them
  const processedVersions = versions.map((version, index) => {
    if (version.changes || version.summary) {
      return version;
    }

    // If this is the first version, there's no previous version to compare with
    if (index === versions.length - 1) {
      return {
        ...version,
        summary: 'Initial version',
      };
    }

    // Compare with previous version to generate a summary
    const prevVersion = versions[index + 1];
    const currentContent = version.content;
    const prevContent = prevVersion.content;

    // Simple change detection - this could be enhanced with more sophisticated diff analysis
    const contentLengthDiff = currentContent.length - prevContent.length;
    const contentChanged = currentContent !== prevContent;

    let summary = '';
    const changes: VersionChange[] = [];

    if (contentChanged) {
      if (contentLengthDiff > 0) {
        summary = `Added ${contentLengthDiff} characters`;
        changes.push({
          type: 'added',
          description: `Added content (${contentLengthDiff} characters)`,
        });
      } else if (contentLengthDiff < 0) {
        summary = `Removed ${Math.abs(contentLengthDiff)} characters`;
        changes.push({
          type: 'removed',
          description: `Removed content (${Math.abs(contentLengthDiff)} characters)`,
        });
      } else {
        summary = 'Modified content without changing length';
        changes.push({
          type: 'modified',
          description: 'Modified content without changing length',
        });
      }
    } else {
      summary = 'No content changes';
    }

    return {
      ...version,
      summary,
      changes,
    };
  });

  return (
    <>
      <Button
        variant={buttonVariant}
        size={buttonSize}
        onClick={() => setIsOpen(true)}
        className={buttonClassName}
      >
        <History className="h-4 w-4 mr-2" />
        Version History
      </Button>

      <EnhancedVersionHistory
        open={isOpen}
        onOpenChange={setIsOpen}
        versions={processedVersions}
        onRestore={onRestore}
        currentVersionId={currentVersionId}
        isLoading={isLoading}
      />
    </>
  );
}

