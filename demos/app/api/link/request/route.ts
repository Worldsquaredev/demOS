// POST /api/link/request — LAN only. The phone announces its new device
// key (mode A) or asks for this desktop's device entry (mode B).
import { NextResponse } from 'next/server';
import { liveSession, requireLan, checkMac } from '../_util';
import { getUnlocked } from '@/lib/device/keystore';
import { recoverMessageAddress } from 'viem';
import { linkMac } from '../../../../lib/core/identity';

export async function POST(request: Request) {
  try {
    if (!requireLan(request)) return NextResponse.json({ error: 'lan-only' }, { status: 403 });
    const session = liveSession();
    if (!session) return NextResponse.json({ error: 'no-session' }, { status: 404 });
    if (session.request) return NextResponse.json({ error: 'request-already-present' }, { status: 409 });

    const body = await request.json().catch(() => null);
    if (!body || !checkMac(session, body)) {
      return NextResponse.json({ error: 'bad-mac' }, { status: 403 });
    }

    if (session.mode === 'add-phone') {
      // Phone → desktop: {deviceAddress, label, platform:'android', nonce, sig, mac}
      const { deviceAddress, label, platform, nonce, sig } = body as Record<string, string>;
      if (typeof deviceAddress !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(deviceAddress)
        || typeof label !== 'string' || !label || platform !== 'android'
        || typeof nonce !== 'string' || !nonce || nonce.length > 128
        || typeof sig !== 'string' || !sig) {
        return NextResponse.json({ error: 'bad-request' }, { status: 400 });
      }
      const recovered = await recoverMessageAddress({
        message: `demos-link-request:${deviceAddress.toLowerCase()}:${nonce}`,
        signature: sig as `0x${string}`,
      }).catch(() => null);
      if (!recovered || recovered.toLowerCase() !== deviceAddress.toLowerCase()) {
        return NextResponse.json({ error: 'bad-signature' }, { status: 403 });
      }
      // Reject an address already present in this account's chain.
      const u = getUnlocked()!;
      const { loadSigchain } = await import('@/lib/device/keystore');
      const state = await loadSigchain(u.accountId);
      if (state.devices[deviceAddress.toLowerCase()]) {
        return NextResponse.json({ error: 'address-already-linked' }, { status: 409 });
      }
      session.request = { deviceAddress: deviceAddress.toLowerCase(), label: label.slice(0, 64), platform, nonce, at: Date.now() };
      session.state = 'pending';
      return NextResponse.json({ ok: true });
    }

    // join-from-phone: the phone asks for this desktop's device entry.
    const u2 = session.pendingDevice!;
    const resp = { deviceAddress: u2.address, label: 'Windows PC', platform: 'windows' };
    return NextResponse.json({ ...resp, mac: linkMac(session.secret, resp) });
  } catch (e) {
    return NextResponse.json({ error: 'request-failed' }, { status: 500 });
  }
}
