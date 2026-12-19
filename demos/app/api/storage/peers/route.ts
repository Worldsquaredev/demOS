import { NextResponse } from 'next/server';
import { verifyPeerAuth } from '@/lib/peer-auth';
import { listCandidates } from '@/lib/network/discovery';
import storage from '@/lib/hybrid-storage';
import { getContactSharing, offeredContactOrigin } from '@/lib/network/contact-sharing';

export const dynamic = 'force-dynamic';

const noCache = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request) {
  const peer = await verifyPeerAuth(request).catch(() => ({ ok: false as const, status: 401, error: 'Peer auth failed' }));
  if (!peer.ok) return NextResponse.json({ error: peer.error }, { status: peer.status, headers: noCache });
  const supportsContacts = request.headers.get('x-demos-peer-contacts') === '1';
  const selfOrigin = offeredContactOrigin();
  const selfDid = selfOrigin ? storage.nodeRelayIdentity()?.did.toLowerCase() : undefined;
  const peers = listCandidates()
    .filter(p => p.did && p.origin !== selfOrigin && p.did.toLowerCase() !== selfDid && (supportsContacts || !p.contact))
    .map(({ did, origin, lastSeen, relayOnly, contact }) => ({ did, origin, lastSeen, relayOnly, contact }));
  if (supportsContacts && selfOrigin && selfDid && await getContactSharing().catch(() => false)) {
    peers.unshift({ did: selfDid, origin: selfOrigin, lastSeen: Date.now(), relayOnly: undefined, contact: true });
  }
  // ADR 085: this node's onion address, under its account-free network key.
  const { torSupportOrigin } = await import('@/lib/network/tor-routes');
  const { networkSigner } = await import('@/lib/network/network-key');
  const onion = torSupportOrigin();
  if (onion) peers.unshift({ did: networkSigner().did, origin: onion, lastSeen: Date.now(), relayOnly: undefined, contact: undefined });
  return NextResponse.json(peers, { headers: noCache });
}
