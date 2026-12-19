// GET /api/link/ui-status?id=<sessionId> — the page that started the
// session polls this; other ids see nothing.
import { NextResponse } from 'next/server';
import { getSession } from '@/lib/device/link-session';
import { comparisonCode } from '../../../../lib/core/identity';

export async function GET(request: Request) {
  const s = getSession();
  if (!s) return NextResponse.json({ state: 'none' });
  const id = new URL(request.url).searchParams.get('id');
  if (id !== s.id) return NextResponse.json({ state: 'none' });
  const out: Record<string, unknown> = { state: s.state, mode: s.mode };
  if (s.mode === 'add-phone' && s.request) {
    out.request = { deviceAddress: s.request.deviceAddress, label: s.request.label };
    out.code = comparisonCode(s.secret, s.request.deviceAddress);
  }
  if (s.mode === 'join-from-phone' && s.pendingDevice) {
    out.code = comparisonCode(s.secret, s.pendingDevice.address);
  }
  return NextResponse.json(out);
}
