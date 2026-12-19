import { restoreFromBackup, status } from '@/lib/device/keystore';
import { errorResponse, json } from '../_util';

// POST /api/device/restore {fileText, passphrase, pin, deviceLabel}
// Only while no account exists on this install.
export async function POST(request: Request) {
  try {
    const s = await status();
    if (s.hasAccount) return json({ error: 'account-exists' }, { status: 409 });
    const body = await request.json().catch(() => ({}));
    const { fileText, passphrase, pin, deviceLabel } = body ?? {};
    if (typeof fileText !== 'string' || !fileText) {
      return json({ error: 'file-required' }, { status: 400 });
    }
    if (typeof passphrase !== 'string' || typeof pin !== 'string' || pin.length < 6) {
      return json({ error: 'passphrase-and-pin-required' }, { status: 400 });
    }
    return json(
      await restoreFromBackup({
        fileText,
        passphrase,
        pin,
        deviceLabel:
          typeof deviceLabel === 'string' && deviceLabel.trim() ? deviceLabel.trim() : 'This device',
      }),
      { status: 201 },
    );
  } catch (e) {
    return errorResponse(e);
  }
}
