import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';

const { applyUpdate, spawnInstaller } = require('../../../desktop/kit-update.cjs');

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// POST /api/kit/update — session-gated. Fetches + verifies the peer's kit for
// this platform (same signature/SHA-256 path as kit-fetch), confirms the
// adopted package is strictly newer than the running app (ADR 028), and —
// when {install:true} — launches the verified installer interactively (no /S:
// the installer UI is the user's second confirmation), then exits so the
// installer can replace files. App data under %APPDATA% is untouched — the
// installer writes only the install dir (default NSIS behavior).
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!(session?.user?.id ?? session?.user?.email)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  let body: { origin?: unknown; platform?: unknown; install?: unknown };
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: 'bad-request' }, { status: 400 });
  }
  if (typeof body.origin !== 'string') {
    return NextResponse.json({ error: 'bad-origin' }, { status: 400 });
  }
  const platform = typeof body.platform === 'string' ? body.platform : 'windows-x64';
  try {
    const result = await applyUpdate({
      origin: body.origin,
      platform,
      dataDir: process.env.DEMOS_DATA_DIR,
    });
    if (!result.ok) return NextResponse.json(result);
    if (body.install !== true) return NextResponse.json(result);
    if (platform !== 'windows-x64') {
      // This device runs Windows; other platforms' packages are only shared.
      return NextResponse.json({ ...result, installing: false, reason: 'install-unsupported' });
    }
    spawnInstaller(result.file);
    // Respond first, then exit: the Tauri parent watches the node process
    // and runs the same quit path as tray Quit, releasing every binary the
    // installer replaces.
    setTimeout(() => process.exit(0), 400);
    return NextResponse.json({ ok: true, installing: true, version: result.version, file: result.file });
  } catch (e) {
    const code = (e as { code?: string })?.code === 'bad-origin' ? 'bad-origin' : 'update-failed';
    return NextResponse.json({ error: code }, { status: code === 'bad-origin' ? 400 : 502 });
  }
}
