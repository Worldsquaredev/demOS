import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import * as fs from 'node:fs';

const { checkOnlineUpdate, downloadOnlineUpdate } = require('../../../desktop/online-update.cjs');
const { spawnInstaller } = require('../../../desktop/kit-update.cjs');
const { readUpdateState } = require('../../../desktop/update-state.cjs');
const rm = require('../../../desktop/release-manifest.cjs');

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// POST /api/updates/install — session-gated. Re-checks the online manifest
// (never trusts a stale result); when the scheduler already staged the same
// file the re-checked offer points at, the staged file is re-hashed and
// used instead of downloading again. Launches the verified installer
// interactively (no /S: the installer UI is the user's second
// confirmation) and exits so it can replace files. App data under
// %APPDATA% is untouched.
export async function POST() {
  const session = await getServerSession(authOptions);
  if (!(session?.user?.id ?? session?.user?.email)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const dataDir = process.env.DEMOS_DATA_DIR ?? '';
    const check = await checkOnlineUpdate();
    if (!check.available) {
      return NextResponse.json({ ok: false, reason: check.detail ?? check.error ?? 'no-update', current: check.current });
    }
    const offer = check.available;
    const ready = readUpdateState(dataDir).ready;
    const staged = ready && ready.version === offer.version && ready.sha256 === offer.sha256
      && ready.file && fs.existsSync(ready.file) ? ready.file : null;
    let file: string;
    if (staged) {
      // Re-hash the staged file against the fresh offer before trusting it.
      const v = rm.verifyPackageFile(
        { platform: 'windows-x64', version: offer.version, file: offer.url.split('/').pop(), sha256: offer.sha256, size: offer.size },
        staged,
      );
      if (!v.ok) return NextResponse.json({ ok: false, reason: v.reason });
      file = staged;
    } else {
      const download = await downloadOnlineUpdate({ dataDir, offer });
      if (!download.ok) return NextResponse.json({ ok: false, reason: download.reason });
      file = download.file;
    }
    spawnInstaller(file);
    // Respond first, then exit: the Tauri parent watches the node process
    // and runs the same quit path as tray Quit, releasing every binary the
    // installer replaces.
    setTimeout(() => process.exit(0), 400);
    return NextResponse.json({ ok: true, installing: true, version: offer.version, file });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'install-failed' }, { status: 502 });
  }
}
