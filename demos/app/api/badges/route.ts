import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { badgeAwardStorage } from '@/lib/hybrid-storage-user';
import { BADGE_DEFINITIONS } from '@/lib/gamification/badge.types';
import { badgeService } from '@/lib/gamification/badge.service';

type Badge = {
  id: string;
  name: string;
  description: string;
  icon: string;
  rarity: string;
  category: string;
  xpReward: number;
  hidden?: boolean;
  metadata?: any;
  createdAt: Date;
  updatedAt: Date;
};

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    
    if (!session?.user?.id) {
      return new NextResponse(
        JSON.stringify({ error: 'Unauthorized' }), 
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Get user's badges with progress
    const userBadges = await badgeService.getUserBadges(session.user.id);

    // Define the badge type for the formatted response
    interface FormattedBadge {
      id: string;
      name: string;
      description: string;
      icon: string;
      rarity: string;
      category: string;
      xpReward: number;
      progress: {
        current: number;
        required: number;
        percentage: number;
      };
      unlocked: boolean;
      unlockedAt: Date | null | undefined;
      hidden: boolean | undefined;
      metadata: any;
    }

    // Format the response
    const formattedBadges: FormattedBadge[] = userBadges.map((badge: any) => ({
      id: badge.id,
      name: badge.name,
      description: badge.description,
      icon: badge.icon,
      rarity: badge.rarity,
      category: badge.category,
      xpReward: badge.xpReward,
      progress: {
        current: badge.progress || 0,
        required: badge.required || 1,
        percentage: Math.min(100, Math.round(((badge.progress || 0) / (badge.required || 1)) * 100)),
      },
      unlocked: badge.completed,
      unlockedAt: badge.achievedAt,
      hidden: badge.hidden,
      metadata: badge.metadata || {},
    }));

    // Group badges by category
    const badgesByCategory = formattedBadges.reduce((acc: Record<string, FormattedBadge[]>, badge: FormattedBadge) => {
      const category = badge.category || 'other';
      if (!acc[category]) {
        acc[category] = [];
      }
      acc[category].push(badge);
      return acc;
    }, {} as Record<string, typeof formattedBadges>);

    return NextResponse.json({ 
      badges: formattedBadges,
      categories: badgesByCategory,
      total: formattedBadges.length,
      unlocked: formattedBadges.filter(b => b.unlocked).length,
    });
    
  } catch (error) {
    console.error('Error fetching badges:', error);
    return new NextResponse(
      JSON.stringify({ error: 'Failed to fetch badges' }), 
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

// Handle awarding badges (for testing and admin purposes)
export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    
    // Only allow admins to award badges
    if (!session?.user?.isAdmin) {
      return new NextResponse(
        JSON.stringify({ error: 'Forbidden' }), 
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const { userId, badgeId, metadata } = await request.json();

    if (!userId || !badgeId) {
      return new NextResponse(
        JSON.stringify({ error: 'Missing required fields: userId and badgeId are required' }), 
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Check if badge exists (definitions live in code)
    const badge = BADGE_DEFINITIONS[badgeId as keyof typeof BADGE_DEFINITIONS];

    if (!badge) {
      return new NextResponse(
        JSON.stringify({ error: 'Badge not found' }), 
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Check if user already has this badge
    const existingAward = await badgeAwardStorage.getForUserAndBadge(userId, badgeId);

    if (existingAward) {
      return new NextResponse(
        JSON.stringify({ 
          error: 'User already has this badge',
          award: existingAward,
        }), 
        { 
          status: 400,
          headers: { 'Content-Type': 'application/json' }
        }
      );
    }


    // Award the badge
    const award = await badgeService.awardBadge(userId, badgeId as any);

    return NextResponse.json({ 
      success: true, 
      award,
    });
    
  } catch (error) {
    console.error('Error awarding badge:', error);
    return new NextResponse(
      JSON.stringify({ 
        error: 'Internal server error',
        details: error instanceof Error ? error.message : 'Unknown error'
      }), 
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

