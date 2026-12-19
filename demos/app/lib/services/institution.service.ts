// Institution integration service.
//
// The previous implementation depended on Prisma (removed) and axios
// (never declared). Public functions intentionally throw until the
// submission store is migrated and an HTTP client contract is chosen
// (fetch or a declared dependency). Kept as stubs so callers get a
// clear, honest error instead of silent half-behavior.

// Submit document to an institution
export async function submitToInstitution(
  submissionId: string,
  institutionId: string,
  options: {
    format?: string;
    metadata?: Record<string, any>;
  } = {}
): Promise<never> {
  throw new Error('This function requires decentralization. Prisma usage is no longer supported.');
}

// Check submission status with institution
export async function checkSubmissionStatus(
  submissionId: string,
  institutionId: string
): Promise<never> {
  throw new Error('This function requires decentralization. Prisma usage is no longer supported.');
}

// Get document from institution
export async function getDocumentFromInstitution(
  submissionId: string,
  institutionId: string,
  format: string = 'pdf'
): Promise<never> {
  throw new Error('This function requires decentralization. Prisma usage is no longer supported.');
}
