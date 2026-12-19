import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';

const { setAutoUpdate } = require('../../../desktop/update-state.cjs');

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// POST /api/updates/settings {auto} — session-gated. The preference lives
// in <DEMOS_DATA_DIR>/update-settings.json so the node's scheduler (which
// cannot see browser storage) honours it.
export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  if (!(session?.user?.id ?? session?.user?.email)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const saved = setAutoUpdate(process.env.DEMOS_DATA_DIR ?? '', body.auto === true);
  return NextResponse.json(saved);
}
