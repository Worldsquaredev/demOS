import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { spawn } from 'node:child_process';
import { authOptions } from '@/lib/auth';
import {
  whatsNew, closeWhatsNew, changelogUrl, CHANGELOG_URL, type WhatsNewState,
} from '../../../lib/core/release/whats-new';

const { currentVersion } = require('../../desktop/app-version.cjs');

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const STATE_FILE = 'whats-new.json';
const dataDir = () => process.env.DEMOS_DATA_DIR || '.data';

function readState(): WhatsNewState | null {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(dataDir(), STATE_FILE), 'utf8'));
    return s && typeof s.version === 'string' ? s : null;
  } catch { return null; }
}
function writeState(s: WhatsNewState): void {
  fs.mkdirSync(dataDir(), { recursive: true });
  const file = path.join(dataDir(), STATE_FILE);
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(s));
  fs.renameSync(tmp, file);
}

/** The account existed before this server started: an update from a
 *  version that kept no record. A fresh install creates its account
 *  after the server is already running. */
function existingInstall(): boolean {
  try {
    const started = Date.now() - process.uptime() * 1000;
    return fs.statSync(path.join(dataDir(), 'device-key.json')).mtimeMs < started;
  } catch { return false; }
}

async function authed(): Promise<boolean> {
  const session = await getServerSession(authOptions);
  return !!(session?.user?.id ?? session?.user?.email);
}

function current(): { version: string; show: boolean; state: WhatsNewState } | null {
  const version = currentVersion();
  if (!version) return null;
  const r = whatsNew(readState(), version, existingInstall(), Date.now());
  if (r.changed) writeState(r.state);
  return { version, show: r.show, state: r.state };
}

// GET /api/whats-new — session-gated: { show, version, url }.
export async function GET() {
  if (!(await authed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const c = current();
  if (!c) return NextResponse.json({ show: false });
  return NextResponse.json({ show: c.show, version: c.version, url: changelogUrl(c.version) });
}

// POST /api/whats-new { action: 'open' | 'close' } — either hides the pill
// for this version. 'open' in the installed Windows app hands the fixed
// changelog address to the system browser; elsewhere the page opens it.
export async function POST(req: Request) {
  if (!(await authed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  // The footer's "What's new": the history page itself, no pill state.
  if (body.action === 'open-history') return openInBrowser(CHANGELOG_URL);
  const c = current();
  if (!c) return NextResponse.json({ ok: false });
  writeState(closeWhatsNew(c.state));
  const url = changelogUrl(c.version);
  if (body.action === 'open') return openInBrowser(url);
  return NextResponse.json({ ok: true, opened: false, url });
}

/** Only the fixed changelog addresses ever reach the system browser. */
function openInBrowser(url: string) {
  if (process.env.DEMOS_DESKTOP === '1' && process.platform === 'win32') {
    try {
      spawn('explorer.exe', [url], { detached: true, stdio: 'ignore' }).unref();
      return NextResponse.json({ ok: true, opened: true, url });
    } catch { /* the page falls back to opening it */ }
  }
  return NextResponse.json({ ok: true, opened: false, url });
}
