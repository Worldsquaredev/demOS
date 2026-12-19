import { useCallback } from 'react';
import { useSubmissions } from '@/contexts/submission-context';
import { Submission, SubmissionStatus, SubmissionType } from '@/types/submission';

export function useSubmission(submissionId?: string) {
  const {
    submissions,
    loading,
    error,
    currentSubmission,
    fetchSubmissions,
    getSubmission,
    createSubmission,
    updateSubmission,
    deleteSubmission,
    submitToInstitution,
    exportSubmission,
  } = useSubmissions();

  // Load a specific submission if ID is provided
  const loadSubmission = useCallback(async () => {
    if (!submissionId) return null;
    return getSubmission(submissionId);
  }, [submissionId, getSubmission]);

  // Create a new submission
  const create = useCallback(async (data: {
    document: any;
    type: SubmissionType;
    recipients?: Array<{ email: string; role: string }>;
    relatedTo?: { type: string; id: string };
  }) => {
    return createSubmission(data);
  }, [createSubmission]);

  // Update a submission
  const update = useCallback(async (data: Partial<Submission> & { status?: SubmissionStatus }) => {
    if (!submissionId) throw new Error('Submission ID is required');
    return updateSubmission(submissionId, data);
  }, [submissionId, updateSubmission]);

  // Delete the submission
  const remove = useCallback(async () => {
    if (!submissionId) throw new Error('Submission ID is required');
    return deleteSubmission(submissionId);
  }, [submissionId, deleteSubmission]);

  // Submit to an institution
  const submit = useCallback(async (institutionId: string) => {
    if (!submissionId) throw new Error('Submission ID is required');
    return submitToInstitution(submissionId, institutionId);
  }, [submissionId, submitToInstitution]);

  // Export the submission
  const exportAs = useCallback(async (format: 'pdf' | 'docx' | 'html' | 'markdown' = 'pdf', download: boolean = true) => {
    if (!submissionId) throw new Error('Submission ID is required');
    return exportSubmission(submissionId, format, download);
  }, [submissionId, exportSubmission]);

  // Get the current submission (either from context or loaded by ID)
  const submission = submissionId 
    ? submissions.find(s => s.id === submissionId) || currentSubmission
    : undefined;

  return {
    submission,
    submissions,
    loading,
    error,
    loadSubmission,
    createSubmission: create,
    updateSubmission: update,
    deleteSubmission: remove,
    submitToInstitution: submit,
    exportSubmission: exportAs,
    refreshSubmissions: fetchSubmissions,
  };
}
