import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { goalStorage } from '@/lib/hybrid-storage-user';
import { v4 as uuidv4 } from 'uuid';

// Get user's goals
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const goals = (await goalStorage.getForUser(session.user.id))
      .sort((a: any, b: any) =>
        (a.isCompleted === b.isCompleted ? 0 : a.isCompleted ? 1 : -1) ||
        new Date(a.expiresAt ?? '9999').getTime() - new Date(b.expiresAt ?? '9999').getTime() ||
        new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime()
      );
    return NextResponse.json(goals);
  } catch (error) {
    console.error('Error fetching goals:', error);
    return NextResponse.json({ error: 'Failed to fetch goals' }, { status: 500 });
  }
}

// Create a new goal
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { title, description, targetValue, expiresAt } = await request.json();

    if (!title || !targetValue) {
      return NextResponse.json(
        { error: 'Title and target value are required' },
        { status: 400 }
      );
    }
    const parsedTarget = parseInt(targetValue, 10);
    if (!Number.isFinite(parsedTarget) || parsedTarget <= 0) {
      return NextResponse.json(
        { error: 'Target value must be a positive number' },
        { status: 400 }
      );
    }
    if (expiresAt && !Number.isFinite(new Date(expiresAt).getTime())) {
      return NextResponse.json(
        { error: 'expiresAt must be a valid date' },
        { status: 400 }
      );
    }

    const goal = {
      id: uuidv4(),
      userId: session.user.id,
      title,
      description,
      targetValue: parsedTarget,
      currentValue: 0,
      isCompleted: false,
      expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
      createdAt: new Date().toISOString(),
    };
    await goalStorage.put(goal.id, goal);
    return NextResponse.json(goal);
  } catch (error) {
    console.error('Error creating goal:', error);
    return NextResponse.json({ error: 'Failed to create goal' }, { status: 500 });
  }
}

// Update goal progress
export async function PATCH(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { goalId, incrementBy = 1 } = await request.json();

    if (!goalId) {
      return NextResponse.json({ error: 'Goal ID is required' }, { status: 400 });
    }

    const goal = (await goalStorage.getForUser(session.user.id)).find((g: any) => g.id === goalId);
    if (!goal) {
      return NextResponse.json(
        { error: 'Goal not found or access denied' },
        { status: 404 }
      );
    }
    if (goal.isCompleted) {
      return NextResponse.json({ error: 'Goal is already completed' }, { status: 400 });
    }

    const parsedIncrement = parseInt(incrementBy, 10);
    if (!Number.isFinite(parsedIncrement) || parsedIncrement <= 0) {
      return NextResponse.json(
        { error: 'incrementBy must be a positive number' },
        { status: 400 }
      );
    }

    const newValue = (goal.currentValue ?? 0) + parsedIncrement;
    const isCompleted = newValue >= goal.targetValue;
    const { cid, ...data } = goal;
    const updatedGoal = {
      ...data,
      currentValue: Math.min(newValue, goal.targetValue),
      isCompleted,
      completedAt: isCompleted ? new Date().toISOString() : goal.completedAt,
      updatedAt: new Date().toISOString(),
    };
    await goalStorage.put(goalId, updatedGoal);
    return NextResponse.json(updatedGoal);
  } catch (error) {
    console.error('Error updating goal:', error);
    return NextResponse.json({ error: 'Failed to update goal' }, { status: 500 });
  }
}
