import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Icons } from '@/components/ui/icons';
import { StatusBadge } from '@/components/ui/status-badge';
import { cn } from '@/lib/utils';
import { ProposalStatus } from '@/types/proposals';

interface ProposalToolbarProps {
  status: ProposalStatus;
  onStatusChange: (status: ProposalStatus) => void;
  onSave: () => void;
  onExport: () => void;
  onShowCollaborators: () => void;
  onShowVersions: () => void;
  onShowAIAssistant: () => void;
  isSaving: boolean;
  className?: string;
}

export function ProposalToolbar({
  status,
  onStatusChange,
  onSave,
  onExport,
  onShowCollaborators,
  onShowVersions,
  onShowAIAssistant,
  isSaving,
  className,
}: ProposalToolbarProps) {
  return (
    <div className={cn('flex items-center justify-between border-b px-4 py-2', className)}>
      <div className="flex items-center space-x-2">
        <Button
          variant="outline"
          size="sm"
          onClick={onSave}
          disabled={isSaving}
          data-testid="save-button"
        >
          {isSaving ? (
            <>
              <Icons.spinner className="mr-2 h-4 w-4 animate-spin" />
              Saving...
            </>
          ) : (
            <>
              <Icons.save className="mr-2 h-4 w-4" />
              Save
            </>
          )}
        </Button>
        
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm">
              <StatusBadge status={status} className="mr-2" />
              <Icons.chevronDown className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem onClick={() => onStatusChange('draft')}>
              <StatusBadge status="draft" className="mr-2" />
              Draft
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onStatusChange('in_review')}>
              <StatusBadge status="in_review" className="mr-2" />
              In Review
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onStatusChange('published')}>
              <StatusBadge status="published" className="mr-2" />
              Publish
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onStatusChange('archived')}>
              <StatusBadge status="archived" className="mr-2" />
              Archive
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        
        <Button 
          variant="outline" 
          size="sm" 
          onClick={onExport}
          data-testid="export-button"
        >
          <Icons.download className="mr-2 h-4 w-4" />
          Export
        </Button>
      </div>
      
      <div className="flex items-center space-x-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={onShowAIAssistant}
          className="hidden md:flex"
          data-testid="ai-assistant-button"
        >
          <Icons.bot className="mr-2 h-4 w-4" />
          AI Assistant
        </Button>
        
        <Button
          variant="ghost"
          size="sm"
          onClick={onShowCollaborators}
          data-testid="collaborators-button"
        >
          <Icons.users className="mr-2 h-4 w-4" />
          <span className="hidden md:inline">Collaborators</span>
        </Button>
        
        <Button
          variant="ghost"
          size="sm"
          onClick={onShowVersions}
          data-testid="versions-button"
        >
          <Icons.history className="mr-2 h-4 w-4" />
          <span className="hidden md:inline">Version History</span>
        </Button>
      </div>
    </div>
  );
}
