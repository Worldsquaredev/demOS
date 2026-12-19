import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '../../auth/[...nextauth]/route';
import { badgeAwardStorage } from '@/lib/hybrid-storage-user';
import { BADGE_DEFINITIONS } from '@/lib/gamification/badge.types';
import { v4 as uuidv4 } from 'uuid';

// Get all available badges — definitions live in code (BADGE_DEFINITIONS),
// not a database table.
export async function GET() {
  try {
    const badges = Object.entries(BADGE_DEFINITIONS)
      .map(([type, d]) => ({ ...d, type }))
      .sort((a, b) => a.type.localeCompare(b.type));
    return NextResponse.json(badges);
  } catch (error) {
    console.error('Error fetching badges:', error);
    return NextResponse.json({ error: 'Failed to fetch badges' }, { status: 500 });
  }
}

// Award a badge to a user
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { badgeId, userId } = await request.json();

    if (!badgeId) {
      return NextResponse.json({ error: 'Badge ID is required' }, { status: 400 });
    }

    // badgeId is a BadgeType key in BADGE_DEFINITIONS
    const definition = BADGE_DEFINITIONS[badgeId as keyof typeof BADGE_DEFINITIONS];
    if (!definition) {
      return NextResponse.json({ error: 'Badge not found' }, { status: 404 });
    }

    // Badges are self-earned only: there is no admin/system award path,
    // so awarding to another account is always forgery.
    if (userId && userId !== session.user.id) {
      return NextResponse.json({ error: 'Badges can only be earned for your own account' }, { status: 403 });
    }
    const targetUser = session.user.id;
    const existing = await badgeAwardStorage.getForUserAndBadge(targetUser, badgeId);
    if (existing) {
      return NextResponse.json({ error: 'User already has this badge' }, { status: 400 });
    }

    const award = {
      id: uuidv4(),
      userId: targetUser,
      badgeId,
      type: badgeId,
      xpEarned: definition.xpReward,
      awardedAt: new Date().toISOString(),
    };
    await badgeAwardStorage.put(award.id, award);
    return NextResponse.json({ ...award, badge: { ...definition, type: badgeId } });
  } catch (error) {
    console.error('Error awarding badge:', error);
    return NextResponse.json({ error: 'Failed to award badge' }, { status: 500 });
  }
}
