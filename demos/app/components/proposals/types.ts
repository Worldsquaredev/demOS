// Shared types for the proposal editor

export interface User {
  id: string;
  name?: string | null;
  email?: string | null;
  image?: string | null;
  role?: string;
}

export interface Version {
  id: string;
  content: string;
  createdAt: string;
  updatedBy?: User;
  number?: number;
  message?: string;
  updatedAt?: string;
}

export interface Section {
  id: string;
  title: string;
  content: string;
  order: number;
  isExpanded: boolean;
  isLocked: boolean;
  lockedById: string | null;
  lockedBy: User | null;
  lockedAt: string | null;
  lastUpdatedAt: string;
  lastUpdatedBy?: string;
  currentUser?: User;
  proposalId: string;
  createdAt: string;
  updatedAt: string;
  version?: number;
}

export interface Template {
  id: string;
  name: string;
  description?: string;
  content: string;
  sections: Section[];
  createdAt: string;
  updatedAt: string;
  createdBy: User;
}

export type ProposalStatus = 'draft' | 'in_review' | 'published' | 'archived';

export interface Collaborator {
  id: string;
  user: User;
  role: 'admin' | 'editor' | 'viewer';
  joinedAt: string;
}

export interface ProposalEditorProps {
  proposalId: string;
  initialSections?: Section[];
  initialTitle?: string;
  initialContent?: Record<string, unknown>;
  initialStatus?: ProposalStatus;
  initialCollaborators?: Collaborator[];
  initialVersions?: Version[];
  readOnly?: boolean;
  className?: string;
  onSave?: (data: { title: string; content: any; status: string }) => Promise<void>;
  onTitleChange?: (title: string) => void;
  onStatusChange?: (status: string) => void;
  onCollaboratorsUpdate?: (users: User[]) => void;
}

export interface IconProps {
  className?: string;
  onClick?: () => void;
}

export interface AIAssistantProps {
  onClose: () => void;
  onResponse: (response: string) => void;
  systemPrompt?: string;
  placeholder?: string;
}

export interface TemplateSelectorProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectTemplate: (template: Template) => void;
}

export interface SectionEditorProps {
  section: Section;
  onTitleChange: (id: string, title: string) => void;
  onContentChange: (id: string, content: string) => void;
  onToggleExpand: (id: string) => void;
  onRemove: (id: string) => void;
  readOnly?: boolean;
  isActive?: boolean;
  className?: string;
}
