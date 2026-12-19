import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { communityStorage, eventStorage } from '@/lib/hybrid-storage-community';
import { v4 as uuidv4 } from 'uuid';

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;

const eventSchema = z.object({
  title: z.string().min(3).max(200),
  description: z.string().max(2000).optional(),
  start: z.string().datetime(),
  end: z.string().datetime().optional(),
  link: z.string().url().optional().or(z.literal('')), // Zoom/Meet/etc.
});

// GET — events for the community, soonest first
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const events = await eventStorage.forCommunity(id);
    events.sort((a: any, b: any) => (a.start ?? '').localeCompare(b.start ?? ''));
    return NextResponse.json({ data: events });
  } catch (error) {
    console.error('Error fetching events:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

// POST — members schedule an event (meeting link lives in `link`)
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await params;
    if (!(await communityStorage.isMember(id, userId))) {
      return NextResponse.json({ error: 'Members only' }, { status: 403 });
    }

    const parsed = eventSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
    }

    const event = {
      id: uuidv4(),
      communityId: id,
      ...parsed.data,
      createdById: userId,
      createdAt: new Date().toISOString(),
    };
    await eventStorage.put(event.id, event);
    return NextResponse.json(event, { status: 201 });
  } catch (error) {
    console.error('Error creating event:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
