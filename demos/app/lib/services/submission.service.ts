// TODO: Migrate to HybridStorage. Prisma usage is no longer supported.
import { Submission, SubmissionStatus, SubmissionType, SubmissionExportOptions, EmailNotificationOptions, InstitutionAPIConfig } from '@/types/submission';
import { sendEmail } from './email.service';
import { submitToInstitution } from './institution.service';
import { exportDocument } from './export.service';

export async function createSubmission(
  document: any,
  type: SubmissionType,
  userId: string,
  options?: {
    recipients?: Array<{ name: string; email: string; institution: string }>;
    externalIds?: Record<string, string>;
    relatedTo?: { type: 'proposal' | 'initiative' | 'report'; id: string };
  }
): Promise<Submission> {
  throw new Error('This function requires decentralization. Prisma usage is no longer supported.');
}

export async function submitDocument(
  submissionId: string,
  userId: string,
  options?: {
    exportOptions?: SubmissionExportOptions;
    notifyRecipients?: boolean;
    submitToInstitution?: boolean;
    institutionId?: string;
  }
): Promise<Submission> {
  throw new Error('This function requires decentralization. Prisma usage is no longer supported.');
}

export async function updateSubmissionStatus(
  submissionId: string,
  status: SubmissionStatus,
  updatedBy: string,
  notes?: string
): Promise<Submission> {
  throw new Error('This function requires decentralization. Prisma usage is no longer supported.');
}

export async function getSubmission(submissionId: string, userId: string): Promise<Submission | null> {
  throw new Error('This function requires decentralization. Prisma usage is no longer supported.');
}

export async function listSubmissions(
  userId: string,
  filters: {
    status?: SubmissionStatus[];
    type?: SubmissionType[];
    dateRange?: { start: Date; end: Date };
  } = {}
): Promise<Submission[]> {
  throw new Error('This function requires decentralization. Prisma usage is no longer supported.');
}
