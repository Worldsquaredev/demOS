'use client';

import React, { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { 
  History, 
  Check, 
  X, 
  User, 
  Eye, 
  ArrowLeft, 
  Calendar, 
  Clock, 
  Search,
  ChevronDown,
  ChevronUp,
  Filter,
  RotateCcw
} from 'lucide-react';
import { format } from 'date-fns';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { VersionDiffView } from './version-diff-view';
import { User as UserType } from './version-history';

// version-history.tsx exports no Version type; the enhanced view
// needs these fields.
interface Version {
  id: string;
  version: number;
  content: string;
  updatedBy: { id: string; name: string; avatar?: string };
  updatedAt: string | Date;
  label?: string;
}
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Skeleton } from '@/components/ui/skeleton';
import { Separator } from '@/components/ui/separator';

interface VersionChange {
  type: 'added' | 'removed' | 'modified';
  description: string;
}

interface EnhancedVersion extends Version {
  changes?: VersionChange[];
  summary?: string;
}

interface EnhancedVersionHistoryProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  versions: EnhancedVersion[];
  onRestore: (versionId: string) => Promise<boolean>;
  currentVersionId?: string;
  isLoading?: boolean;
}

export function EnhancedVersionHistory({
  open,
  onOpenChange,
  versions,
  onRestore,
  currentVersionId,
  isLoading = false,
}: EnhancedVersionHistoryProps) {
  // State
  const [isRestoring, setIsRestoring] = useState<string | null>(null);
  const [comparisonMode, setComparisonMode] = useState<'list' | 'diff' | 'timeline'>('list');
  const [comparisonVersions, setComparisonVersions] = useState<{
    oldVersion: EnhancedVersion | null;
    newVersion: EnhancedVersion | null;
  }>({ oldVersion: null, newVersion: null });
  const [searchQuery, setSearchQuery] = useState('');
  const [filterBy, setFilterBy] = useState<'all' | 'user' | 'date'>('all');
  const [filterValue, setFilterValue] = useState<string>('');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [expandedVersions, setExpandedVersions] = useState<string[]>([]);
  
  // Filtered and sorted versions
  const filteredVersions = versions
    .filter(version => {
      // Apply search filter
      if (searchQuery) {
        const query = searchQuery.toLowerCase();
        const contentMatch = version.content.toLowerCase().includes(query);
        const userMatch = version.updatedBy.name.toLowerCase().includes(query);
        const summaryMatch = version.summary?.toLowerCase().includes(query);
        
        if (!contentMatch && !userMatch && !summaryMatch) {
          return false;
        }
      }
      
      // Apply user filter
      if (filterBy === 'user' && filterValue) {
        if (version.updatedBy.id !== filterValue) {
          return false;
        }
      }
      
      // Apply date filter
      if (filterBy === 'date' && filterValue) {
        const versionDate = format(new Date(version.updatedAt), 'yyyy-MM-dd');
        if (versionDate !== filterValue) {
          return false;
        }
      }
      
      return true;
    })
    .sort((a, b) => {
      // Sort by version number
      if (sortDirection === 'asc') {
        return a.version - b.version;
      } else {
        return b.version - a.version;
      }
    });
  
  // Get unique users and dates for filters
  const uniqueUsers = [...new Map(versions.map(v => [v.updatedBy.id, v.updatedBy])).values()];
  const uniqueDates = [...new Set(versions.map(v => format(new Date(v.updatedAt), 'yyyy-MM-dd')))];
  
  // Handle restore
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
  
  // Handle comparing any two versions
  const handleCompareVersions = (version1Id: string, version2Id: string) => {
    const version1 = versions.find(v => v.id === version1Id);
    const version2 = versions.find(v => v.id === version2Id);
    
    if (version1 && version2) {
      setComparisonVersions({ 
        oldVersion: version2.version < version1.version ? version2 : version1, 
        newVersion: version2.version > version1.version ? version2 : version1 
      });
      setComparisonMode('diff');
    }
  };
  
  // Handle going back to list view
  const handleBackToList = () => {
    setComparisonMode('list');
    setComparisonVersions({ oldVersion: null, newVersion: null });
  };
  
  // Toggle version details expansion
  const toggleVersionExpansion = (versionId: string) => {
    if (expandedVersions.includes(versionId)) {
      setExpandedVersions(expandedVersions.filter(id => id !== versionId));
    } else {
      setExpandedVersions([...expandedVersions, versionId]);
    }
  };
  
  // Reset filters
  const resetFilters = () => {
    setSearchQuery('');
    setFilterBy('all');
    setFilterValue('');
  };
  
  // Render version item
  const renderVersionItem = (version: EnhancedVersion, index: number) => {
    const isExpanded = expandedVersions.includes(version.id);
    const isCurrentVersion = version.id === currentVersionId;
    
    return (
      <div 
        key={version.id}
        className={`p-4 rounded-lg border ${
          isCurrentVersion 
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
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Clock className="h-3 w-3" />
                {format(new Date(version.updatedAt), 'MMM d, yyyy h:mm a')}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-mono bg-muted px-2 py-1 rounded">
              v{version.version}
            </span>
            
            {/* Compare button - only show if there's a previous version to compare with */}
            {index < versions.length - 1 && (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleViewDiff(version.id)}
                    >
                      <Eye className="h-3 w-3 mr-1" />
                      Compare
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    Compare with previous version
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}
            
            {isCurrentVersion ? (
              <span className="inline-flex items-center gap-1 text-xs text-green-600 bg-green-50 px-2 py-1 rounded">
                <Check className="h-3 w-3" /> Current
              </span>
            ) : (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleRestore(version.id)}
                      disabled={isRestoring === version.id}
                    >
                      <RotateCcw className="h-3 w-3 mr-1" />
                      {isRestoring === version.id ? 'Restoring...' : 'Restore'}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    Restore this version
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}
            
            <Button
              variant="ghost"
              size="sm"
              onClick={() => toggleVersionExpansion(version.id)}
            >
              {isExpanded ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </Button>
          </div>
        </div>
        
        {/* Version details when expanded */}
        {isExpanded && (
          <div className="mt-4 space-y-3 pl-11">
            {version.summary && (
              <div>
                <p className="text-sm font-medium">Summary:</p>
                <p className="text-sm text-muted-foreground">{version.summary}</p>
              </div>
            )}
            
            {version.changes && version.changes.length > 0 && (
              <div>
                <p className="text-sm font-medium">Changes:</p>
                <ul className="space-y-1 mt-1">
                  {version.changes.map((change, i) => (
                    <li 
                      key={i} 
                      className={`text-xs flex items-center gap-1 ${
                        change.type === 'added' 
                          ? 'text-green-600' 
                          : change.type === 'removed' 
                            ? 'text-red-600' 
                            : 'text-amber-600'
                      }`}
                    >
                      {change.type === 'added' && <span>+</span>}
                      {change.type === 'removed' && <span>-</span>}
                      {change.type === 'modified' && <span>~</span>}
                      {change.description}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            
            {isCurrentVersion && (
              <div className="text-xs text-muted-foreground">
                This is the current version of the document.
              </div>
            )}
          </div>
        )}
      </div>
    );
  };
  
  // Render timeline view
  const renderTimelineView = () => {
    return (
      <div className="relative pl-8 pt-4">
        {/* Timeline line */}
        <div className="absolute left-4 top-0 bottom-0 w-0.5 bg-muted"></div>
        
        {/* Timeline items */}
        <div className="space-y-8">
          {filteredVersions.map((version, index) => (
            <div key={version.id} className="relative">
              {/* Timeline dot */}
              <div 
                className={`absolute -left-4 w-8 h-8 rounded-full flex items-center justify-center ${
                  version.id === currentVersionId 
                    ? 'bg-primary text-primary-foreground' 
                    : 'bg-muted'
                }`}
              >
                {version.id === currentVersionId ? (
                  <Check className="h-4 w-4" />
                ) : (
                  <span className="text-xs font-medium">{version.version}</span>
                )}
              </div>
              
              {/* Timeline content */}
              <div className="bg-background border rounded-lg p-4">
                <div className="flex justify-between items-start">
                  <div>
                    <div className="flex items-center gap-2">
                      <Avatar className="h-6 w-6">
                        <AvatarImage src={version.updatedBy.avatar} alt={version.updatedBy.name} />
                        <AvatarFallback>
                          {version.updatedBy.name.charAt(0).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <span className="font-medium">{version.updatedBy.name}</span>
                      {version.id === currentVersionId && (
                        <Badge variant="outline" className="text-green-600 bg-green-50">
                          Current
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      {format(new Date(version.updatedAt), 'MMM d, yyyy h:mm a')}
                    </p>
                    
                    {version.summary && (
                      <p className="text-sm mt-2">{version.summary}</p>
                    )}
                  </div>
                  
                  <div className="flex gap-2">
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
                    
                    {version.id !== currentVersionId && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleRestore(version.id)}
                        disabled={isRestoring === version.id}
                      >
                        <RotateCcw className="h-3 w-3 mr-1" />
                        {isRestoring === version.id ? 'Restoring...' : 'Restore'}
                      </Button>
                    )}
                  </div>
                </div>
                
                {version.changes && version.changes.length > 0 && (
                  <div className="mt-3">
                    <p className="text-xs font-medium">Changes:</p>
                    <ul className="space-y-1 mt-1">
                      {version.changes.map((change, i) => (
                        <li 
                          key={i} 
                          className={`text-xs flex items-center gap-1 ${
                            change.type === 'added' 
                              ? 'text-green-600' 
                              : change.type === 'removed' 
                                ? 'text-red-600' 
                                : 'text-amber-600'
                          }`}
                        >
                          {change.type === 'added' && <span>+</span>}
                          {change.type === 'removed' && <span>-</span>}
                          {change.type === 'modified' && <span>~</span>}
                          {change.description}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[90vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {comparisonMode !== 'list' ? (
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
            {comparisonMode === 'list' 
              ? 'Version History' 
              : comparisonMode === 'diff' 
                ? 'Version Comparison' 
                : 'Timeline View'
            }
          </DialogTitle>
        </DialogHeader>
        
        {isLoading ? (
          <div className="space-y-4 p-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : comparisonMode === 'list' ? (
          <>
            {/* Filters and controls */}
            <div className="flex flex-col gap-4 p-4 pb-0">
              <div className="flex flex-wrap gap-4">
                <div className="flex-1 min-w-[200px]">
                  <Input
                    placeholder="Search versions..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full"
                    
                  />
                </div>
                
                <div className="flex gap-2">
                  <Select value={filterBy} onValueChange={(value: any) => setFilterBy(value)}>
                    <SelectTrigger className="w-[120px]">
                      <SelectValue placeholder="Filter by" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All</SelectItem>
                      <SelectItem value="user">User</SelectItem>
                      <SelectItem value="date">Date</SelectItem>
                    </SelectContent>
                  </Select>
                  
                  {filterBy === 'user' && (
                    <Select value={filterValue} onValueChange={setFilterValue}>
                      <SelectTrigger className="w-[150px]">
                        <SelectValue placeholder="Select user" />
                      </SelectTrigger>
                      <SelectContent>
                        {uniqueUsers.map(user => (
                          <SelectItem key={user.id} value={user.id}>
                            {user.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  
                  {filterBy === 'date' && (
                    <Select value={filterValue} onValueChange={setFilterValue}>
                      <SelectTrigger className="w-[150px]">
                        <SelectValue placeholder="Select date" />
                      </SelectTrigger>
                      <SelectContent>
                        {uniqueDates.map(date => (
                          <SelectItem key={date} value={date}>
                            {format(new Date(date), 'MMM d, yyyy')}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  
                  <Button 
                    variant="ghost" 
                    size="icon"
                    onClick={() => setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc')}
                    title={`Sort ${sortDirection === 'asc' ? 'newest first' : 'oldest first'}`}
                  >
                    {sortDirection === 'asc' ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </Button>
                  
                  {(searchQuery || filterBy !== 'all') && (
                    <Button 
                      variant="ghost" 
                      size="sm"
                      onClick={resetFilters}
                    >
                      <X className="h-4 w-4 mr-1" />
                      Clear
                    </Button>
                  )}
                </div>
              </div>
              
              <Tabs defaultValue="list" className="w-full">
                <TabsList>
                  <TabsTrigger value="list" onClick={() => setComparisonMode('list')}>List View</TabsTrigger>
                  <TabsTrigger value="timeline" onClick={() => setComparisonMode('timeline')}>Timeline</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
            
            <Separator className="my-2" />
            
            {/* Version list */}
            <ScrollArea className="flex-1 px-4">
              {filteredVersions.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  {versions.length === 0 
                    ? 'No version history available' 
                    : 'No versions match your filters'
                  }
                </div>
              ) : (comparisonMode as string) === 'timeline' ? (
                renderTimelineView()
              ) : (
                <div className="space-y-4 pb-4">
                  {filteredVersions.map((version, index) => 
                    renderVersionItem(version, index)
                  )}
                </div>
              )}
            </ScrollArea>
          </>
        ) : (
          <div className="flex-1 overflow-auto p-4">
            {comparisonVersions.oldVersion && comparisonVersions.newVersion && (
              <VersionDiffView
                oldVersion={comparisonVersions.oldVersion as any}
                newVersion={comparisonVersions.newVersion as any}
                viewMode="side-by-side"
              />
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

