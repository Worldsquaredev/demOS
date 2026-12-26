/**
 * LAN proxy for linking, authenticated peer sync/relay, and public kits.
 * Listens on 0.0.0.0 and forwards ONLY the exact method/path allowlist
 * below to loopback, rewriting Host and tagging x-demos-lan:1.
 * Everything else gets a 404. Kit status and mutations stay loopback-only.
 *
 * Kit downloads are public over HTTP: receivers must verify the trusted
 * signed manifest and package digest. Linking uses its QR-carried secret;
 * sync and relay endpoints enforce their own peer authentication.
 * Triggers the Windows firewall prompt on first run.
 */
const http = require('node:http');

const ALLOWED = new Map([
  ['POST /api/link/request', 'POST'],
  ['GET /api/link/status', 'GET'],
  ['POST /api/link/complete', 'POST'],
  // ADR 035: peer sync — makes a discovered desktop reachable over LAN
  // without opening the UI. Auth is the signed peer handshake, not LAN
  // presence; the loopback Host check is bypassed only for these paths.
  ['GET /api/storage/sync', 'GET'],
  ['POST /api/storage/sync', 'POST'],
  ['GET /api/storage/peers', 'GET'],
  // Starter-free discovery: signed FIND_NODE over the same peer auth.
  ['GET /api/storage/dht', 'GET'],
  // M4b-4: anonymous-ballot relay — key discovery + onion hops. Same
  // peer-auth handshake as sync; the endpoint adds its own body/rate
  // limits, replay guard and relay-pool delay.
  // Public signed distribution only; status and mutation routes stay local.
  ['GET /api/kit/manifest', 'GET'],
  ['GET /api/kit/package', 'GET'],
  ['GET /api/relay/key', 'GET'],
  ['POST /api/relay/onion', 'POST'],
  // Group invites: a join request for a link this device made (peer auth).
  ['POST /api/invite/request', 'POST'],
]);

const MAX_BODY = 64 * 1024;
const RATE_WINDOW = 60_000;
// Dev/test override for multi-node labs on one host, where several
// nodes' pulls share the proxy's single source IP. Production default
// is unchanged.
const configuredMax = Number(process.env.DEMOS_LAN_RATE_MAX || 30);
const RATE_MAX = Number.isFinite(configuredMax) && configuredMax > 0 ? configuredMax : 30;
const MAX_TRACKED_IPS = 4096;
const hits = new Map(); // ip -> timestamps[]

/** The client's address. A request from this machine itself (loopback) is
 *  the entry node's HTTPS proxy speaking for an internet client: it puts
 *  that client's address last in X-Forwarded-For, which is then used so
 *  each client has its own limit. Nobody else's forwarded header is
 *  trusted, so LAN devices cannot pose as someone else. */
function clientIp(req) {
  const socketIp = req.socket.remoteAddress || 'unknown';
  if (!/^(127\.|::1$|::ffff:127\.)/.test(socketIp)) return socketIp;
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
  return forwarded.length ? forwarded[forwarded.length - 1] : socketIp;
}

function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW);
  const limited = list.length >= RATE_MAX;
  if (!limited) list.push(now);
  // Re-inserting keeps the map in last-use order, so the oldest goes first.
  hits.delete(ip);
  hits.set(ip, list);
  if (hits.size > MAX_TRACKED_IPS) hits.delete(hits.keys().next().value);
  return limited;
}

function makeHandler(loopbackPort) {
  return function handler(req, res) {
    const key = `${req.method} ${req.url.split('?')[0]}`;
    if (!ALLOWED.has(key)) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end('{"error":"not-found"}');
      return;
    }
    // Peer-auth'd endpoints verify a signature over the externally visible
    // target URL — preserve Host so origin+path match what the peer signed.
    const peerSync = key.endsWith(' /api/storage/sync') || key === 'GET /api/storage/peers' ||
      key === 'GET /api/storage/dht' || key === 'POST /api/relay/onion' || key === 'POST /api/invite/request';
    const ip = clientIp(req);
    if (rateLimited(ip)) {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end('{"error":"rate-limited"}');
      return;
    }
    const chunks = [];
    let size = 0;
    let tooBig = false;
    req.on('data', (chunk) => {
      if (tooBig) return;
      const bytes = Buffer.from(chunk);
      size += bytes.length;
      if (size > MAX_BODY) {
        tooBig = true;
        chunks.length = 0;
        res.writeHead(413, { 'Content-Type': 'application/json', Connection: 'close' });
        res.end('{"error":"too-large"}', () => req.destroy());
        return;
      }
      chunks.push(bytes);
    });
    req.on('end', () => {
      if (tooBig) return;
      const body = Buffer.concat(chunks);
      const upstream = http.request(
        {
          host: '127.0.0.1',
          port: loopbackPort,
          method: req.method,
          path: req.url,
          headers: {
            ...req.headers,
            host: peerSync && req.headers.host ? req.headers.host : `127.0.0.1:${loopbackPort}`,
            'x-demos-lan': '1',
            'x-forwarded-for': ip,
          },
        },
        (up) => {
          res.writeHead(up.statusCode || 502, up.headers);
          up.pipe(res);
        },
      );
      upstream.on('error', () => {
        res.writeHead(502);
        res.end('{"error":"upstream-unreachable"}');
      });
      if (body.length) upstream.write(body);
      upstream.end();
    });
  };
}

function startLanProxy(loopbackPort) {
  const lanPort = Number(process.env.DEMOS_LAN_PORT || 43180);
  // These bound how long a client may take to send a request, not how long
  // a package download may run.
  const server = http.createServer(
    { headersTimeout: 10_000, requestTimeout: 30_000 }, makeHandler(loopbackPort));
  server.listen(lanPort, '0.0.0.0', () => {
    console.log(`[lan-proxy] listening on 0.0.0.0:${lanPort} -> 127.0.0.1:${loopbackPort}`);
  });
  server.on('error', (e) => console.warn('[lan-proxy]', e.message));
  return server;
}

module.exports = { makeHandler, startLanProxy, clientIp };
