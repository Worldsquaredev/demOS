import { NextResponse } from 'next/server';
import { listCandidates } from '@/lib/network/discovery';
import { offeredContactOrigin } from '@/lib/network/contact-sharing';

// GET /api/public/peers
// M8a: unauthenticated, read-only candidate list for the static public
// site's light-client peer exchange (the peer-authenticated variant
// stays at /api/storage/peers). Returns origins/DIDs the node has seen;
// the light client still verifies every record it pulls, so a bad
// candidate can only cost reachability, not integrity.
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };

export async function GET() {
  const selfOrigin = offeredContactOrigin();
  const peers = listCandidates()
    .filter(p => !p.contact && p.origin !== selfOrigin && (p.did || p.origin))
    .map(({ did, origin, lastSeen }) => ({ did, origin, lastSeen }));
  return NextResponse.json({ peers }, { headers: CORS });
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}
