import { lock } from '@/lib/device/keystore';
import { json } from '../_util';

// POST /api/device/lock — clears the unlocked key from memory.
export async function POST() {
  lock();
  return json({ ok: true });
}
