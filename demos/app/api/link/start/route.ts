// POST /api/link/start — begin a device-linking session (UI only, not LAN).
import { NextResponse } from 'next/server';
import qrcode from 'qrcode';
import { getUnlocked, status } from '@/lib/device/keystore';
import { startSession, sessionUri } from '@/lib/device/link-session';
import { generateDeviceKey } from '../../../../lib/core/identity';
import { requireUnlockedSession } from '../../device/_util';

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const mode = body?.mode;
    if (mode !== 'add-phone' && mode !== 'join-from-phone') {
      return NextResponse.json({ error: 'bad-mode' }, { status: 400 });
    }

    let session;
    if (mode === 'add-phone') {
      // Requires an unlocked account on this desktop.
      const gate = await requireUnlockedSession();
      if (gate) return gate;
      const u = getUnlocked()!;
      session = startSession(mode);
      const uri = sessionUri(session, u.device.address, u.accountId);
      const svg = await qrcode.toString(uri, { type: 'svg', margin: 1 });
      return NextResponse.json({ id: session.id, uri, svg });
    }

    // join-from-phone: only when this desktop has NO account.
    const s = await status();
    if (s.hasAccount) return NextResponse.json({ error: 'account-exists' }, { status: 409 });
    const pin = String(body?.pin ?? '');
    const deviceLabel = String(body?.deviceLabel ?? 'Windows PC');
    if (pin.length < 6) return NextResponse.json({ error: 'weak-pin' }, { status: 400 });
    const device = generateDeviceKey();
    session = startSession(mode, {
      pendingDevice: { privateKey: device.privateKey, address: device.address },
      pendingPin: pin,
    });
    const uri = sessionUri(session, device.address, '');
    const svg = await qrcode.toString(uri, { type: 'svg', margin: 1 });
    return NextResponse.json({ id: session.id, uri, svg });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: msg === 'session-in-progress' ? msg : 'link-start-failed' }, { status: msg === 'session-in-progress' ? 409 : 500 });
  }
}
