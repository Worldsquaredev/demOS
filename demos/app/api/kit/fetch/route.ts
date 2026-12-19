import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';

const { fetchKit, rescanKit } = require('../../../desktop/kit-fetch.cjs');

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// POST /api/kit/fetch — the signed-in device owner pulls a peer's public
// kit. The fetch+verify runs server-side because browsers cannot write the
// kit dir. Everything stored has verified signature+sha256+size; serving
// still goes through the next kit.cjs rescan.
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!(session?.user?.id ?? session?.user?.email)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  let body: { origin?: unknown; platforms?: unknown };
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: 'bad-request' }, { status: 400 });
  }
  if (typeof body.origin !== 'string') {
    return NextResponse.json({ error: 'bad-origin' }, { status: 400 });
  }
  try {
    const result = await fetchKit({
      origin: body.origin,
      dataDir: process.env.DEMOS_DATA_DIR,
      platforms: Array.isArray(body.platforms) ? body.platforms.filter((p) => typeof p === 'string') : undefined,
    });
    if (result.ok) await rescanKit(process.env.DEMOS_DATA_DIR).catch(() => null);
    // Verification failures are reported in-band ({ok:false, reason}), not
    // as transport errors — the peer answered; we refused what it sent.
    return NextResponse.json(result);
  } catch (e) {
    const code = (e as { code?: string })?.code === 'bad-origin' ? 'bad-origin' : 'fetch-failed';
    return NextResponse.json({ error: code }, { status: code === 'bad-origin' ? 400 : 502 });
  }
}

