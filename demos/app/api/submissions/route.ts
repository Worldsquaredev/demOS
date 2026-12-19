import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { submissionApi } from '@/lib/community-submission-api';
import { suggestSubmission, listCommunitySubmissions, completedSubmissionSource, SubmissionError } from '@/lib/community-delivery-service';
import { submissionStorage } from '@/lib/hybrid-storage-submission';
import { v4 as uuidv4 } from 'uuid';
import type { SubmissionStatus, SubmissionType } from '@/types/submission';

// SubmissionType is a type-only union — validate against a literal list.
const VALID_TYPES: readonly SubmissionType[] = ['PROPOSAL', 'INITIATIVE', 'REPORT'];

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;

export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) {
      return NextResponse.json(
        { error: 'You must be signed in to create a submission' },
        { status: 401 }
      );
    }

    const body = await request.json();
    // Additive protocol: legacy document submissions retain their existing contract.
    if ('sourceType' in body || 'sourceId' in body || 'institutionId' in body) {
      return submissionApi(async memberId => {
        if (typeof body.communityId !== 'string' || !body.communityId) throw new SubmissionError('communityId is required');
        const { source } = await completedSubmissionSource(body.sourceType, body.sourceId, memberId);
        if (source.communityId !== body.communityId) throw new SubmissionError('Source community mismatch');
        return suggestSubmission(memberId, body);
      });
    }
    const { document, type, recipients = [], relatedTo } = body;

    if (!document || !type) {
      return NextResponse.json({ error: 'Document and type are required' }, { status: 400 });
    }
    if (!(VALID_TYPES as readonly string[]).includes(type)) {
      return NextResponse.json({ error: 'Invalid submission type' }, { status: 400 });
    }

    const submission = {
      id: uuidv4(),
      document,
      type,
      status: 'DRAFT',
      createdBy: userId,
      submittedAt: null,
      metadata: {
        submissionDate: new Date().toISOString(),
        submittedBy: userId,
        status: 'DRAFT',
        type,
        recipients,
        documentVersion: '1.0.0',
      },
      externalIds: {},
      relatedToType: relatedTo?.type,
      relatedToId: relatedTo?.id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await submissionStorage.put(submission.id, submission);
    return NextResponse.json(submission);
  } catch (error) {
    console.error('Error creating submission:', error);
    return NextResponse.json({ error: 'Failed to create submission' }, { status: 500 });
  }
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    if (searchParams.has('communityId')) {
      return submissionApi(userId => listCommunitySubmissions(searchParams.get('communityId')!, userId));
    }
    const status = searchParams.get('status') as SubmissionStatus | null;
    const type = searchParams.get('type') as SubmissionType | null;
    const parsedPage = parseInt(searchParams.get('page') || '1');
    const parsedLimit = parseInt(searchParams.get('limit') || '10');
    const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
    const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 10;

    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) {
      return NextResponse.json(
        { error: 'You must be signed in to view submissions' },
        { status: 401 }
      );
    }

    // Filter: authored by me, or I'm a listed recipient (metadata.recipients
    // entries may carry email strings or DIDs — match either)
    let submissions = (await submissionStorage.getAll()).filter((s: any) => {
      const recipients = s.metadata?.recipients ?? [];
      const isRecipient = recipients.some((r: any) =>
        (typeof r === 'string' ? r : r?.email ?? r?.userId) === userId ||
        (session?.user?.email && (typeof r === 'string' ? r : r?.email) === session.user.email)
      );
      return s.createdBy === userId || isRecipient;
    }).filter((s: any) => s.status !== 'DELETED'); // tombstones are audit data, not list items
    if (status) submissions = submissions.filter((s: any) => s.status === status);
    if (type) submissions = submissions.filter((s: any) => s.type === type);
    submissions.sort((a: any, b: any) =>
      new Date(b.updatedAt ?? 0).getTime() - new Date(a.updatedAt ?? 0).getTime()
    );

    const total = submissions.length;
    return NextResponse.json({
      data: submissions.slice((page - 1) * limit, page * limit),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error('Error fetching submissions:', error);
    return NextResponse.json({ error: 'Failed to fetch submissions' }, { status: 500 });
  }
}
