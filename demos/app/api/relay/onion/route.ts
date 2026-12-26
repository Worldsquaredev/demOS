import { NextResponse } from 'next/server';
import { verifyPeerAuth } from '@/lib/peer-auth';
import { readBoundedText } from '@/lib/bounded-body';
import hybridStorage from '@/lib/hybrid-storage';
import { peelOnion, MAX_WIRE_BYTES, type OnionMsg } from '../../../../lib/core/relay/onion';
import { createRateLimiter } from '../../../../lib/core/relay/rate-limit';
import { markSeen, enqueue, relayCounters } from '@/lib/relay/pool';

// POST /api/relay/onion — M4b-4 relay hop. Peer-auth required (same
// open/allowlist semantics as sync). Peels one layer and queues the
// result behind a random delay; the background pool flush forwards it
// or engine-ingests a delivered record. Never logs routes or payload.

/** Per-peer-DID sliding-window limit: 120 messages/hour. */
const limiter = createRateLimiter(120, 3600_000);

export async function POST(request: Request) {
  const peer = await verifyPeerAuth(request)
    .catch(() => ({ ok: false as const, status: 401, error: 'Peer auth failed' }));
  if (!peer.ok) return NextResponse.json({ error: peer.error }, { status: peer.status });

  const raw = await readBoundedText(request, MAX_WIRE_BYTES);
  if (raw === null) {
    return NextResponse.json({ error: 'Message too large' }, { status: 413 });
  }
  if (limiter.limited(peer.did ?? 'unknown')) {
    return NextResponse.json({ error: 'Rate limited' }, { status: 429 });
  }
  let msg: OnionMsg;
  try {
    msg = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'Malformed body' }, { status: 400 });
  }
  const { identityFor } = await import('@/lib/network/network-key');
  const id = identityFor(request, hybridStorage.nodeRelayIdentity());
  if (!id) return NextResponse.json({ error: 'No relay key' }, { status: 503 });

  // Replay guard before peeling — a duplicate ciphertext is a replay,
  // whatever its layer contains.
  if (!markSeen(msg)) {
    return NextResponse.json({ error: 'Replay' }, { status: 409 });
  }
  let peeled;
  try {
    peeled = peelOnion(msg, id.privateKey);
  } catch (e) {
    const reason = (e as Error)?.message === 'expired-layer' ? 'expired' : 'bad-layer';
    return NextResponse.json({ error: reason }, { status: 400 });
  }
  const item = 'deliver' in peeled
    ? { record: peeled.deliver }
    : { next: peeled.next, inner: peeled.inner };
  // The hop this layer arrived from is the delivered record's ingest
  // source — its gpoll verify budget is charged for bad ring sigs.
  if (!enqueue(item, undefined, peer.did ?? 'unknown')) {
    return NextResponse.json({ error: 'Pool full' }, { status: 503 });
  }
  return NextResponse.json({ queued: true, relay: relayCounters() });
}
