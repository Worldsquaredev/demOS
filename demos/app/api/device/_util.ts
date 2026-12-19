import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { DeviceLockedError, UnlockError, getUnlocked } from '@/lib/device/keystore';

export const json = NextResponse.json;

export function errorResponse(e: unknown): NextResponse {
  if (e instanceof UnlockError) {
    const status = e.code === 'locked' ? 423 : e.code === 'corrupt' ? 500 : 401;
    return NextResponse.json(
      { error: e.code, lockedUntil: e.lockedUntil },
      { status },
    );
  }
  if (e instanceof DeviceLockedError) {
    return NextResponse.json({ error: 'device-locked' }, { status: 423 });
  }
  if (e instanceof Error && e.message === 'account-exists') {
    return NextResponse.json({ error: 'account-exists' }, { status: 409 });
  }
  if (e instanceof Error && e.message === 'cannot-revoke-self') {
    return NextResponse.json({ error: 'cannot-revoke-self' }, { status: 400 });
  }
  const code = (e as { code?: string })?.code;
  if (code === 'weak-passphrase' || code === 'weak-pin') {
    return NextResponse.json({ error: code }, { status: 400 });
  }
  if (code === 'wrong-passphrase' || code === 'unsupported' || code === 'corrupt') {
    return NextResponse.json({ error: code }, { status: 400 });
  }
  console.error('[device api]', e);
  return NextResponse.json({ error: 'internal' }, { status: 500 });
}

/** Session + unlocked device gate used by every non-bootstrap route. */
export async function requireUnlockedSession(): Promise<NextResponse | null> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  if (!getUnlocked()) {
    return NextResponse.json({ error: 'device-locked' }, { status: 423 });
  }
  return null;
}
