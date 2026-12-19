// Local replacement for the @prisma/client User model (prisma is being removed).
interface User {
  id: string;
  name: string | null;
  email: string | null;
  image: string | null;
}

export type ProposalStatus = 'draft' | 'in_review' | 'published' | 'archived';
export type CollaboratorRole = 'admin' | 'editor' | 'viewer';

export interface Proposal {
  id: string;
  title: string;
  description: string | null;
  content: any; // JSON content from the editor
  status: ProposalStatus;
  templateId: string | null;
  authorId: string;
  author: Pick<User, 'id' | 'name' | 'email' | 'image'>;
  createdAt: Date;
  updatedAt: Date;
  publishedAt: Date | null;
  sections: ProposalSection[];
  collaborators: ProposalCollaborator[];
  versions: ProposalVersion[];
  _count?: {
    sections: number;
    collaborators: number;
    versions: number;
  };
}

export interface ProposalSection {
  id: string;
  title: string;
  content: string;
  order: number;
  isLocked: boolean;
  lockedById: string | null;
  lockedAt: Date | null;
  lockedBy?: Pick<User, 'id' | 'name' | 'email' | 'image'> | null;
  proposalId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProposalVersion {
  id: string;
  version: number;
  title: string;
  content: any; // JSON content from the editor
  proposalId: string;
  authorId: string;
  author: Pick<User, 'id' | 'name' | 'email' | 'image'>;
  createdAt: Date;
  sectionVersions: ProposalSectionVersion[];
}

export interface ProposalSectionVersion {
  id: string;
  versionId: string;
  sectionId: string;
  title: string;
  content: string;
  order: number;
  createdAt: Date;
}

export interface ProposalCollaborator {
  id: string;
  role: CollaboratorRole;
  proposalId: string;
  userId: string;
  invitedById: string;
  acceptedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  user: Pick<User, 'id' | 'name' | 'email' | 'image'>;
  invitedBy: Pick<User, 'id' | 'name' | 'email'>;
}

export interface CreateProposalInput {
  title: string;
  description?: string;
  content?: any;
  templateId?: string;
  status?: ProposalStatus;
}

export interface UpdateProposalInput {
  title?: string;
  description?: string | null;
  content?: any;
  status?: ProposalStatus;
}

export interface CreateSectionInput {
  title: string;
  content?: string;
  order?: number;
}

export interface UpdateSectionInput {
  title?: string;
  content?: string;
  order?: number;
  isLocked?: boolean;
}

export interface AddCollaboratorInput {
  email: string;
  role?: CollaboratorRole;
}

export interface UpdateCollaboratorInput {
  role: CollaboratorRole;
}

export interface UserAccess {
  isAuthor: boolean;
  isAdmin: boolean;
  isEditor: boolean;
  isViewer: boolean;
  hasAccess: boolean;
}
