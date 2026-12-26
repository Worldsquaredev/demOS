import { NextResponse } from 'next/server';
import { verifyPeerAuth } from '@/lib/peer-auth';
import { readBoundedText } from '@/lib/bounded-body';
import { handleInviteRequest } from '@/lib/network/invites';

export const dynamic = 'force-dynamic';

// POST /api/invite/request — a join request for an invite link this
// device made (reached over Tor through the LAN proxy). Peer-authenticated:
// the asker signs with its network key.
export async function POST(request: Request) {
  const peer = await verifyPeerAuth(request).catch(() => ({ ok: false as const, status: 401, error: 'Peer auth failed' }));
  if (!peer.ok) return NextResponse.json({ error: peer.error }, { status: peer.status });
  const raw = await readBoundedText(request, 4096);
  if (raw === null) return NextResponse.json({ error: 'Too large' }, { status: 413 });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ error: 'Malformed body' }, { status: 400 }); }
  return NextResponse.json(handleInviteRequest(body), { headers: { 'Cache-Control': 'no-store' } });
}
