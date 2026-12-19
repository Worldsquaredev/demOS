// Local replacements for @prisma/client types (prisma is being removed).
export type VerificationStatus = 'PENDING' | 'IN_REVIEW' | 'VERIFIED' | 'REJECTED';
export type DocumentType =
  | 'PASSPORT'
  | 'DRIVERS_LICENSE'
  | 'NATIONAL_ID'
  | 'PROOF_OF_ADDRESS'
  | 'SELFIE'
  | 'OTHER';

export interface VerificationDocumentInput {
  type: DocumentType;
  url: string;
  mimeType: string;
  size: number;
  metadata?: Record<string, any>;
}

export interface VerificationRequestInput {
  documents: VerificationDocumentInput[];
}

export interface VerificationUpdateInput {
  status?: VerificationStatus;
  rejectionReason?: string;
}

export interface VerificationResponse {
  id: string;
  userId: string;
  status: VerificationStatus;
  rejectionReason: string | null;
  reviewedAt: Date | null;
  reviewedById: string | null;
  documents: Array<{
    id: string;
    type: DocumentType;
    url: string;
    mimeType: string;
    size: number;
    metadata: Record<string, any> | null;
    createdAt: Date;
  }>;
  createdAt: Date;
  updatedAt: Date;
}

export interface VerificationListResponse {
  verifications: Array<{
    id: string;
    userId: string;
    user: {
      id: string;
      name: string | null;
      email: string;
    };
    status: VerificationStatus;
    reviewedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }>;
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
