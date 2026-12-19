import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { streakFreezeService } from '@/lib/gamification/streak-freeze.service';

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const streakFreezeInfo = await streakFreezeService.getUserStreakFreezeInfo(session.user.id);
    
    return NextResponse.json({
      success: true,
      data: streakFreezeInfo
    });
    
  } catch (error) {
    console.error('Error getting streak freeze info:', error);
    return NextResponse.json(
      { error: 'Failed to get streak freeze info' },
      { status: 500 }
    );
  }
}

export async function POST() {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const result = await streakFreezeService.purchaseStreakFreeze(session.user.id);
    
    return NextResponse.json({
      success: true,
      data: result
    });
    
  } catch (error: any) {
    console.error('Error purchasing streak freeze:', error);
    return NextResponse.json(
      { 
        error: error.message || 'Failed to purchase streak freeze',
        code: error.code
      },
      { status: 400 }
    );
  }
}

export async function PUT() {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const result = await streakFreezeService.useStreakFreeze(session.user.id);
    
    return NextResponse.json({
      success: true,
      data: result
    });
    
  } catch (error: any) {
    console.error('Error using streak freeze:', error);
    return NextResponse.json(
      { 
        error: error.message || 'Failed to use streak freeze',
        code: error.code
      },
      { status: 400 }
    );
  }
}

