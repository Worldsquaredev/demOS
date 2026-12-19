import { NextResponse } from 'next/server';
import hybridStorage from '@/lib/hybrid-storage';
import { relayPubKey } from '../../../../lib/core/relay/onion';

// GET /api/relay/key — advertise this node's relay hop key (the durable
// node identity's compressed secp256k1 pubkey). Callers verify
// address(publicKey) === the did's address; no signature needed.
export async function GET(request: Request) {
  // ADR 085: over Tor the relay key is the account-free network key.
  const { identityFor } = await import('@/lib/network/network-key');
  const id = identityFor(request, hybridStorage.nodeRelayIdentity());
  if (!id) return NextResponse.json({ error: 'No node identity' }, { status: 503 });
  return NextResponse.json({ did: id.did, publicKey: relayPubKey(id.privateKey) });
}
