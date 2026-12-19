import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { commentStorage, canReadCommentTarget, sanitizeComment } from '@/lib/hybrid-storage-social';

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;

// GET /api/comments?targetId=<id> — comments for a proposal/poll/election/submission.
// The thread inherits the target's visibility: anything the caller may
// not read (private proposal, snapshotted-out poll, draft election,
// someone else's submission, unknown id) is indistinguishable from a
// missing target.
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const targetId = searchParams.get('targetId');
    if (!targetId) {
      return NextResponse.json({ error: 'targetId is required' }, { status: 400 });
    }

    const session = await getServerSession(authOptions);
    const userId = userKey(session) ?? null;
    if (!(await canReadCommentTarget(targetId, userId, session?.user?.email))) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    const comments = await commentStorage.getForTarget(targetId);
    return NextResponse.json(comments.map(sanitizeComment));
  } catch (error) {
    console.error('Error fetching comments:', error);
    return NextResponse.json({ error: 'Failed to fetch comments' }, { status: 500 });
  }
}

// POST /api/comments — create a comment on a target the caller can read
export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) {
      return NextResponse.json({ error: 'You must be signed in to comment' }, { status: 401 });
    }

    const body = await request.json();
    const { targetId, content, parentId } = body;
    if (!targetId || !content?.trim()) {
      return NextResponse.json({ error: 'targetId and content are required' }, { status: 400 });
    }

    if (!(await canReadCommentTarget(targetId, userId, session?.user?.email))) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    const comment = await commentStorage.create({
      userId,
      targetId,
      content: content.trim(),
      parentId: parentId ?? null,
      user: {
        id: userId,
        name: session?.user?.name ?? null,
        image: session?.user?.image ?? null,
      },
    });
    return NextResponse.json(sanitizeComment(comment), { status: 201 });
  } catch (error) {
    console.error('Error creating comment:', error);
    return NextResponse.json({ error: 'Failed to create comment' }, { status: 500 });
  }
}
