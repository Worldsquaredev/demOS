import { NextResponse } from 'next/server';
import hybridStorage from '@/lib/hybrid-storage';
import { requireUnlockedSession } from '../../device/_util';
import { projectEnvelope } from '@/lib/records/envelopes';

/**
 * GET /api/records/decrypt?cid=<envelope-cid>
 * Member-side proof/read path for M3c sealed records: decrypts a held
 * private-envelope with the unlocked account's community-key wrap and
 * returns the inner record. 404 when the envelope isn't held, 403 when
 * this node holds no wrap for it (non-member: ciphertext only — D39).
 */
export async function GET(request: Request) {
  const gate = await requireUnlockedSession();
  if (gate) return gate;
  try {
    const cid = new URL(request.url).searchParams.get('cid');
    if (!cid) return NextResponse.json({ error: 'missing-cid' }, { status: 400 });
    const env = await hybridStorage.get(cid);
    if (!env || (env.data as { type?: string })?.type !== 'private-envelope') {
      return NextResponse.json({ error: 'not-found' }, { status: 404 });
    }
    const proj = await projectEnvelope(env);
    if (!proj) return NextResponse.json({ error: 'no-wrap' }, { status: 403 });
    return NextResponse.json({ data: proj.data, envelopeCid: env.cid });
  } catch (e) {
    console.error('[records/decrypt]', e);
    return NextResponse.json({ error: 'internal' }, { status: 500 });
  }
}
