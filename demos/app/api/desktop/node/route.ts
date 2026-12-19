import { NextResponse } from 'next/server';
import hybridStorage from '@/lib/hybrid-storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  if (process.env.DEMOS_DESKTOP !== '1') return new NextResponse(null, { status: 404 });
  const status = await hybridStorage.getStatus();
  const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
  // Startup challenge lets the launcher detect an unrelated listener on its port.
  if (process.env.DEMOS_DESKTOP_TOKEN && request.headers.get('x-demos-startup') === process.env.DEMOS_DESKTOP_TOKEN) {
    headers['x-demos-startup'] = process.env.DEMOS_DESKTOP_TOKEN;
  }
  return NextResponse.json(status, { headers });
}
