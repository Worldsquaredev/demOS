const http = require('node:http');
const { DEFAULT_PORT, DEFAULT_BIND_HOST, rendezvousPort } = require('./rendezvous-host.cjs');

const BODY_LIMIT = 2048;
const RATE_WINDOW = 60_000;
const RATE_LIMIT = 60;
const TIMEOUT = 10_000;
const FORWARDED_HEADERS = [
  'host', 'content-type', 'x-demos-response-challenge', 'x-demos-response-did', 'x-demos-response-proof',
];

function createRendezvousProxy(appPort) {
  const hits = new Map();
  const server = http.createServer({
    headersTimeout: 5000, requestTimeout: TIMEOUT, connectionsCheckingInterval: 1000,
  }, (req, res) => {
    const reject = status => res.writeHead(status, { Connection: 'close' }).end();
    if (!['GET', 'POST'].includes(req.method) || req.url.split('?')[0] !== '/api/rendezvous') {
      return reject(404);
    }
    const ip = req.socket.remoteAddress;
    const now = Date.now();
    let hit = hits.get(ip);
    if (!hit || hit.until <= now) {
      hit = { count: 0, until: now + RATE_WINDOW };
      hits.set(ip, hit);
    }
    if (hit.count >= RATE_LIMIT) return reject(429);
    hit.count++;

    if (Number(req.headers['content-length']) > BODY_LIMIT) return reject(413);
    const chunks = [];
    let size = 0;
    // An event listener can stop reading without destroying the socket before the 413 is sent.
    req.on('data', chunk => {
      size += chunk.length;
      if (size > BODY_LIMIT) {
        req.pause();
        reject(413);
      } else chunks.push(chunk);
    });
    req.on('end', () => {
      if (res.writableEnded) return;
      const headers = { 'x-demos-lan': '1' };
      for (const name of FORWARDED_HEADERS) {
        if (req.headers[name] !== undefined) headers[name] = req.headers[name];
      }
      if (size || req.method === 'POST') headers['content-length'] = size;
      const upstream = http.request({
        hostname: '127.0.0.1', port: appPort, method: req.method, path: req.url, headers,
      }, reply => {
        res.writeHead(reply.statusCode, reply.headers);
        reply.on('error', () => res.destroy());
        reply.pipe(res);
      });
      const deadline = setTimeout(() => upstream.destroy(), TIMEOUT);
      res.once('close', () => {
        clearTimeout(deadline);
        upstream.destroy();
      });
      upstream.on('error', () => {
        if (res.headersSent) res.destroy();
        else if (!res.destroyed) reject(502);
      });
      upstream.end(Buffer.concat(chunks, size));
    });
  });
  server.on('connect', (_req, socket) => {
    socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
  });
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [ip, hit] of hits) if (hit.until <= now) hits.delete(ip);
  }, RATE_WINDOW).unref();
  server.on('close', () => clearInterval(cleanup));
  return server;
}

function startRendezvousProxy(appPort, { port = DEFAULT_PORT, bindHost = DEFAULT_BIND_HOST } = {}) {
  const listenPort = rendezvousPort(port);
  const server = createRendezvousProxy(appPort);
  server.listen(listenPort, bindHost);
  return server;
}

module.exports = { createRendezvousProxy, startRendezvousProxy };
