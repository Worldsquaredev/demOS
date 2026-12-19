import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { setSupportsNetwork, supportsNetwork } from '@/lib/network/tor-routes';

export const dynamic = 'force-dynamic';

async function authed() {
  const session = await getServerSession(authOptions);
  return !!session?.user?.id;
}

const state = () => ({ available: !!process.env.DEMOS_TOR_DIR, enabled: supportsNetwork() });

// GET/POST /api/device/network-support — ADR 085 "Support the network".
export async function GET() {
  if (!(await authed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return NextResponse.json(state(), { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  if (!(await authed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  if (typeof body.enabled !== 'boolean') return NextResponse.json({ error: 'enabled is required' }, { status: 400 });
  setSupportsNetwork(body.enabled);
  return NextResponse.json(state());
}
