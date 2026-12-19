import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { submissionStorage } from '@/lib/hybrid-storage-submission';
import { exportDocument, PdfExportUnavailableError } from '@/lib/services/export.service';
import { getExportFilename } from '@/lib/services/export.service';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { searchParams } = new URL(request.url);
    const format = (searchParams.get('format') || 'pdf') as 'pdf' | 'docx' | 'html' | 'markdown';
    const download = searchParams.get('download') === 'true';

    const session = await getServerSession(authOptions);
    const userId = session?.user?.id ?? session?.user?.email;
    if (!userId) {
      return NextResponse.json(
        { error: 'You must be signed in to export this document' },
        { status: 401 }
      );
    }

    const { id } = await params;
    const submission = await submissionStorage.get(id);
    if (!submission) {
      return NextResponse.json(
        { error: 'Submission not found' },
        { status: 404 }
      );
    }

    // Check if user has access
    const hasAccess = submission.createdBy === userId ||
                     (submission.metadata?.recipients ?? []).some(
                       (r: any) => (typeof r === 'string' ? r : r?.email ?? r?.userId) === userId ||
                         (session?.user?.email && (typeof r === 'string' ? r : r?.email) === session.user.email)
                     );

    if (!hasAccess) {
      return NextResponse.json(
        { error: 'You do not have permission to export this document' },
        { status: 403 }
      );
    }

    // Export the document
    const exported = await exportDocument(submission.document, {
      format,
      includeMetadata: true,
      includeSignatures: true,
      watermark: {
        text: submission.status === 'DRAFT' ? 'DRAFT' : undefined,
      },
    });

    // Create response
    const response = new NextResponse(exported);
    
    // Set headers based on format
    const contentType = {
      pdf: 'application/pdf',
      docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      html: 'text/html',
      markdown: 'text/markdown',
    }[format];

    const extension = format === 'markdown' ? 'md' : format;
    const filename = getExportFilename(submission, extension, { includeDate: true });

    response.headers.set('Content-Type', contentType);
    
    if (download) {
      response.headers.set('Content-Disposition', `attachment; filename="${filename}"`);
    }

    return response;
  } catch (error) {
    if (error instanceof PdfExportUnavailableError) {
      return NextResponse.json({ error: error.message }, { status: 501 });
    }
    console.error('Error exporting document:', error);
    return NextResponse.json(
      { error: 'Failed to export document' },
      { status: 500 }
    );
  }
}
