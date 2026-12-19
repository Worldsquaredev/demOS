import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { submissionApi } from '@/lib/community-submission-api';
import { communitySubmissionStorage, getCommunitySubmission } from '@/lib/community-delivery-service';
import { submissionStorage } from '@/lib/hybrid-storage-submission';
import type { SubmissionStatus } from '@/types/submission';

// SubmissionStatus is a type-only union — validate against a literal list.
const VALID_STATUSES: readonly SubmissionStatus[] = [
  'DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'REVISION_REQUESTED',
];

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;
const isRecipient = (s: any, userId: string, email?: string | null) =>
  (s.metadata?.recipients ?? []).some((r: any) =>
    (typeof r === 'string' ? r : r?.email ?? r?.userId) === userId ||
    (email && (typeof r === 'string' ? r : r?.email) === email)
  );

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) {
      return NextResponse.json(
        { error: 'You must be signed in to view this submission' },
        { status: 401 }
      );
    }

    const { id } = await params;
    if (await communitySubmissionStorage.get(id)) {
      return submissionApi(memberId => getCommunitySubmission(id, memberId));
    }
    const submission = await submissionStorage.get(id);
    // A DELETED tombstone is an audit record, not a readable submission.
    if (!submission || submission.status === 'DELETED') {
      return NextResponse.json({ error: 'Submission not found' }, { status: 404 });
    }

    const hasAccess = submission.createdBy === userId ||
      isRecipient(submission, userId, session?.user?.email);
    if (!hasAccess) {
      return NextResponse.json(
        { error: 'You do not have permission to view this submission' },
        { status: 403 }
      );
    }

    return NextResponse.json(submission);
  } catch (error) {
    console.error('Error fetching submission:', error);
    return NextResponse.json({ error: 'Failed to fetch submission' }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) {
      return NextResponse.json(
        { error: 'You must be signed in to update this submission' },
        { status: 401 }
      );
    }

    const { id } = await params;
    const submission = await submissionStorage.get(id);
    if (!submission || submission.status === 'DELETED') {
      return NextResponse.json({ error: 'Submission not found' }, { status: 404 });
    }
    if (submission.createdBy !== userId) {
      return NextResponse.json(
        { error: 'You do not have permission to update this submission' },
        { status: 403 }
      );
    }

    const body = await request.json();
    const { document, status, recipients } = body;

    if (status && !(VALID_STATUSES as readonly string[]).includes(status)) {
      return NextResponse.json({ error: 'Invalid status' }, { status: 400 });
    }

    const updated = await submissionStorage.update(id, {
      ...(document && { document }),
      ...(status && { status }),
      ...(recipients && {
        metadata: { ...(submission.metadata ?? {}), recipients },
      }),
    });
    return NextResponse.json(updated);
  } catch (error) {
    console.error('Error updating submission:', error);
    return NextResponse.json({ error: 'Failed to update submission' }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) {
      return NextResponse.json(
        { error: 'You must be signed in to delete this submission' },
        { status: 401 }
      );
    }

    const { id } = await params;
    const submission = await submissionStorage.get(id);
    if (!submission || submission.status === 'DELETED') {
      return NextResponse.json({ error: 'Submission not found' }, { status: 404 });
    }
    if (submission.createdBy !== userId) {
      return NextResponse.json(
        { error: 'You do not have permission to delete this submission' },
        { status: 403 }
      );
    }

    // Soft delete by status (preserves audit trail across sync)
    await submissionStorage.update(id, {
      status: 'DELETED',
      metadata: {
        ...(submission.metadata ?? {}),
        deletedAt: new Date().toISOString(),
        deletedBy: userId,
      },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error deleting submission:', error);
    return NextResponse.json({ error: 'Failed to delete submission' }, { status: 500 });
  }
}
