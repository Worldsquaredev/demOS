import { getUnlocked, listDevices } from '@/lib/device/keystore';
import { errorResponse, json, requireUnlockedSession } from '../_util';

// GET /api/device/devices — sigchain device list for this account.
export async function GET() {
  try {
    const gate = await requireUnlockedSession();
    if (gate) return gate;
    const devices = await listDevices();
    return json({
      thisDevice: getUnlocked()!.device.address,
      devices,
    });
  } catch (e) {
    return errorResponse(e);
  }
}
