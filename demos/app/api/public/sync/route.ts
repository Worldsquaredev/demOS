import { NextResponse } from 'next/server';
import { SYNC_EXCLUDED_TYPES, servablePage } from '@/lib/public-read';

// GET /api/public/sync?type=poll&afterSeq=<n>&limit=<n>
// M8a: unauthenticated, strictly read-only mirror of the open-sync serve
// path so the static public site's in-browser light client can pull the
// same public records a non-trusted peer would see. No writes, no
// credentials: excluded types and private-community records are filtered
// exactly as in /api/storage/sync with trusted=false, and purged CIDs
// are refused. CORS is open on purpose — the data served is public.
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const type = searchParams.get('type') ?? undefined;
    const afterSeqParam = searchParams.get('afterSeq');
    const limit = Math.min(Math.max(1, parseInt(searchParams.get('limit') || '500', 10) || 500), 1000);

    if (type && SYNC_EXCLUDED_TYPES.has(type)) {
      return NextResponse.json(
        { data: [], nextSeq: 0, nodeTime: Date.now(), count: 0 },
        { headers: CORS },
      );
    }

    const afterSeq = afterSeqParam !== null && Number.isFinite(Number(afterSeqParam))
      ? Number(afterSeqParam) : 0;

    const page = await servablePage({ type, afterSeq, limit, trusted: false });
    return NextResponse.json(page, { headers: CORS });
  } catch (error) {
    console.error('Public sync query failed:', error);
    return NextResponse.json({ error: 'Sync query failed' }, { status: 500, headers: CORS });
  }
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}
