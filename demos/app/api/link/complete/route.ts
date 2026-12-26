// POST /api/link/complete — LAN only, mode B. The phone delivers the
// updated chain + profile; the desktop finalizes its key file.
import { NextResponse } from 'next/server';
import { liveSession, requireLan, checkMac } from '../_util';
import { endSession } from '@/lib/device/link-session';
import { finalizeLinkedAccount } from '@/lib/device/keystore';
import { resolveSigchain } from '../../../../lib/core/identity';
import { addCandidate } from '@/lib/network/discovery';
import type { SignedObject } from '../../../../lib/hybrid/storage/types';
import type { SigchainLinkData } from '../../../../lib/core/identity';

// Far above any real device history; bounds signature checks per request.
const MAX_LINKS = 1000;

export async function POST(request: Request) {
  try {
    if (!requireLan(request)) return NextResponse.json({ error: 'lan-only' }, { status: 403 });
    const session = liveSession();
    if (!session || session.mode !== 'join-from-phone') {
      return NextResponse.json({ error: 'no-session' }, { status: 404 });
    }
    const body = await request.json().catch(() => null);
    if (!body || !checkMac(session, body)) {
      return NextResponse.json({ error: 'bad-mac' }, { status: 403 });
    }
    const { links, profile, displayName } = body as {
      links: SignedObject<SigchainLinkData>[];
      profile: SignedObject<unknown> | null;
      displayName: string;
    };
    if (!Array.isArray(links) || !links.length || links.length > MAX_LINKS) {
      return NextResponse.json({ error: 'bad-links' }, { status: 400 });
    }
    const state = await resolveSigchain(links);
    const desktopAddr = session.pendingDevice!.address.toLowerCase();
    const entry = state.devices[desktopAddr];
    if (!entry || entry.revokedAtSeq !== undefined) {
      return NextResponse.json({ error: 'not-in-chain' }, { status: 403 });
    }
    await finalizeLinkedAccount({
      devicePrivateKey: session.pendingDevice!.privateKey,
      pin: session.pendingPin!,
      deviceLabel: 'Windows PC',
      displayName: String(displayName ?? '').slice(0, 100),
      accountId: state.accountId,
      links,
      profile: profile ?? null,
    });
    // Wipe the held key material + PIN — the key file is the only copy now.
    session.pendingDevice = undefined;
    session.pendingPin = undefined;
    session.state = 'done';
    endSession();
    // Remember the phone's host as a sync candidate — the LAN proxy
    // stamped its real address in x-forwarded-for. Port is the node's
    // conventional LAN proxy port; failed pulls just record a failure.
    const ip = (request.headers.get('x-forwarded-for') ?? '').split(',')[0].trim();
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
      try {
        addCandidate({
          origin: `http://${ip}:${Number(process.env.DEMOS_LAN_PORT || 43180)}`,
          did: '',
          source: 'link',
          // The linked device is a phone: its LAN proxy serves only the
          // link endpoints — no sync surface, so it can relay but never
          // be a final hop or a pull source.
          relayOnly: true,
        });
      } catch { /* candidate registration is best-effort */ }
    }
    return NextResponse.json({ ok: true, accountId: state.accountId });
  } catch {
    return NextResponse.json({ error: 'complete-failed' }, { status: 500 });
  }
}
