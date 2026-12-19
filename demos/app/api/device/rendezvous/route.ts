import { desktopRendezvousConfig, getRendezvousEnabled, setRendezvousEnabled } from '@/lib/network/rendezvous';
import { errorResponse, json, requireUnlockedSession } from '../_util';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };

function state(enabled: boolean) {
  return json({ enabled, available: desktopRendezvousConfig().services.length > 0 }, { headers });
}

export async function GET() {
  try {
    const denied = await requireUnlockedSession();
    return denied ?? state(await getRendezvousEnabled());
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const denied = await requireUnlockedSession();
    if (denied) return denied;
    const body = await request.json().catch(() => null);
    if (typeof body?.enabled !== 'boolean') return json({ error: 'expected-boolean' }, { status: 400, headers });
    await setRendezvousEnabled(body.enabled);
    return state(body.enabled);
  } catch (error) { return errorResponse(error); }
}
