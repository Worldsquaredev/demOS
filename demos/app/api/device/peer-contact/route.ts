import { getContactSharing, offeredContactOrigin, setContactSharing } from '@/lib/network/contact-sharing';
import { errorResponse, json, requireUnlockedSession } from '../_util';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };

export async function GET() {
  try {
    const denied = await requireUnlockedSession();
    if (denied) return denied;
    const available = offeredContactOrigin() !== null;
    return json({ available, enabled: available && await getContactSharing() }, { headers });
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const denied = await requireUnlockedSession();
    if (denied) return denied;
    if (!offeredContactOrigin()) return json({ error: 'no-sync-endpoint' }, { status: 409, headers });
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return json({ error: 'expected-json' }, { status: 415, headers });
    }
    const body = await request.json().catch(() => null);
    if (typeof body?.enabled !== 'boolean') return json({ error: 'expected-boolean' }, { status: 400, headers });
    await setContactSharing(body.enabled);
    return json({ available: true, enabled: body.enabled }, { headers });
  } catch (error) { return errorResponse(error); }
}
