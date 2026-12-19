import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { verifyReceipt } from '@/lib/vote-verification';

// GET /api/votes/verify?receipt=... - Verify a ballot receipt.
// The receipt is the ballot version's cid: it proves that exact signed
// version exists, whether it is still the counted head, and where it
// sits in the community's signed log. Public for community ballots;
// a private-community ballot resolves only for members — outsiders get
// the same not-found response as an unknown receipt. Voter ids are
// never returned.
export async function GET(request: Request) {
  try {
    const receipt = new URL(request.url).searchParams.get('receipt')?.trim();
    if (!receipt) {
      return NextResponse.json({ error: 'receipt is required' }, { status: 400 });
    }
    const session = await getServerSession(authOptions).catch(() => null);
    const userId = session?.user?.id ?? session?.user?.email ?? null;
    return NextResponse.json(await verifyReceipt(receipt, userId));
  } catch (error) {
    console.error('Failed to verify vote receipt:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
