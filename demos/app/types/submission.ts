export type SubmissionStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'REVISION_REQUESTED';

export type SubmissionType = 'PROPOSAL' | 'INITIATIVE' | 'REPORT';

export type SubmissionRecipient = {
  name: string;
  email: string;
  institution: string;
  department?: string;
};

export type SubmissionMetadata = {
  submissionDate: Date;
  submittedBy: string; // User ID
  status: SubmissionStatus;
  type: SubmissionType;
  recipients: SubmissionRecipient[];
  documentVersion: string;
  documentUrl?: string; // URL to the stored document
  externalIds?: Record<string, string>; // External system IDs (e.g., institutional IDs)
  reviewDeadline?: Date;
  reviewNotes?: string;
};

export type SubmissionDocument = {
  id: string;
  title: string;
  content: any; // Could be JSON, HTML, or other format
  format: 'pdf' | 'docx' | 'html' | 'json';
  createdAt: Date;
  updatedAt: Date;
  metadata: SubmissionMetadata;
};

export type Submission = {
  id: string;
  document: SubmissionDocument;
  status: SubmissionStatus;
  type: SubmissionType;
  createdBy: string; // User ID
  createdAt: Date;
  updatedAt: Date;
  submittedAt?: Date;
  reviewedAt?: Date;
  reviewedBy?: string; // User ID
  reviewNotes?: string;
  externalIds?: Record<string, string>;
  relatedTo?: {
    type: 'proposal' | 'initiative' | 'report';
    id: string;
  };
};

export type SubmissionUser = {
  id: string;
  name?: string;
  email?: string;
  avatar?: string;
};

export type SubmissionComment = {
  id: string;
  submissionId?: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  user: SubmissionUser;
  parentId?: string | null;
  replies?: SubmissionComment[];
};

export type SubmissionActivity = {
  id: string;
  submissionId?: string;
  type: string;
  timestamp: string;
  user?: SubmissionUser;
  details?: string;
  metadata: Record<string, string>;
};

export type SubmissionExportOptions = {
  format: 'pdf' | 'docx' | 'markdown' | 'html';
  includeMetadata?: boolean;
  includeSignatures?: boolean;
  includeComments?: boolean;
  includeAttachments?: boolean;
  watermark?: {
    text?: string;
    opacity?: number;
    fontSize?: number;
    color?: string;
  };
};

export type EmailNotificationOptions = {
  to: string | string[];
  cc?: string | string[];
  bcc?: string | string[];
  subject: string;
  template: 'submission-confirmation' | 'review-request' | 'status-update' | 'revision-request';
  context: Record<string, any>;
  attachments?: Array<{
    filename: string;
    content: Buffer | string;
    contentType: string;
  }>;
};

export type InstitutionAPIConfig = {
  id: string;
  name: string;
  baseUrl: string;
  authType: 'api_key' | 'oauth2' | 'jwt' | 'basic';
  authConfig: any;
  endpoints: {
    submit: string;
    status: string;
    retrieve: string;
  };
  fieldMappings: Record<string, string>; // Maps our fields to their API fields
  supportedFormats: string[];
  rateLimit?: {
    requests: number;
    perSeconds: number;
  };
};
