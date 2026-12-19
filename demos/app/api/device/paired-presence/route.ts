import { NextResponse } from 'next/server';
import {
  disablePairedPresence, enablePairedPresence, readPresencePairing,
} from '@/lib/device/paired-presence';
import { supportsPairedPresence } from '@/lib/network/paired-presence';
import { requireUnlockedSession } from '../_util';

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

async function gate(request: Request) {
  if (!supportsPairedPresence() || request.headers.get('x-demos-lan') === '1') return json({}, 404);
  return requireUnlockedSession();
}

export async function GET(request: Request) {
  const blocked = await gate(request);
  if (blocked) return blocked;
  return json({ phone: (await readPresencePairing())?.phone ?? null });
}

export async function POST(request: Request) {
  const blocked = await gate(request);
  if (blocked) return blocked;
  const body = await request.json().catch(() => null);
  if (typeof body?.phone !== 'string' || typeof body.request !== 'string' || body.request.length > 160) return json({}, 400);
  try {
    const code = await enablePairedPresence(body.phone, body.request);
    return code ? json({ code }) : json({}, 400);
  } catch { return json({}, 500); }
}

export async function DELETE(request: Request) {
  const blocked = await gate(request);
  if (blocked) return blocked;
  try {
    return await disablePairedPresence() ? json({ phone: null }) : json({}, 403);
  } catch { return json({}, 500); }
}
