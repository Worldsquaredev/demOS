import { status } from '@/lib/device/keystore';
import { errorResponse, json } from '../_util';

// GET /api/device/status — public: the onboarding/unlock pages need it.
export async function GET() {
  try {
    return json(await status());
  } catch (e) {
    return errorResponse(e);
  }
}
