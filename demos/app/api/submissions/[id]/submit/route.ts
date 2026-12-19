import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { submissionStorage } from '@/lib/hybrid-storage-submission';
import { submitToInstitution } from '@/lib/services/institution.service';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id ?? session?.user?.email;
    if (!userId) {
      return NextResponse.json(
        { error: 'You must be signed in to submit this document' },
        { status: 401 }
      );
    }

    const { id } = await params;
    const submission = await submissionStorage.get(id);
    if (!submission) {
      return NextResponse.json({ error: 'Submission not found' }, { status: 404 });
    }
    if (submission.createdBy !== userId) {
      return NextResponse.json(
        { error: 'You do not have permission to submit this document' },
        { status: 403 }
      );
    }

    const body = await request.json();
    const { institutionId, format = 'pdf' } = body;

    if (!institutionId) {
      return NextResponse.json({ error: 'Institution ID is required' }, { status: 400 });
    }

    // Submit to institution — currently a stub that always throws
    // (Promise<never>); the code below is unreachable until the service
    // is implemented, but kept so the happy path is ready.
    const result: any = await submitToInstitution(submission.id, institutionId, { format });

    // Update submission status
    const updatedSubmission = await submissionStorage.update(id, {
      status: 'SUBMITTED',
      submittedAt: new Date().toISOString(),
      metadata: {
        ...(submission.metadata ?? {}),
        status: 'SUBMITTED',
        submittedTo: institutionId,
        submittedAt: new Date().toISOString(),
      },
    });

    return NextResponse.json({ ...result, submission: updatedSubmission });
  } catch (error: any) {
    console.error('Error submitting document:', error);
    return NextResponse.json(
      {
        error: error.message || 'Failed to submit document',
        details: process.env.NODE_ENV === 'development' ? error.message : undefined,
      },
      { status: 500 }
    );
  }
}
