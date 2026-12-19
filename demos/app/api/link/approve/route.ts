// POST /api/link/approve {pin} — UI only. Deliberate PIN confirmation:
// adds the phone's device to the chain and stages the bundle it collects.
import { NextResponse } from 'next/server';
import { liveSession } from '../_util';
import { getUnlocked, loadSigchain, storeSigchainLink, getChainLinks, getProfileRecord } from '@/lib/device/keystore';
import { addDevice } from '../../../../lib/core/identity';
import { requireUnlockedSession } from '../../device/_util';

export async function POST(request: Request) {
  try {
    const gate = await requireUnlockedSession();
    if (gate) return gate;
    const session = liveSession();
    if (!session || session.mode !== 'add-phone' || !session.request) {
      return NextResponse.json({ error: 'no-request' }, { status: 404 });
    }
    const body = await request.json().catch(() => ({}));
    const u = getUnlocked()!;
    // Deliberate confirmation: re-run the PIN unlock.
    const { unlock } = await import('@/lib/device/keystore');
    try {
      await unlock(String(body?.pin ?? ''));
    } catch {
      return NextResponse.json({ error: 'wrong-pin' }, { status: 403 });
    }
    const state = await loadSigchain(u.accountId);
    const link = await addDevice(state, u.device, {
      address: session.request.deviceAddress,
      label: session.request.label,
      platform: 'android',
    });
    await storeSigchainLink(link);
    session.bundle = {
      links: await getChainLinks(u.accountId),
      profile: await getProfileRecord(u.accountId),
      displayName: u.displayName,
    };
    session.state = 'done';
    return NextResponse.json({ ok: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: msg }, { status: msg === 'wrong-pin' ? 403 : 500 });
  }
}
