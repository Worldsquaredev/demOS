import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { listCandidates } from '@/lib/network/discovery';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// GET /api/kit/peers — same-origin UI view of discovered peer origins for
// the "fetch kit from a device" picker. Session-gated: unlike
// /api/storage/peers (peer-auth, for node-to-node), this serves the local
// owner's browser and returns only DID, origin and lastSeen.
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!(session?.user?.id ?? session?.user?.email)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return NextResponse.json(
    listCandidates().filter((p) => p.did).map(({ did, origin, lastSeen }) => ({ did, origin, lastSeen })),
  );
}
