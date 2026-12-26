import { NextResponse } from 'next/server';
import hybridStorage from '@/lib/hybrid-storage';
import { verifyPeerAuth } from '@/lib/peer-auth';
import { readBoundedText } from '@/lib/bounded-body';
import type { SignedObject } from '@/lib/hybrid-storage';
import { SYNC_EXCLUDED_TYPES, isSyncable, servablePage } from '@/lib/public-read';
import { privateKeyToAccount } from 'viem/accounts';
import { DISCOVERY_CHALLENGE, discoveryPageMessage, labDiscoveryOrigin } from '../../../../lib/core/records/lab-discovery';
import { RESPONSE_CHALLENGE_HEADER } from '../../../../lib/core/records/dht';

// Merge/staleness logic lives in hybridStorage.ingest — shared with the
// pull loop. Concurrent writes to the same logical object merge via
// vector-clock CRDT semantics (see app/lib/crdt-merge.ts).

// One push: room for a record at the engine's size limit, and the same
// object count the phone accepts.
const MAX_PUSH_BYTES = 16 * 1024 * 1024;
const MAX_PUSH_OBJECTS = 200;

const deny = (status: number, error: string) =>
  NextResponse.json({ error }, { status });

// GET /api/storage/sync?type=poll&afterSeq=<n>&limit=<n>
// Returns SignedObjects stored on this node — the pull side of node sync.
// The cursor is the local RECEIVE sequence, not record timestamps: a
// record stored late (relayed, coarse-timestamped) must still reach a
// peer whose cursor already passed its timestamp.
export async function GET(request: Request) {
  try {
    const peer = await verifyPeerAuth(request).catch(() => ({ ok: false as const, status: 401, error: 'Peer auth failed' }));
    if (!peer.ok) return NextResponse.json({ error: peer.error }, { status: peer.status });

    const url = new URL(request.url);
    const { searchParams } = url;
    const challenge = searchParams.get(DISCOVERY_CHALLENGE);
    if (challenge !== null) {
      if (process.env.DEMOS_LAB_DISCOVERY_RESPONDER !== '1' || !labDiscoveryOrigin(url.origin) ||
          !/^[0-9a-f]{32}$/.test(challenge)) return deny(400, 'Unsupported discovery challenge');
      const signer = hybridStorage.nodeRelayIdentity();
      if (!signer) return deny(503, 'Discovery responder unavailable');
      const after = Number(searchParams.get('afterSeq') ?? '0');
      if (!Number.isSafeInteger(after) || after < 0) return deny(400, 'Invalid sync cursor');
      const page = await servablePage({ afterSeq: after, limit: 500, trusted: false });
      const proof = await privateKeyToAccount(signer.privateKey as `0x${string}`)
        .signMessage({ message: discoveryPageMessage(url.href, page) });
      return NextResponse.json({ page, proof }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const type = searchParams.get('type') ?? undefined;
    const afterSeqParam = searchParams.get('afterSeq');
    const limit = Math.min(Math.max(1, parseInt(searchParams.get('limit') || '500', 10) || 500), 1000);

    // Never serve an explicitly excluded type, even when asked by name.
    if (type && SYNC_EXCLUDED_TYPES.has(type)) {
      return NextResponse.json({ data: [], nextSeq: 0, nodeTime: Date.now(), count: 0 });
    }

    const afterSeq = afterSeqParam !== null && Number.isFinite(Number(afterSeqParam))
      ? Number(afterSeqParam) : 0;

    const page = await servablePage({ type, afterSeq, limit, trusted: peer.trusted });
    // A peer found through discovery asks this node to prove its identity:
    // sign the exact request, its fresh challenge and the page body.
    if (request.headers.has(RESPONSE_CHALLENGE_HEADER)) {
      const { proveResponse } = await import('@/lib/network/dht');
      const body = JSON.stringify(page);
      return new NextResponse(body, { headers: {
        'Content-Type': 'application/json', 'Cache-Control': 'no-store',
        ...(await proveResponse(request, (await import('@/lib/network/network-key')).identityFor(request, hybridStorage.nodeRelayIdentity()), body)),
      } });
    }
    return NextResponse.json(page);
  } catch (error) {
    console.error('Sync query failed:', error);
    return deny(500, 'Sync query failed');
  }
}

// POST /api/storage/sync
// Accepts SignedObjects from a peer node — the push side of node sync.
// Signatures are verified before ingest; concurrent versions merge via
// hybridStorage.ingest (CRDT semantics, low-stakes-poll grade).
export async function POST(request: Request) {
  try {
    const peer = await verifyPeerAuth(request).catch(() => ({ ok: false as const, status: 401, error: 'Peer auth failed' }));
    if (!peer.ok) return NextResponse.json({ error: peer.error }, { status: peer.status });

    const raw = await readBoundedText(request, MAX_PUSH_BYTES);
    if (raw === null) return deny(413, 'Too large');
    let body: any;
    try { body = JSON.parse(raw); } catch { return deny(400, 'Malformed body'); }
    const objects: SignedObject<unknown>[] = Array.isArray(body)
      ? body
      : body?.objects ?? [];

    if (!Array.isArray(objects)) return deny(400, 'Expected objects');
    if (objects.length > MAX_PUSH_OBJECTS) return deny(413, 'Too many objects');
    if (objects.length === 0) {
      return deny(400, 'No objects provided');
    }

    const stored: string[] = [];
    const merged: string[] = [];
    const rejected: string[] = [];
    // Additive per-cid reasons — 'stale'/'purged' tell the pusher the
    // rejection is terminal (a sibling version won, or the fingerprint
    // is honored) so it can stop retrying. Older clients ignore this.
    const rejectedReasons: Record<string, string> = {};
    // Sigchain links first — did:demos records only validate once their
    // account's chain is held. Log entries ride after the records they
    // reference (seq order), checkpoints last.
    const rank = (o: SignedObject<unknown>) =>
      (o?.data as { type?: string } | undefined)?.type === 'sigchain-link' ? 0
      : (o?.data as { type?: string } | undefined)?.type === 'community-log-entry' ? 2
      : (o?.data as { type?: string } | undefined)?.type === 'log-checkpoint' ? 3 : 1;
    const ordered = [...objects].sort((a, b) =>
      rank(a) - rank(b) ||
      (((a?.data as { seq?: number } | undefined)?.seq ?? 0) -
       ((b?.data as { seq?: number } | undefined)?.seq ?? 0)),
    );
    for (const obj of ordered) {
      if (!obj?.data || !obj.cid || !isSyncable(obj)) {
        rejected.push(obj?.cid ?? 'malformed');
        if (obj?.cid) rejectedReasons[obj.cid] = 'malformed';
        continue;
      }
      // Cryptographic verification: signature must match the object content
      // and the signing key. Unsigned or tampered objects are rejected —
      // this is what makes peer sync trustworthy rather than just functional.
      const valid = await hybridStorage.verifyData(obj).catch(() => false);
      if (!valid) { rejected.push(obj.cid); rejectedReasons[obj.cid] = 'bad-signature'; continue; }
      const result = await hybridStorage.ingest(obj, { source: peer.did ?? 'unknown', inbound: true });
      // 'purged' — this node's account already refused this fingerprint.
      // 'peer-budget' — the peer is over its gpoll-answer verify budget;
      // transient, not terminal (the pusher may retry after the window).
      // 'superseded' — an older/equal-seq gpoll-answer replay; terminal
      // and cheap (it never reached the ring verify).
      if (result === 'stale' || result === 'unauthorized' || result === 'purged' || result === 'peer-budget' ||
          result === 'superseded') {
        rejected.push(obj.cid);
        // A raced copy that lost ('id-exists', 'conflicting-*') is final:
        // say so, or the pusher keeps re-sending it as if a missing
        // sigchain link might still heal it.
        const engine = result === 'unauthorized' ? hybridStorage.engineRejectReason(obj.cid) : undefined;
        rejectedReasons[obj.cid] = engine && (engine === 'id-exists' || engine.startsWith('conflicting-')) ? engine : result;
        continue;
      }
      if (result === 'merged') merged.push(obj.cid);
      else if (result === 'stored') stored.push(obj.cid);
      // 'duplicate' — already held, nothing to do.
    }

    return NextResponse.json({ stored: stored.length, merged, cids: stored, rejected, rejectedReasons });
  } catch (error) {
    console.error('Sync ingest failed:', error);
    return deny(500, 'Sync ingest failed');
  }
}
