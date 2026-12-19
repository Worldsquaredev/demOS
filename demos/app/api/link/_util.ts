// Shared helpers for /api/link/* routes.

import { getSession } from '@/lib/device/link-session';
import { verifyLinkMac } from '../../../lib/core/identity';

export function requireLan(request: Request) {
  // The LAN proxy is the only thing allowed to reach these endpoints —
  // it sets this header after whitelisting the path.
  if (request.headers.get('x-demos-lan') !== '1') return false;
  return true;
}

export function liveSession() {
  const s = getSession();
  // 'done' sessions must stay readable — the phone still has to collect
  // its bundle from /api/link/status. Each route rejects further
  // mutations on its own.
  if (!s || s.state === 'expired') return null;
  return s;
}

export function checkMac(session: { secret: string }, body: Record<string, unknown>): boolean {
  return verifyLinkMac(session.secret, body);
}
