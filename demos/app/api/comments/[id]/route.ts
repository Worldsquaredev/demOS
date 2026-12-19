import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { commentStorage, canReadCommentTarget, sanitizeComment } from '@/lib/hybrid-storage-social';

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;

// POST /api/comments/[id] — reply to a comment
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) {
      return NextResponse.json({ error: 'You must be signed in to reply' }, { status: 401 });
    }

    const { id } = await params;
    const { content } = await request.json();
    if (!content?.trim()) {
      return NextResponse.json({ error: 'content is required' }, { status: 400 });
    }

    // Replies inherit the parent thread's target visibility — replying
    // is posting, so the same access rule as POST /api/comments applies.
    const parent = await commentStorage.get(id);
    if (!parent) {
      return NextResponse.json({ error: 'Comment not found' }, { status: 404 });
    }
    const targetId = parent.targetId ?? parent.proposalId ?? parent.pollId ?? parent.electionId ?? parent.submissionId;
    if (targetId && !(await canReadCommentTarget(targetId, userId, session?.user?.email))) {
      return NextResponse.json({ error: 'Comment not found' }, { status: 404 });
    }

    const result = await commentStorage.addReply(id, {
      userId,
      content: content.trim(),
      user: {
        id: userId,
        name: session?.user?.name ?? null,
        image: session?.user?.image ?? null,
      },
    });
    if (!result) {
      return NextResponse.json({ error: 'Comment not found' }, { status: 404 });
    }
    return NextResponse.json(sanitizeComment(result.reply), { status: 201 });
  } catch (error) {
    console.error('Error replying to comment:', error);
    return NextResponse.json({ error: 'Failed to reply' }, { status: 500 });
  }
}

// PATCH /api/comments/[id] — author only; edits content (new version, CRDT)
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;
    const { content } = await request.json();
    if (!content?.trim()) {
      return NextResponse.json({ error: 'content is required' }, { status: 400 });
    }

    const comment = await commentStorage.get(id);
    if (!comment) {
      return NextResponse.json({ error: 'Comment not found' }, { status: 404 });
    }
    if (comment.userId !== userId) {
      return NextResponse.json({ error: 'You can only edit your own comments' }, { status: 403 });
    }

    const updated = await commentStorage.edit(id, { content: content.trim() });
    return NextResponse.json(updated);
  } catch (error) {
    console.error('Error editing comment:', error);
    return NextResponse.json({ error: 'Failed to edit comment' }, { status: 500 });
  }
}

// DELETE /api/comments/[id] — author only; removes all versions
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;
    const comment = await commentStorage.get(id);
    if (!comment) {
      return NextResponse.json({ error: 'Comment not found' }, { status: 404 });
    }
    if (comment.userId !== userId) {
      return NextResponse.json({ error: 'You can only delete your own comments' }, { status: 403 });
    }

    await commentStorage.delete(id);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error deleting comment:', error);
    return NextResponse.json({ error: 'Failed to delete comment' }, { status: 500 });
  }
}
