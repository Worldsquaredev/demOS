import { createLocalAccount, status } from '@/lib/device/keystore';
import { errorResponse, json } from '../_util';

// POST /api/device/account {displayName, deviceLabel, pin}
// Only while no account exists on this install.
export async function POST(request: Request) {
  try {
    const s = await status();
    if (s.hasAccount) return json({ error: 'account-exists' }, { status: 409 });
    const body = await request.json().catch(() => ({}));
    const { displayName, deviceLabel, pin } = body ?? {};
    if (displayName !== undefined && typeof displayName !== 'string') {
      return json({ error: 'displayName-required' }, { status: 400 });
    }
    if (typeof pin !== 'string' || pin.length < 6) {
      return json({ error: 'weak-pin' }, { status: 400 });
    }
    return json(
      await createLocalAccount({
        displayName: (displayName ?? '').trim(),
        deviceLabel:
          typeof deviceLabel === 'string' && deviceLabel.trim() ? deviceLabel.trim() : 'This device',
        pin,
      }),
      { status: 201 },
    );
  } catch (e) {
    return errorResponse(e);
  }
}
