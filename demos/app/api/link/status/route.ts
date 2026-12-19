// GET /api/link/status?nonce=… — LAN only. The phone polls until the
// desktop approves; the bundle is MAC'd with the session secret.
import { NextResponse } from 'next/server';
import { liveSession, requireLan } from '../_util';
import { linkMac } from '../../../../lib/core/identity';

export async function GET(request: Request) {
  if (!requireLan(request)) return NextResponse.json({ error: 'lan-only' }, { status: 403 });
  const session = liveSession();
  if (!session) return NextResponse.json({ error: 'no-session' }, { status: 404 });
  if (session.mode !== 'add-phone') return NextResponse.json({ error: 'bad-mode' }, { status: 400 });
  const nonce = new URL(request.url).searchParams.get('nonce');
  if (!session.request || session.request.nonce !== nonce) {
    return NextResponse.json({ error: 'unknown-nonce' }, { status: 404 });
  }
  if (!session.bundle) {
    const resp = { state: 'pending' };
    return NextResponse.json({ ...resp, mac: linkMac(session.secret, resp) });
  }
  const resp = { state: 'approved', ...session.bundle };
  return NextResponse.json({ ...resp, mac: linkMac(session.secret, resp) });
}
