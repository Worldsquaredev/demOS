import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { eventService } from '@/lib/events/event-service';
import { communityStorage } from '@/lib/hybrid-storage-community';

// No unscoped channels. HTTP publishers are untrusted clients, so community
// events are server-emitter only; a client can publish only to its own inbox.
async function maySubscribe(channel: unknown, userId: string) {
  if (typeof channel !== 'string') return false;
  if (channel === `user:${userId}`) return true;
  if (channel.startsWith('community:') && channel.length > 10) {
    return communityStorage.isMember(channel.slice(10), userId);
  }
  return false;
}

export async function GET(req: NextRequest) {
  // Get the session
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return new NextResponse('Unauthorized', { status: 401 });
  }

  // Get the channel from query params
  const { searchParams } = new URL(req.url);
  const channel = searchParams.get('channel');
  
  if (!channel) {
    return new NextResponse('Channel is required', { status: 400 });
  }

  if (!(await maySubscribe(channel, session.user.id))) {
    return new NextResponse('Forbidden', { status: 403 });
  }

  // Create a transform stream for SSE
  const stream = new TransformStream();
  const writer = stream.writable.getWriter();
  const encoder = new TextEncoder();

  // Send initial connection message
  void writer.write(encoder.encode(`data: ${JSON.stringify({ type: 'connected', channel })}\n\n`)).catch(() => undefined);

  // Subscribe to the channel
  const unsubscribe = eventService.subscribe(
    channel,
    session.user.id,
    (data) => {
      void writer.write(encoder.encode(`data: ${JSON.stringify(data)}\n\n`)).catch(() => unsubscribe());
    }
  );

  // Handle client disconnect
  req.signal.addEventListener('abort', () => {
    console.log(`Client disconnected from channel: ${channel}`);
    unsubscribe();
    void writer.close().catch(() => undefined);
  });

  // Create and return the response
  return new NextResponse(stream.readable, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  });
}

// Handle POST requests for publishing events
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return new NextResponse('Unauthorized', { status: 401 });
  }

  const { channel, data } = await req.json();
  
  if (!channel) {
    return new NextResponse('Channel is required', { status: 400 });
  }

  if (channel !== `user:${session.user.id}`) {
    return new NextResponse('Forbidden', { status: 403 });
  }

  // Publish the event
  eventService.publish(channel, {
    ...data,
    timestamp: new Date().toISOString(),
    publishedBy: session.user.id,
  });

  return new NextResponse(JSON.stringify({ success: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}
