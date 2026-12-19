import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { listCandidates } from '@/lib/network/discovery';

const { checkForUpdates } = require('../../../desktop/kit-update.cjs');

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// GET /api/kit/update-check — session-gated (the owner's browser only; peers
// see nothing new — their manifest route is already public). Polls each
// discovered peer's public /api/kit/manifest with a bounded timeout, verifies
// the signature, and lists only strictly newer versions (ADR 028: no
// downgrades). Runs only while Settings is open or on explicit request.
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!(session?.user?.id ?? session?.user?.email)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const peers = listCandidates().filter((p) => p.did && p.origin);
  const result = await checkForUpdates({ peers });
  return NextResponse.json(result);
}
