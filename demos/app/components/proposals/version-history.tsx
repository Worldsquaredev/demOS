'use client';

import React, { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { History, Check, X, User, Eye, ArrowLeft } from 'lucide-react';
import { format } from 'date-fns';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { VersionDiffView } from './version-diff-view';

export type User = {
  id: string;
  name: string;
  email: string;
  avatar?: string;
};

type Version = {
  id: string;
  version: number;
  content: string;
  updatedAt: Date;
  updatedBy: User;
};

interface VersionHistoryProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  versions: Version[];
  onRestore: (versionId: string) => Promise<boolean>;
  currentVersionId?: string;
}

export function VersionHistory({
  open,
  onOpenChange,
  versions,
  onRestore,
  currentVersionId,
}: VersionHistoryProps) {
  const [isRestoring, setIsRestoring] = useState<string | null>(null);
  const [comparisonMode, setComparisonMode] = useState<'list' | 'diff'>('list');
  const [comparisonVersions, setComparisonVersions] = useState<{
    oldVersion: Version | null;
    newVersion: Version | null;
  }>({ oldVersion: null, newVersion: null });

  const handleRestore = async (versionId: string) => {
    try {
      setIsRestoring(versionId);
      const success = await onRestore(versionId);
      if (success) {
        onOpenChange(false);
      }
    } finally {
      setIsRestoring(null);
    }
  };

  // Handle viewing diff between versions
  const handleViewDiff = (versionId: string) => {
    // Find the selected version and the next older version
    const selectedVersionIndex = versions.findIndex(v => v.id === versionId);
    
    if (selectedVersionIndex >= 0 && selectedVersionIndex < versions.length - 1) {
      const newVersion = versions[selectedVersionIndex];
      const oldVersion = versions[selectedVersionIndex + 1];
      
      setComparisonVersions({ oldVersion, newVersion });
      setComparisonMode('diff');
    }
  };
  
  // Handle going back to list view
  const handleBackToList = () => {
    setComparisonMode('list');
    setComparisonVersions({ oldVersion: null, newVersion: null });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {comparisonMode === 'diff' ? (
              <Button 
                variant="ghost" 
                size="sm" 
                className="mr-2"
                onClick={handleBackToList}
              >
                <ArrowLeft className="h-4 w-4 mr-1" />
                Back to list
              </Button>
            ) : (
              <History className="h-5 w-5" />
            )}
            {comparisonMode === 'list' ? 'Version History' : 'Version Comparison'}
          </DialogTitle>
        </DialogHeader>
        
        {comparisonMode === 'list' ? (
          <div className="space-y-4">
            {versions.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                No version history available
              </div>
            ) : (
              <div className="space-y-4">
                {versions.map((version, index) => (
                  <div 
                    key={version.id}
                    className={`p-4 rounded-lg border ${
                      version.id === currentVersionId 
                        ? 'bg-primary/5 border-primary' 
                        : 'bg-background hover:bg-muted/50'
                    }`}
                  >
                    <div className="flex justify-between items-start">
                      <div className="flex items-center gap-3">
                        <Avatar className="h-8 w-8">
                          <AvatarImage src={version.updatedBy.avatar} alt={version.updatedBy.name} />
                          <AvatarFallback>
                            {version.updatedBy.name.charAt(0).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <div>
                          <p className="font-medium">{version.updatedBy.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {format(new Date(version.updatedAt), 'MMM d, yyyy h:mm a')}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-mono bg-muted px-2 py-1 rounded">
                          v{version.version}
                        </span>
                        
                        {/* Compare button - only show if there's a previous version to compare with */}
                        {index < versions.length - 1 && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleViewDiff(version.id)}
                          >
                            <Eye className="h-3 w-3 mr-1" />
                            Compare
                          </Button>
                        )}
                        
                        {version.id === currentVersionId ? (
                          <span className="inline-flex items-center gap-1 text-xs text-green-600 bg-green-50 px-2 py-1 rounded">
                            <Check className="h-3 w-3" /> Current
                          </span>
                        ) : (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleRestore(version.id)}
                            disabled={isRestoring === version.id}
                          >
                            {isRestoring === version.id ? 'Restoring...' : 'Restore'}
                          </Button>
                        )}
                      </div>
                    </div>
                    {version.id === currentVersionId && (
                      <div className="mt-2 text-xs text-muted-foreground">
                        This is the current version of the document.
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div>
            {comparisonVersions.oldVersion && comparisonVersions.newVersion && (
              <VersionDiffView
                oldVersion={comparisonVersions.oldVersion}
                newVersion={comparisonVersions.newVersion}
                viewMode="side-by-side"
              />
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
