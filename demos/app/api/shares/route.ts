import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { shareStorage } from '@/lib/hybrid-storage-social';

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;

// POST /api/shares — record a share of a target
export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) {
      return NextResponse.json({ error: 'You must be signed in to share' }, { status: 401 });
    }

    const { targetId, channel } = await request.json();
    if (!targetId) {
      return NextResponse.json({ error: 'targetId is required' }, { status: 400 });
    }

    const share = await shareStorage.create(userId, targetId, { channel: channel ?? null });
    return NextResponse.json(share, { status: 201 });
  } catch (error) {
    console.error('Error recording share:', error);
    return NextResponse.json({ error: 'Failed to record share' }, { status: 500 });
  }
}

// GET /api/shares?targetId=<id> — share count
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const targetId = searchParams.get('targetId');
    if (!targetId) {
      return NextResponse.json({ error: 'targetId is required' }, { status: 400 });
    }
    const shares = await shareStorage.forTarget(targetId);
    return NextResponse.json({ count: shares.length });
  } catch (error) {
    console.error('Error fetching shares:', error);
    return NextResponse.json({ error: 'Failed to fetch shares' }, { status: 500 });
  }
}
