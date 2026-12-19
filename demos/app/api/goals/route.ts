import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { goalService } from '@/lib/gamification/goal.service';
import { GoalProgressUpdate } from '@/lib/gamification/goal.types';

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return new NextResponse('Unauthorized', { status: 401 });
    }

    const goals = await goalService.getUserGoals(session.user.id);
    return NextResponse.json(goals);
  } catch (error) {
    console.error('Failed to fetch goals:', error);
    return new NextResponse('Internal server error', { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return new NextResponse('Unauthorized', { status: 401 });
    }

    const body = (await request.json()) as Omit<GoalProgressUpdate, 'userId'>;
    const result = await goalService.updateGoalProgress({
      ...body,
      userId: session.user.id,
    });

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof RangeError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error('Failed to update goal progress:', error);
    return new NextResponse('Internal server error', { status: 500 });
  }
}

// This is a workaround for Next.js 13+ API routes
export const dynamic = 'force-dynamic';

