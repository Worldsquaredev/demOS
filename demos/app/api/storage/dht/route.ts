import { NextResponse } from 'next/server';
import storage from '@/lib/hybrid-storage';
import { verifyPeerAuth } from '@/lib/peer-auth';
import { answerFindNode } from '@/lib/network/dht';
import { RESPONSE_DID_HEADER, RESPONSE_PROOF_HEADER } from '../../../../lib/core/records/dht';

export const dynamic = 'force-dynamic';

const noCache = { 'Cache-Control': 'private, no-store' };

// GET /api/storage/dht?target=<did>&challenge=<32 hex>
// Kademlia FIND_NODE over peer auth: the k closest signed node records this
// node holds, plus its own record, all signed over the request + challenge.
export async function GET(request: Request) {
  const peer = await verifyPeerAuth(request).catch(() => ({ ok: false as const, status: 401, error: 'Peer auth failed' }));
  if (!peer.ok) return NextResponse.json({ error: peer.error }, { status: peer.status, headers: noCache });
  const { identityFor } = await import('@/lib/network/network-key');
  const signer = identityFor(request, storage.nodeRelayIdentity());
  if (!signer) return NextResponse.json({ error: 'Node locked' }, { status: 503, headers: noCache });
  const answer = await answerFindNode(request, signer, peer.did);
  if (!answer) return NextResponse.json({ error: 'Invalid lookup' }, { status: 400, headers: noCache });
  return new NextResponse(answer.body, { headers: {
    ...noCache, 'Content-Type': 'application/json',
    [RESPONSE_DID_HEADER]: signer.did, [RESPONSE_PROOF_HEADER]: answer.proof,
  } });
}
