import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { userStorage } from '@/lib/hybrid-storage-user';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);

    // Only allow users to view their own XP data
    if (!session || session.user.id !== (await params).id) {
      return new NextResponse('Unauthorized', { status: 401 });
    }

    const user = await userStorage.ensure((await params).id);
    if (!user) {
      return new NextResponse('User not found', { status: 404 });
    }

    return NextResponse.json({
      id: user.id,
      xp: user.xp || 0,
      level: user.level || 0,
      currentStreak: user.currentStreak || 0,
      longestStreak: user.longestStreak || 0,
      lastActivityDate: user.lastActivityDate ?? null,
      totalActivities: user.totalActivities || 0,
    });
  } catch (error) {
    console.error('Error fetching user XP:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}
