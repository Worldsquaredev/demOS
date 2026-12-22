'use client';

import React, { useCallback, useMemo, useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { RichTextEditor } from '@/components/ui/rich-text-editor';
import { MediaAttachmentManager, MediaAttachment } from './media-attachment-manager';
import { mediaAttachmentService } from '@/lib/proposals/media-attachment.service';
import { TagManager, Tag } from './tag-manager';
import { Plus, Trash2, ChevronDown, ChevronUp, FileText, Users, History, Save, Lock, Unlock, Tag as TagIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useToast } from '@/components/ui/use-toast';
import { useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';

type User = {
  id: string;
  name: string;
  email: string;
  image?: string | null;
};

type Section = {
  id: string;
  title: string;
  content: string;
  order: number;
  attachments?: MediaAttachment[];
  isExpanded: boolean;
  lockedBy?: string | null;
  lastUpdatedBy?: string;
  lastUpdatedAt?: Date | string;
};

type Template = {
  id: string;
  name: string;
  description: string;
  sections: Omit<Section, 'isExpanded'>[];
  category: string;
};

// Shape returned by GET /api/proposals/[id]/versions.
type Version = {
  id: string;
  version: number;
  title: string;
  description?: string;
  content?: Record<string, unknown>;
  sections: Omit<Section, 'isExpanded'>[];
  authorId?: string;
  createdAt: string;
};

// Shape returned by GET /api/proposals/[id]/collaborators.
type Collaborator = {
  id?: string;
  userId: string;
  email?: string | null;
  name?: string | null;
  role?: string;
  status?: 'pending' | 'accepted' | 'declined' | 'revoked';
  invitedById?: string;
  invitedAt?: string;
  acceptedAt?: string | null;
};

interface ProposalEditorProps {
  initialSections?: Section[];
  initialTitle?: string;
  initialTags?: Tag[];
  documentId?: string;
  readOnly?: boolean;
  onSave?: (data: { title: string; sections: Omit<Section, 'isExpanded'>[]; tags?: Tag[] }) => Promise<void>;
  onTitleChange?: (title: string) => void;
  onCollaboratorsUpdate?: (collaborators: User[]) => void;
  className?: string;
}

// Default templates
const DEFAULT_TEMPLATES: Template[] = [
  {
    id: 'business-proposal',
    name: 'Business Proposal',
    description: 'A professional business proposal template',
    category: 'Business',
    sections: [
      { id: 'executive-summary', title: 'Executive Summary', content: '', order: 0, attachments: [] },
      { id: 'problem-statement', title: 'Problem Statement', content: '', order: 1, attachments: [] },
      { id: 'proposed-solution', title: 'Proposed Solution', content: '', order: 2, attachments: [] },
      { id: 'budget', title: 'Budget', content: '', order: 3, attachments: [] },
      { id: 'timeline', title: 'Timeline', content: '', order: 4, attachments: [] },
    ],
  },
  {
    id: 'project-proposal',
    name: 'Project Proposal',
    description: 'A template for project proposals',
    category: 'Project',
    sections: [
      { id: 'project-overview', title: 'Project Overview', content: '', order: 0, attachments: [] },
      { id: 'objectives', title: 'Objectives', content: '', order: 1, attachments: [] },
      { id: 'methodology', title: 'Methodology', content: '', order: 2, attachments: [] },
      { id: 'deliverables', title: 'Deliverables', content: '', order: 3, attachments: [] },
      { id: 'budget', title: 'Budget', content: '', order: 4, attachments: [] },
    ],
  },
];

export function ProposalEditorEnhanced({
  initialSections = [],
  initialTitle = 'Untitled Proposal',
  initialTags = [],
  documentId,
  readOnly = false,
  onSave,
  onTitleChange,
  onCollaboratorsUpdate,
  className,
}: ProposalEditorProps) {
  const { data: session } = useSession();
  const { toast } = useToast();
  const searchParams = useSearchParams();

  // State
  const [title, setTitle] = useState(initialTitle);
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState('');
  const [sections, setSections] = useState<Section[]>(initialSections.length > 0 ? initialSections : [
    {
      id: `section-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      title: 'Untitled Section',
      content: '',
      order: 0,
      attachments: [],
      isExpanded: true,
      lastUpdatedBy: session?.user?.name || 'You',
      lastUpdatedAt: new Date(),
    },
  ]);
  const [activeSectionId, setActiveSectionId] = useState<string>(sections[0]?.id || '');
  const [isSaving, setIsSaving] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showVersionHistory, setShowVersionHistory] = useState(false);
  const [showCollaborators, setShowCollaborators] = useState(false);
  const [versions, setVersions] = useState<Version[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [restoringVersionId, setRestoringVersionId] = useState<string | null>(null);
  const [collaborators, setCollaborators] = useState<Collaborator[]>([]);
  const [collaboratorsError, setCollaboratorsError] = useState(false);
  const [proposalAuthorId, setProposalAuthorId] = useState<string | null>(null);
  const [inviteUserId, setInviteUserId] = useState('');
  const [communityId, setCommunityId] = useState<string | null>(null);
  const [memberOptions, setMemberOptions] = useState<Array<{ id: string; name: string | null }>>([]);
  const [inviteRole, setInviteRole] = useState<'admin' | 'editor' | 'viewer' | 'commenter'>('editor');
  const [collabBusy, setCollabBusy] = useState<string | null>(null);
  const [isLocked, setIsLocked] = useState(false);
  const [lockedBy, setLockedBy] = useState<User | null>(null);
  const [tags, setTags] = useState<Tag[]>(initialTags);
  const [availableTags, setAvailableTags] = useState<Tag[]>([]);
  const [showTags, setShowTags] = useState(false);
  const [tagsError, setTagsError] = useState(false);

  // Get active section
  const activeSection = useMemo(() => {
    return sections.find(section => section.id === activeSectionId) || sections[0];
  }, [sections, activeSectionId]);

  // Handle section content change
  const handleSectionContentChange = useCallback((sectionId: string, content: string) => {
    setSections(prevSections =>
      prevSections.map(section =>
        section.id === sectionId
          ? {
              ...section,
              content,
              lastUpdatedBy: session?.user?.name || 'You',
              lastUpdatedAt: new Date(),
            }
          : section
      )
    );
  }, [session]);

  // Handle section title change
  const handleSectionTitleChange = useCallback((sectionId: string, title: string) => {
    setSections(prevSections =>
      prevSections.map(section =>
        section.id === sectionId
          ? {
              ...section,
              title,
              lastUpdatedBy: session?.user?.name || 'You',
              lastUpdatedAt: new Date(),
            }
          : section
      )
    );
  }, [session]);

  // Toggle section expansion
  const toggleSectionExpand = useCallback((sectionId: string) => {
    setSections(prevSections =>
      prevSections.map(section =>
        section.id === sectionId
          ? { ...section, isExpanded: !section.isExpanded }
          : section
      )
    );
  }, []);

  // Add new section
  const createNewSection = useCallback((title: string = 'New Section', order: number = 0): Section => ({
    id: `section-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    title,
    content: '',
    order,
    attachments: [],
    isExpanded: true,
    lastUpdatedBy: session?.user?.name || 'You',
    lastUpdatedAt: new Date(),
  }), [session]);

  const addSection = useCallback((afterIndex: number) => {
    const newSection = createNewSection('New Section', afterIndex + 1);

    setSections(prevSections => {
      const newSections = [...prevSections];
      newSections.splice(afterIndex + 1, 0, newSection);
      return newSections;
    });

    // Set the new section as active
    setActiveSectionId(newSection.id);
  }, [session]);

  // Remove section
  const removeSection = useCallback((sectionId: string) => {
    if (sections.length <= 1) {
      toast({
        title: 'Cannot remove last section',
        description: 'A proposal must have at least one section.',
        variant: 'destructive',
      });
      return;
    }

    setSections(prevSections => {
      const newSections = prevSections.filter(section => section.id !== sectionId);
      // If we're removing the active section, set a new active section
      if (sectionId === activeSectionId) {
        const currentIndex = prevSections.findIndex(s => s.id === sectionId);
        const newActiveIndex = currentIndex === 0 ? 1 : currentIndex - 1;
        setActiveSectionId(newSections[newActiveIndex]?.id || '');
      }
      return newSections;
    });
  }, [sections.length, activeSectionId, toast]);

  // Handle template selection
  const handleSelectTemplate = useCallback((template: Template) => {
    const newSections = template.sections.map(section => ({
      ...section,
      isExpanded: true,
    }));

    setSections(newSections);
    setActiveSectionId(newSections[0]?.id || '');
    setTitle(template.name);
    setShowTemplates(false);

    toast({
      title: 'Template applied',
      description: `"${template.name}" template has been applied.`,
    });
  }, [toast]);

  // Handle save
  const handleSave = useCallback(async () => {
    try {
      setIsSaving(true);

      const savedProposal = {
        id: documentId || `proposal-${Date.now()}`,
        title,
        description,
        status,
        sections,
        tags,
        createdAt: new Date(),
        updatedAt: new Date(),
        version: 1,
      };

      await onSave?.(savedProposal);

      toast({
        title: 'Proposal saved',
        description: 'Your proposal has been saved successfully.',
      });
    } catch (error) {
      toast({
        title: 'Error saving proposal',
        description: 'There was an error saving your proposal.',
        variant: 'destructive',
      });
    } finally {
      setIsSaving(false);
    }
  }, [onSave, sections, title, description, status, tags, documentId, toast]);

  // Handle title change
  const handleTitleChange = useCallback((newTitle: string) => {
    setTitle(newTitle);
    if (onTitleChange) {
      onTitleChange(newTitle);
    }
  }, [onTitleChange]);

  // Toggle section lock
  const toggleSectionLock = useCallback(async (sectionId: string) => {
    if (isLocked && lockedBy?.id !== session?.user?.id) {
      toast({
        title: 'Section locked',
        description: `This section is currently being edited by ${lockedBy?.name || 'another user'}.`,
        variant: 'destructive',
      });
      return;
    }

    try {
      // In a real app, you would call your API to lock/unlock the section
      if (isLocked) {
        // Unlock
        setIsLocked(false);
        setLockedBy(null);
        toast({
          title: 'Section unlocked',
          description: 'This section is now available for editing by others.',
        });
      } else {
        // Lock
        setIsLocked(true);
        setLockedBy(session?.user || null);
        toast({
          title: 'Section locked',
          description: 'You have locked this section for editing.',
        });
      }
    } catch (error) {
      console.error('Failed to update section lock:', error);
      toast({
        title: 'Error',
        description: 'Failed to update section lock. Please try again.',
        variant: 'destructive',
      });
    }
  }, [isLocked, lockedBy, session?.user, toast]);

  // Load the real revision list when the history panel opens. The API
  // returns newest-first snapshots taken on every save.
  const loadVersions = useCallback(async () => {
    if (!documentId) return;
    setVersionsLoading(true);
    try {
      const res = await fetch(`/api/proposals/${documentId}/versions`);
      if (!res.ok) throw new Error('Failed to load version history');
      const data = await res.json();
      setVersions(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error('Failed to load versions:', error);
      setVersions([]);
      toast({
        title: 'Error',
        description: 'Failed to load version history.',
        variant: 'destructive',
      });
    } finally {
      setVersionsLoading(false);
    }
  }, [documentId, toast]);

  // Restoring writes the chosen revision back through the proposal API,
  // which appends it as a new version — history is never rewritten. The
  // PUT sends the whole stored snapshot (title, description, structured
  // content, and every section's attachments) so a restore drops nothing;
  // afterwards the editor reloads the persisted proposal rather than
  // trusting the requested snapshot — the server may have normalized
  // attachment metadata, and the UI must only show what was stored.
  const restoreVersion = useCallback(async (version: Version) => {
    if (!documentId || restoringVersionId) return;
    setRestoringVersionId(version.id);
    try {
      const res = await fetch(`/api/proposals/${documentId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: version.title,
          description: version.description ?? '',
          content: version.content ?? {},
          sections: (version.sections ?? []).map((s, i) => ({
            id: s.id,
            title: s.title,
            content: s.content,
            order: s.order ?? i,
            attachments: s.attachments ?? [],
          })),
        }),
      });
      if (!res.ok) {
        const message = (await res.text()) || 'Failed to restore this version.';
        throw new Error(message);
      }
      const getRes = await fetch(`/api/proposals/${documentId}`);
      if (!getRes.ok) {
        throw new Error('The version was saved, but the proposal could not be reloaded.');
      }
      const persisted = await getRes.json();
      const restoredSections = (persisted.sections ?? [])
        .slice()
        .sort((a: any, b: any) => (a.order ?? 0) - (b.order ?? 0))
        .map((s: any) => ({ ...s, isExpanded: true }));
      setTitle(persisted.title ?? version.title);
      setDescription(persisted.description ?? '');
      onTitleChange?.(persisted.title ?? version.title);
      setSections(restoredSections);
      setActiveSectionId(restoredSections[0]?.id ?? '');
      setShowVersionHistory(false);
      toast({
        title: 'Version restored',
        description: `Version ${version.version} is now the current draft.`,
      });
    } catch (error) {
      toast({
        title: 'Could not restore',
        description: error instanceof Error ? error.message : 'Failed to restore this version.',
        variant: 'destructive',
      });
    } finally {
      setRestoringVersionId(null);
    }
  }, [documentId, restoringVersionId, onTitleChange, toast]);

  // Load the real collaborator list when the panel opens, plus the
  // proposal for the author id (needed to know what the caller may do).
  const loadCollaborators = useCallback(async () => {
    if (!documentId) return;
    try {
      const [listRes, proposalRes] = await Promise.all([
        fetch(`/api/proposals/${documentId}/collaborators`),
        fetch(`/api/proposals/${documentId}`),
      ]);
      if (!listRes.ok) throw new Error('Failed to load collaborators');
      const data = await listRes.json();
      setCollaborators(Array.isArray(data) ? data : []);
      if (proposalRes.ok) {
        const proposal = await proposalRes.json();
        setProposalAuthorId(proposal.authorId ?? null);
        setCommunityId(proposal.communityId ?? null);
      }
      setCollaboratorsError(false);
    } catch (error) {
      console.error('Failed to load collaborators:', error);
      setCollaborators([]);
      setCollaboratorsError(true);
    }
  }, [documentId]);

  const myUserId = session?.user?.id ?? session?.user?.email;
  const myCollaboratorRole = proposalAuthorId === myUserId
    ? 'author'
    : collaborators.find((c) => c.userId === myUserId && (c.status ?? (c.acceptedAt ? 'accepted' : 'pending')) === 'accepted')?.role ?? null;
  const canManageCollaborators = myCollaboratorRole === 'author' || myCollaboratorRole === 'admin';
  // The author never sees an invite banner on their own proposal — a
  // pending/legacy collaborator record under their id is data cruft,
  // not an invitation to themselves.
  const myPendingInvite = proposalAuthorId !== myUserId
    ? collaborators.find(
        (c) => c.userId === myUserId && (c.status ?? 'pending') === 'pending'
      )
    : undefined;

  // Load the linked community's members for the invite picker.
  useEffect(() => {
    if (!communityId) return;
    fetch(`/api/communities/${communityId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((c) => setMemberOptions(Array.isArray(c?.members) ? c.members : []))
      .catch(() => setMemberOptions([]));
  }, [communityId]);

  // Invite: records a pending invitation for an existing account. The
  // invitee sees it when they open the proposal — nothing is sent.
  const inviteCollaborator = useCallback(async () => {
    if (!documentId || !inviteUserId.trim()) return;
    setCollabBusy('invite');
    try {
      const res = await fetch(`/api/proposals/${documentId}/collaborators`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: inviteUserId.trim(), role: inviteRole }),
      });
      if (!res.ok) {
        const message = (await res.text()) || 'Failed to invite collaborator';
        throw new Error(message);
      }
      setInviteUserId('');
      await loadCollaborators();
      toast({ title: 'Invitation recorded', description: 'It becomes active when they accept it from the proposal page.' });
    } catch (error) {
      toast({ title: 'Could not invite', description: error instanceof Error ? error.message : 'Failed to invite collaborator', variant: 'destructive' });
    } finally {
      setCollabBusy(null);
    }
  }, [documentId, inviteUserId, inviteRole, loadCollaborators, toast]);

  // Role changes and removals are author/admin actions; accepting or
  // declining is the invitee answering their own pending invitation.
  const patchCollaborator = useCallback(async (collaboratorId: string, patch: { role?: string; status?: string }) => {
    if (!documentId) return;
    if (patch.role && !window.confirm('Changing the role removes current access and sends a new invitation. They must accept again before regaining access. Continue?')) return;
    setCollabBusy(collaboratorId);
    try {
      const res = await fetch(`/api/proposals/${documentId}/collaborators/${collaboratorId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        const message = (await res.text()) || 'Failed to update collaborator';
        throw new Error(message);
      }
      await loadCollaborators();
    } catch (error) {
      toast({ title: 'Update failed', description: error instanceof Error ? error.message : 'Failed to update collaborator', variant: 'destructive' });
    } finally {
      setCollabBusy(null);
    }
  }, [documentId, loadCollaborators, toast]);

  const removeCollaborator = useCallback(async (collaboratorId: string) => {
    if (!documentId) return;
    if (!window.confirm('Remove this collaborator? They will lose access to the proposal.')) return;
    setCollabBusy(collaboratorId);
    try {
      const res = await fetch(`/api/proposals/${documentId}/collaborators/${collaboratorId}`, { method: 'DELETE' });
      if (!res.ok) {
        const message = (await res.text()) || 'Failed to remove collaborator';
        throw new Error(message);
      }
      await loadCollaborators();
    } catch (error) {
      toast({ title: 'Remove failed', description: error instanceof Error ? error.message : 'Failed to remove collaborator', variant: 'destructive' });
    } finally {
      setCollabBusy(null);
    }
  }, [documentId, loadCollaborators, toast]);

  // Load the real tag catalog when the panel opens — /api/tags is the
  // shared tag store, so suggestions are tags other proposals also use.
  const loadTags = useCallback(async () => {
    try {
      const res = await fetch('/api/tags');
      if (!res.ok) throw new Error('Failed to load tags');
      const data = await res.json();
      setAvailableTags(Array.isArray(data) ? data : []);
      setTagsError(false);
    } catch (error) {
      console.error('Failed to load tags:', error);
      setAvailableTags([]);
      setTagsError(true);
    }
  }, []);

  // Apply template from URL if provided
  useEffect(() => {
    const templateId = searchParams.get('template');
    if (templateId && !initialSections.length) {
      const template = DEFAULT_TEMPLATES.find(t => t.id === templateId);
      if (template) {
        handleSelectTemplate(template);
      }
    }
  }, [searchParams, initialSections.length, handleSelectTemplate]);

  return (
    <div className={cn('flex flex-col h-full', className)}>
      {/* Header */}
      <div className="border-b p-4 flex justify-between items-center">
        <div className="flex-1">
          <Input
            data-tour="proposal-title"
            value={title}
            onChange={(e) => handleTitleChange(e.target.value)}
            placeholder="Proposal Title"
            className="text-2xl font-bold border-none shadow-none focus-visible:ring-0"
            readOnly={readOnly}
          />
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowTemplates(true)}
            disabled={isSaving}
          >
            <FileText className="h-4 w-4 mr-2" />
            Templates
          </Button>
          {/* Collaborators and history only exist once the proposal is
              saved — an unsaved draft has neither. */}
          {documentId && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setShowCollaborators(true);
                loadCollaborators();
              }}
            >
              <Users className="h-4 w-4 mr-2" />
              Collaborators
            </Button>
          )}
          {/* Tags work before the first save — the selection rides
              along in the save payload and is stored with the proposal. */}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setShowTags(true);
              loadTags();
            }}
          >
            <TagIcon className="h-4 w-4 mr-2" />
            Tags
          </Button>
          {documentId && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setShowVersionHistory(true);
                loadVersions();
              }}
            >
              <History className="h-4 w-4 mr-2" />
              Version History
            </Button>
          )}
          <Button
            data-tour="proposal-save"
            onClick={handleSave}
            disabled={isSaving || readOnly}
            className="ml-2"
          >
            {isSaving ? (
              <>
                <svg className="animate-spin -ml-1 mr-2 h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                </svg>
                Saving...
              </>
            ) : (
              <>
                <Save className="h-4 w-4 mr-2" />
                Save
              </>
            )}
          </Button>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar */}
        <div className="w-64 border-r p-4 overflow-y-auto">
          <div className="flex justify-between items-center mb-4">
            <h2 className="font-semibold">Sections</h2>
            {!readOnly && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => addSection(sections.length - 1)}
                className="h-8 w-8 p-0"
                title="Add section"
              >
                <Plus className="h-4 w-4" />
              </Button>
            )}
          </div>
          <div className="space-y-1">
            {sections.map((section, index) => (
              <div
                key={section.id}
                className={cn(
                  'p-2 rounded-md cursor-pointer flex items-center justify-between',
                  activeSectionId === section.id
                    ? 'bg-accent text-accent-foreground'
                    : 'hover:bg-muted/50',
                )}
                onClick={() => setActiveSectionId(section.id)}
              >
                <div className="flex-1 flex items-center min-w-0">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSectionExpand(section.id);
                    }}
                    className="mr-1 text-muted-foreground hover:text-foreground flex-shrink-0"
                    title={section.isExpanded ? 'Collapse section' : 'Expand section'}
                  >
                    {section.isExpanded ? (
                      <ChevronDown className="h-4 w-4" />
                    ) : (
                      <ChevronUp className="h-4 w-4" />
                    )}
                  </button>
                  <span className="truncate">{section.title || 'Untitled Section'}</span>
                </div>
                {!readOnly && (
                  <div className="flex items-center">
                    {sections.length > 1 && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeSection(section.id);
                        }}
                        title="Delete section"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Main Content */}
        <div className="flex-1 overflow-y-auto p-6" data-tour="proposal-body">
          {sections.map((section) => (
            <div
              key={section.id}
              className={cn(
                'mb-8',
                activeSectionId === section.id ? 'block' : 'hidden',
              )}
            >
              <div className="flex items-center justify-between mb-2">
                <div className="flex-1">
                  <Input
                    value={section.title}
                    onChange={(e) => handleSectionTitleChange(section.id, e.target.value)}
                    placeholder="Section Title"
                    className="text-xl font-semibold border-none shadow-none focus-visible:ring-0 p-0 h-auto"
                    readOnly={readOnly || (isLocked && lockedBy?.id !== session?.user?.id)}
                  />
                </div>
                <div className="flex items-center gap-2">
                  {section.lockedBy && (
                    <div className="flex items-center text-sm text-muted-foreground">
                      <Lock className="h-4 w-4 mr-1" />
                      <span>Editing by {section.lockedBy}</span>
                    </div>
                  )}
                  {section.lastUpdatedBy && section.lastUpdatedAt && (
                    <div className="text-xs text-muted-foreground">
                      Last updated by {section.lastUpdatedBy} • {new Date(section.lastUpdatedAt).toLocaleString()}
                    </div>
                  )}
                  {!readOnly && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => toggleSectionLock(section.id)}
                      className="text-muted-foreground hover:text-foreground"
                      title={isLocked ? 'Unlock section' : 'Lock section'}
                    >
                      {isLocked ? (
                        <Unlock className="h-4 w-4" />
                      ) : (
                        <Lock className="h-4 w-4" />
                      )}
                    </Button>
                  )}
                </div>
              </div>
              <div className="mt-2">
                <RichTextEditor
                  content={section.content}
                  onChange={(content) => handleSectionContentChange(section.id, content)}
                  className="w-full min-h-[300px] mb-4"
                  placeholder={`Enter ${section.title.toLowerCase()}...`}
                  readOnly={readOnly || (isLocked && lockedBy?.id !== session?.user?.id)}
                />

                <div className="mt-4 border-t pt-4">
                  <h4 className="text-sm font-medium mb-2">Attachments</h4>
                  {!documentId ? (
                    <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
                      Save this proposal before adding files.
                    </p>
                  ) : (
                  <MediaAttachmentManager
                    attachments={section.attachments || []}
                    onAttachmentAdd={async (file) => {
                      const attachment = await mediaAttachmentService.uploadFile(
                        file,
                        documentId
                      );

                      const updatedSections = [...sections];
                      const sectionIndex = updatedSections.findIndex(s => s.id === section.id);

                      if (sectionIndex !== -1) {
                        updatedSections[sectionIndex] = {
                          ...updatedSections[sectionIndex],
                          attachments: [
                            ...(updatedSections[sectionIndex].attachments || []),
                            attachment
                          ]
                        };
                        setSections(updatedSections);
                      }

                      return attachment;
                    }}
                    onAttachmentRemove={async (attachmentId) => {
                      await mediaAttachmentService.removeFile(documentId, attachmentId);

                      const updatedSections = [...sections];
                      const sectionIndex = updatedSections.findIndex(s => s.id === section.id);

                      if (sectionIndex !== -1) {
                        updatedSections[sectionIndex] = {
                          ...updatedSections[sectionIndex],
                          attachments: (updatedSections[sectionIndex].attachments || [])
                            .filter(a => a.id !== attachmentId)
                        };
                        setSections(updatedSections);
                      }
                    }}
                    readOnly={readOnly || (isLocked && lockedBy?.id !== session?.user?.id)}
                  />
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Templates Modal */}
      {showTemplates && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-background rounded-lg p-6 max-w-4xl w-full max-h-[80vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-2xl font-bold">Choose a Template</h2>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowTemplates(false)}
              >
                ✕
              </Button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {DEFAULT_TEMPLATES.map((template) => (
                <div
                  key={template.id}
                  className="border rounded-lg p-4 hover:border-primary cursor-pointer transition-colors"
                  onClick={() => handleSelectTemplate(template)}
                >
                  <h3 className="font-medium">{template.name}</h3>
                  <p className="text-sm text-muted-foreground mt-1">{template.description}</p>
                  <div className="mt-2">
                    <span className="text-xs px-2 py-1 bg-muted rounded-full">
                      {template.category}
                    </span>
                  </div>
                  <div className="mt-3 text-xs text-muted-foreground">
                    {template.sections.length} sections
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Version History Modal */}
      {showVersionHistory && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-background rounded-lg p-6 max-w-4xl w-full max-h-[80vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-2xl font-bold">Version History</h2>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowVersionHistory(false)}
              >
                ✕
              </Button>
            </div>
            {versionsLoading ? (
              <div className="text-center py-8 text-muted-foreground">
                Loading version history…
              </div>
            ) : versions.length > 0 ? (
              <div className="space-y-4">
                {versions.map((version) => (
                  <div
                    key={version.id}
                    className="border rounded-lg p-4 hover:bg-muted/50 transition-colors"
                  >
                    <div className="flex justify-between items-start">
                      <div>
                        <h3 className="font-medium">{version.title}</h3>
                        <p className="text-sm text-muted-foreground">
                          Version {version.version} • {new Date(version.createdAt).toLocaleString()}
                        </p>
                        {version.authorId && (
                          <p className="text-sm text-muted-foreground mt-1">
                            Saved by {version.authorId}
                          </p>
                        )}
                      </div>
                      {!readOnly && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={restoringVersionId !== null}
                          onClick={() => restoreVersion(version)}
                        >
                          {restoringVersionId === version.id ? 'Restoring…' : 'Restore'}
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-8 text-muted-foreground">
                No saved versions yet — each save adds one.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Collaborators Modal */}
      {showCollaborators && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-background rounded-lg p-6 max-w-md w-full">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-2xl font-bold">Collaborators</h2>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowCollaborators(false)}
              >
                ✕
              </Button>
            </div>
            <div className="space-y-4">
              {myPendingInvite && (
                <div className="rounded-lg border border-primary/40 bg-primary/5 p-3">
                  <p className="text-sm font-medium">You were invited as {myPendingInvite.role}</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Accept to start collaborating, or decline the invitation.
                  </p>
                  <div className="mt-2 flex gap-2">
                    <Button size="sm" disabled={collabBusy !== null}
                      onClick={() => patchCollaborator(myPendingInvite.id ?? myPendingInvite.userId, { status: 'accepted' })}>
                      Accept
                    </Button>
                    <Button size="sm" variant="outline" disabled={collabBusy !== null}
                      onClick={() => patchCollaborator(myPendingInvite.id ?? myPendingInvite.userId, { status: 'declined' })}>
                      Decline
                    </Button>
                  </div>
                </div>
              )}

              <div>
                <h3 className="font-medium mb-2">Collaborators</h3>
                {collaboratorsError ? (
                  <p className="text-sm text-muted-foreground">
                    Couldn't load the collaborator list. Only the proposal's
                    author and existing collaborators can view it.
                  </p>
                ) : collaborators.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No collaborators yet — the author is the only editor.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {collaborators.map((c, i) => {
                      const status = c.status ?? (c.acceptedAt ? 'accepted' : 'pending');
                      const isSelf = c.userId === myUserId;
                      const isAuthorRecord = c.userId === proposalAuthorId;
                      const displayName = c.name || c.email || c.userId;
                      return (
                        <div key={c.id ?? c.userId ?? i} className="flex items-center justify-between p-2 bg-muted/50 rounded gap-2">
                          <div className="flex items-center min-w-0">
                            <div className="h-8 w-8 rounded-full bg-muted flex items-center justify-center mr-2 text-xs font-medium uppercase shrink-0">
                              {(displayName ?? '?').slice(0, 2)}
                            </div>
                            <div className="min-w-0">
                              <div className="font-medium truncate">
                                {displayName}
                                {isSelf && ' (You)'}
                                {isAuthorRecord && ' (Author)'}
                              </div>
                              <div className="text-xs text-muted-foreground capitalize">
                                {c.role}
                                {status !== 'accepted' && (
                                  <span className={status === 'pending' ? 'ml-2 text-amber-600' : 'ml-2'}>
                                    · {status}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                          {canManageCollaborators && !isSelf && !isAuthorRecord && (
                            <div className="flex items-center gap-1 shrink-0">
                              <select
                                className="h-8 rounded-md border bg-background px-2 text-xs"
                                value={c.role}
                                disabled={collabBusy !== null}
                                onChange={(e) => patchCollaborator(c.id ?? c.userId, { role: e.target.value })}
                                aria-label={`Role for ${displayName}`}
                              >
                                <option value="admin">admin</option>
                                <option value="editor">editor</option>
                                <option value="viewer">viewer</option>
                                <option value="commenter">commenter</option>
                              </select>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                                disabled={collabBusy !== null}
                                onClick={() => removeCollaborator(c.id ?? c.userId)}
                                title={status === 'pending' ? 'Cancel invitation' : 'Remove collaborator'}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {canManageCollaborators && (
                <div className="border-t pt-4">
                  <h3 className="font-medium mb-2">Invite a collaborator</h3>
                  <div className="flex gap-2">
                    {memberOptions.length > 0 && (
                      <select
                        className="h-10 rounded-md border bg-background px-2 text-sm"
                        value=""
                        onChange={(e) => e.target.value && setInviteUserId(e.target.value)}
                        aria-label="Community members"
                      >
                        <option value="">Pick a member…</option>
                        {memberOptions.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name ?? `${m.id.slice(0, 14)}…`}
                          </option>
                        ))}
                      </select>
                    )}
                    <Input
                      type="text"
                      placeholder="Account ID (did:demos:…)"
                      value={inviteUserId}
                      onChange={(e) => setInviteUserId(e.target.value)}
                      className="flex-1"
                      aria-label="Account ID to invite"
                    />
                    <select
                      className="h-10 rounded-md border bg-background px-2 text-sm"
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as typeof inviteRole)}
                      aria-label="Invitation role"
                    >
                      <option value="editor">editor</option>
                      <option value="admin">admin</option>
                      <option value="viewer">viewer</option>
                      <option value="commenter">commenter</option>
                    </select>
                    <Button onClick={inviteCollaborator} disabled={!inviteUserId.trim() || collabBusy !== null}>
                      {collabBusy === 'invite' ? 'Inviting…' : 'Invite'}
                    </Button>
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    The invitation is recorded on the proposal — nothing is
                    sent. They accept or decline it when they sign in.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tags Modal */}
      {showTags && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-background rounded-lg p-6 max-w-md w-full">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-2xl font-bold">Tags</h2>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowTags(false)}
              >
                ✕
              </Button>
            </div>
            {tagsError && (
              <p className="mb-3 text-sm text-muted-foreground">
                Couldn't load the shared tag catalog — you can still add
                tags, which are created when the proposal is saved.
              </p>
            )}
            <TagManager
              tags={tags}
              onTagsChange={setTags}
              availableTags={availableTags}
              maxTags={20}
              readOnly={readOnly}
            />
            <p className="mt-3 text-xs text-muted-foreground">
              Tags save with the proposal — press Save to keep changes.
            </p>
            <div className="mt-4 flex justify-end">
              <Button onClick={() => setShowTags(false)}>Done</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default ProposalEditorEnhanced;
