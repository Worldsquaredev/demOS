import { NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import {
  AttachmentValidationError,
  MAX_ATTACHMENTS_PER_PROPOSAL,
  persistAttachmentFile,
  proposalAttachmentStorage,
  publicAttachment,
  removeAttachmentFile,
  sanitizeAttachmentName,
} from '@/lib/proposals/local-attachment-storage';
import { assertProposalNotFrozen, checkAttachmentAccess } from '@/lib/proposals/attachment-access';
import path from 'path';

// GET /api/proposals/[id]/attachments - List attachments (read access)
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const access = await checkAttachmentAccess(id, false);
    if (!access.ok) return access.response;

    const attachments = await proposalAttachmentStorage.forProposal(id);
    return NextResponse.json(attachments.map(publicAttachment));
  } catch (error) {
    console.error('Error listing attachments:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}

// POST /api/proposals/[id]/attachments - Upload one file (write access)
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const access = await checkAttachmentAccess(id, true);
    if (!access.ok) return access.response;

    const frozen = await assertProposalNotFrozen(id);
    if (frozen) return frozen;

    const existing = await proposalAttachmentStorage.forProposal(id);
    if (existing.length >= MAX_ATTACHMENTS_PER_PROPOSAL) {
      return new NextResponse(`A proposal can have at most ${MAX_ATTACHMENTS_PER_PROPOSAL} files`, { status: 409 });
    }

    const form = await request.formData().catch(() => null);
    const file = (form as any)?.get?.('file');
    if (!file || typeof file !== 'object') {
      return new NextResponse('No file provided', { status: 400 });
    }

    const attachmentId = uuidv4();
    let persisted;
    try {
      persisted = await persistAttachmentFile(attachmentId, file as File);
    } catch (error) {
      if (error instanceof AttachmentValidationError) {
        return new NextResponse(error.message, { status: 400 });
      }
      throw error;
    }

    const ext = path.extname(persisted.storageName);
    const record = {
      id: attachmentId,
      proposalId: id,
      name: sanitizeAttachmentName((file as File).name ?? '', ext),
      type: persisted.type,
      size: persisted.size,
      storageName: persisted.storageName,
      createdAt: new Date().toISOString(),
      uploadedById: access.userId,
      uploadedByName: access.userName,
    };

    try {
      await proposalAttachmentStorage.put(record);
    } catch (error) {
      // Metadata failed — never leave an orphaned file behind.
      await removeAttachmentFile(record).catch(() => {});
      throw error;
    }

    return NextResponse.json(publicAttachment(record), { status: 201 });
  } catch (error) {
    console.error('Error uploading attachment:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}
