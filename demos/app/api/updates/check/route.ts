import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';

const { checkOnlineUpdate } = require('../../../desktop/online-update.cjs');
const { getAutoUpdate, readUpdateState, writeUpdateState } = require('../../../desktop/update-state.cjs');

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// GET /api/updates/check — session-gated (the owner's browser only). Fetches
// the signed manifest from GitHub Releases with a bounded timeout and
// evaluates it against the release key ONLY: a dev-signed or unknown-key
// manifest, or anything not strictly newer, is "no update" — never an error.
// `detail` carries the evaluator's rejection reason for debugging; `error`
// is set only on transport failures. The result is stored for the banner,
// and with auto-download on an offer sets wantDownload so the scheduler
// stages it on its next tick.
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!(session?.user?.id ?? session?.user?.email)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const result = await checkOnlineUpdate();
  const dataDir = process.env.DEMOS_DATA_DIR ?? '';
  const state = readUpdateState(dataDir);
  state.lastCheck = result;
  if (result.available && getAutoUpdate(dataDir)
    && !(state.ready && state.ready.version === result.available.version
      && state.ready.sha256 === result.available.sha256)) {
    state.wantDownload = true;
  }
  writeUpdateState(dataDir, state);
  return NextResponse.json(result);
}
