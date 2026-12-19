import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '../../auth/[...nextauth]/route';
import { addXP } from '@/lib/gamification';
import { userStorage } from '@/lib/hybrid-storage-user';
import hybridStorage from '@/lib/hybrid-storage';
import { pickHeads } from '@/lib/crdt-merge';

// Get user's XP and leaderboard position
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const userId = session.user.id;
    const user = await userStorage.ensure(userId);
    const allUsers = pickHeads(await hybridStorage.query<any>({ type: 'user' }) as any)
      .map((o: any) => o.data ?? o);
    const opted = allUsers.filter((u: any) => u.leaderboardOptIn !== false);
    // Public projection: the leaderboard only renders id/name/image/
    // level/xp — raw user records carry email and other private metadata.
    const project = (u: any) => ({
      id: u.id,
      name: u.name ?? null,
      image: u.image ?? null,
      level: u.level ?? 1,
      xp: u.xp ?? 0,
    });
    const leaderboard = [...opted].sort((a: any, b: any) => (b.xp ?? 0) - (a.xp ?? 0)).slice(0, 10).map(project);
    const rank = opted.sort((a: any, b: any) => (b.xp ?? 0) - (a.xp ?? 0))
      .findIndex((u: any) => u.id === userId) + 1 || null;

    return NextResponse.json({
      xp: user.xp,
      level: user.level,
      currentStreak: user.currentStreak,
      longestStreak: user.longestStreak,
      leaderboardOptIn: user.leaderboardOptIn,
      rank,
      leaderboard,
    });
  } catch (error) {
    console.error('Error fetching XP data:', error);
    return NextResponse.json({ error: 'Failed to fetch XP data' }, { status: 500 });
  }
}

// Add XP for an activity
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { activityType, metadata = {} } = await request.json();

    if (!activityType) {
      return NextResponse.json(
        { error: 'Activity type is required' },
        { status: 400 }
      );
    }

    const result = await addXP(session.user.id, activityType, metadata);

    return NextResponse.json({
      success: result.success,
      xpEarned: result.xpEarned,
      levelUp: result.levelUp,
      newLevel: result.newLevel,
    });
  } catch (error) {
    console.error('Error adding XP:', error);
    return NextResponse.json(
      { error: 'Failed to add XP' },
      { status: 500 }
    );
  }
}

// Toggle leaderboard participation
export async function PATCH(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { optIn } = await request.json();

    if (typeof optIn !== 'boolean') {
      return NextResponse.json(
        { error: 'optIn must be a boolean' },
        { status: 400 }
      );
    }

    await userStorage.ensure(session.user.id);
    const user = await userStorage.update(session.user.id, { leaderboardOptIn: optIn });

    return NextResponse.json({
      success: true,
      leaderboardOptIn: user.leaderboardOptIn,
    });
  } catch (error) {
    console.error('Error updating leaderboard preference:', error);
    return NextResponse.json(
      { error: 'Failed to update leaderboard preference' },
      { status: 500 }
    );
  }
}
