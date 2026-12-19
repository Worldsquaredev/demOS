import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { RecordRejected } from '@/lib/records/write';

// DELETE /api/communities/[id]/invites/[inviteeId] — revoke an active
// invite (members only). Writes a 'revoked' invite version.
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string; inviteeId: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id ?? session?.user?.email;
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const { id, inviteeId } = await params;
    try {
      await communityStorage.revokeInvite(id, inviteeId);
    } catch (e) {
      if (e instanceof RecordRejected) {
        return NextResponse.json({ error: e.reason }, { status: 403 });
      }
      throw e;
    }
    return NextResponse.json({ inviteeId, status: 'revoked' });
  } catch (error) {
    console.error('Error revoking invite:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
