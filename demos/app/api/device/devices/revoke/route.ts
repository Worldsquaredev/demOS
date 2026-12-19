import { revokeDevice } from '@/lib/device/keystore';
import { errorResponse, json, requireUnlockedSession } from '../../_util';

// POST /api/device/devices/revoke {address, pin}
export async function POST(request: Request) {
  try {
    const gate = await requireUnlockedSession();
    if (gate) return gate;
    const body = await request.json().catch(() => ({}));
    const { address, pin } = body ?? {};
    if (typeof address !== 'string' || typeof pin !== 'string') {
      return json({ error: 'address-and-pin-required' }, { status: 400 });
    }
    await revokeDevice({ address, pin });
    return json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
