import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { RecordRejected } from '@/lib/records/write';

// POST /api/communities/[id]/join - Join a community (auth required)
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id ?? session?.user?.email;
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;
    let community;
    try {
      community = await communityStorage.join(id, userId);
    } catch (e) {
      if (e instanceof RecordRejected) {
        return NextResponse.json({ error: e.reason }, { status: 403 });
      }
      throw e;
    }
    if (!community) {
      return NextResponse.json({ error: 'Community not found' }, { status: 404 });
    }

    const { vectorClock, timestamp, cid, ...data } = community;
    return NextResponse.json({ ...data, memberCount: data.memberIds.length });
  } catch (error) {
    console.error('Error joining community:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
