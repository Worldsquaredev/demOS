import { NextResponse, type NextRequest } from 'next/server';

/**
 * CSRF + DNS-rebinding hardening for the local node.
 *
 * Any web page the user visits can try to POST to this origin, so:
 *  a) DEMOS_DESKTOP=1 → only Host 127.0.0.1:<port>/localhost:<port> (stops
 *     DNS rebinding entirely).
 *  b) state-changing requests → Origin host must match request Host;
 *     Origin absent → Sec-Fetch-Site must be absent/'same-origin'/'none'.
 *  c) /api/device/* POSTs → require Content-Type: application/json, so
 *     text/plain "simple" cross-site requests can't reach them.
 *  /api/storage/sync is exempt from (b)/(c) — it authenticates by peer
 *  signatures, not browser metadata — but never from (a).
 */
/** Peer-signed endpoints authenticate by the peer handshake, not by
 *  browser metadata or network position — the LAN proxy may deliver
 *  them on any externally visible Host (the signature covers it). */
const PEER_SIGNED_PATHS = new Set([
  '/api/storage/sync',
  '/api/storage/peers',
  '/api/storage/dht',
  '/api/relay/onion',
  '/api/rendezvous',
]);

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const host = request.headers.get('host') ?? '';

  // (a) desktop mode: only loopback hosts may talk to the node. The LAN
  // proxy rewrites Host to loopback and tags x-demos-lan:1; if a proxied
  // peer-sync request ever arrives with a non-loopback Host (e.g. a
  // reverse proxy in front), still admit ONLY the signed endpoints —
  // UI and device APIs stay loopback-only.
  if (process.env.DEMOS_DESKTOP === '1') {
    const h = host.toLowerCase();
    const ok = /^127\.0\.0\.1:\d+$/.test(h) || /^localhost:\d+$/.test(h) || /^127\.0\.0\.1$|^localhost$/.test(h);
    const lanSync = request.headers.get('x-demos-lan') === '1' && PEER_SIGNED_PATHS.has(pathname);
    if (!ok && !lanSync) {
      return NextResponse.json({ error: 'forbidden-host' }, { status: 403 });
    }
  }

  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return NextResponse.next();
  }

  const isSync = PEER_SIGNED_PATHS.has(pathname);

  // (b) origin/fetch-site check (skip peer-signed endpoints).
  if (!isSync) {
    const origin = request.headers.get('origin');
    if (origin) {
      let originHost: string;
      try {
        originHost = new URL(origin).host;
      } catch {
        return NextResponse.json({ error: 'bad-origin' }, { status: 403 });
      }
      if (originHost.toLowerCase() !== host.toLowerCase()) {
        return NextResponse.json({ error: 'cross-origin' }, { status: 403 });
      }
    } else {
      const fetchSite = request.headers.get('sec-fetch-site');
      if (fetchSite && !['same-origin', 'none'].includes(fetchSite.toLowerCase())) {
        return NextResponse.json({ error: 'cross-origin' }, { status: 403 });
      }
    }
  }

  // (c) device API is JSON-only — no "simple request" cross-site posts.
  if (!isSync && method === 'POST' && pathname.startsWith('/api/device/')) {
    const ct = (request.headers.get('content-type') ?? '').toLowerCase();
    if (!ct.includes('application/json')) {
      return NextResponse.json({ error: 'expected-json' }, { status: 415 });
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: '/api/:path*',
};
