import { NextResponse } from 'next/server';
import {
  proposalAttachmentStorage,
  readAttachmentFile,
  removeAttachmentFile,
} from '@/lib/proposals/local-attachment-storage';
import { assertProposalNotFrozen, checkAttachmentAccess } from '@/lib/proposals/attachment-access';

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

/** RFC 5987 filename: ASCII fallback plus UTF-8 encoded name. */
const contentDisposition = (kind: 'inline' | 'attachment', name: string) => {
  // Strip unpaired surrogates first — encodeURIComponent throws on them.
  const clean = name.replace(/[\uD800-\uDFFF]/g, '');
  const fallback = clean.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_') || 'attachment';
  return `${kind}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(clean)}`;
};

const notFound = () => new NextResponse('Attachment not found', { status: 404 });

// GET /api/proposals/[id]/attachments/[attachmentId] - Download bytes
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; attachmentId: string }> }
) {
  try {
    const { id, attachmentId } = await params;
    const access = await checkAttachmentAccess(id, false);
    if (!access.ok) return access.response;

    const record = await proposalAttachmentStorage.get(attachmentId);
    if (!record || record.proposalId !== id) return notFound();

    let bytes: Buffer;
    try {
      bytes = await readAttachmentFile(record);
    } catch {
      return notFound();
    }

    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        'Content-Type': record.type,
        'Content-Length': String(bytes.length),
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Cache-Control': 'private, no-store',
        'Content-Disposition': contentDisposition(IMAGE_TYPES.has(record.type) ? 'inline' : 'attachment', record.name),
      },
    });
  } catch (error) {
    console.error('Error downloading attachment:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}

// DELETE /api/proposals/[id]/attachments/[attachmentId] - Remove a file
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string; attachmentId: string }> }
) {
  try {
    const { id, attachmentId } = await params;
    const access = await checkAttachmentAccess(id, true);
    if (!access.ok) return access.response;

    const frozen = await assertProposalNotFrozen(id);
    if (frozen) return frozen;

    const record = await proposalAttachmentStorage.get(attachmentId);
    if (!record || record.proposalId !== id) return notFound();

    // File first, metadata second; a missing file is idempotent.
    await removeAttachmentFile(record).catch(() => {});
    await proposalAttachmentStorage.delete(attachmentId);

    return new NextResponse(null, { status: 204 });
  } catch (error) {
    console.error('Error deleting attachment:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}
