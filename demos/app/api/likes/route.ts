import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { likeStorage } from '@/lib/hybrid-storage-social';

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;

// POST /api/likes — toggle a like on a target (one per user+target)
export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) {
      return NextResponse.json({ error: 'You must be signed in to like' }, { status: 401 });
    }

    const { targetId } = await request.json();
    if (!targetId) {
      return NextResponse.json({ error: 'targetId is required' }, { status: 400 });
    }

    const existing = await likeStorage.getForUser(userId, targetId);
    if (existing) {
      await likeStorage.delete(existing.id);
      return NextResponse.json({ liked: false });
    }

    const like = await likeStorage.create(userId, targetId);
    return NextResponse.json({ liked: true, like }, { status: 201 });
  } catch (error) {
    console.error('Error toggling like:', error);
    return NextResponse.json({ error: 'Failed to toggle like' }, { status: 500 });
  }
}

// GET /api/likes?targetId=<id> — like count + whether caller liked
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const targetId = searchParams.get('targetId');
    if (!targetId) {
      return NextResponse.json({ error: 'targetId is required' }, { status: 400 });
    }

    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    const likes = await likeStorage.forTarget(targetId);
    return NextResponse.json({
      count: likes.length,
      liked: userId ? likes.some((l: any) => l.userId === userId) : false,
    });
  } catch (error) {
    console.error('Error fetching likes:', error);
    return NextResponse.json({ error: 'Failed to fetch likes' }, { status: 500 });
  }
}
