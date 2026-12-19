import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { RecordRejected } from '@/lib/records/write';
import { z } from 'zod';

const inviteSchema = z.object({ inviteeId: z.string().min(1) });

// POST /api/communities/[id]/invites — invite an account to this
// community (members only; required before they can join a private
// community). Writes an `invite` entry keyed communityId|inviteeId.
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id ?? session?.user?.email;
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const parsed = inviteSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'inviteeId is required' }, { status: 400 });
    }
    const community = await communityStorage.get(id);
    if (!community) {
      return NextResponse.json({ error: 'Community not found' }, { status: 404 });
    }
    try {
      await communityStorage.invite(id, parsed.data.inviteeId);
    } catch (e) {
      if (e instanceof RecordRejected) {
        return NextResponse.json({ error: e.reason }, { status: 403 });
      }
      throw e;
    }
    return NextResponse.json({ inviteeId: parsed.data.inviteeId, status: 'active' }, { status: 201 });
  } catch (error) {
    console.error('Error inviting member:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
