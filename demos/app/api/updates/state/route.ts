import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import * as fs from 'node:fs';

const { getAutoUpdate, readUpdateState } = require('../../../desktop/update-state.cjs');
const { currentVersion } = require('../../../desktop/app-version.cjs');
const rm = require('../../../desktop/release-manifest.cjs');

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// GET /api/updates/state — session-gated. The banner and Settings read the
// node's view: the auto preference, the last check, and update offers
// that are still strictly newer than the running version.
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!(session?.user?.id ?? session?.user?.email)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const dataDir = process.env.DEMOS_DATA_DIR ?? '';
  const state = readUpdateState(dataDir);
  const cur = currentVersion();
  const isNewer = (version: string) => rm.acceptUpdate(version, cur).ok;
  const ready = state.ready && isNewer(state.ready.version)
    && state.ready.file && fs.existsSync(state.ready.file)
    ? { version: state.ready.version, size: state.ready.size }
    : null;
  const lastCheck = state.lastCheck ?? null;
  return NextResponse.json({
    auto: getAutoUpdate(dataDir),
    current: cur,
    lastCheck: lastCheck?.available && !isNewer(lastCheck.available.version)
      ? { ...lastCheck, available: null }
      : lastCheck,
    ready,
  });
}
