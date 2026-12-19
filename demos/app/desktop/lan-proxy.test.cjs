const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { makeHandler, clientIp } = require('./lan-proxy.cjs');

function fakeUpstream(received) {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      received.push({ method: req.method, url: req.url, headers: req.headers });
      let b = '';
      req.on('data', (c) => (b += c));
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
      });
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

async function call(handler, { method, url, body, headers = {} }) {
  return new Promise((resolve) => {
    const chunks = [];
    const req = new (require('node:stream').PassThrough)();
    req.method = method;
    req.url = url;
    req.headers = headers;
    req.socket = { remoteAddress: '192.168.1.20' };
    const res = {
      statusCode: 0,
      _headers: {},
      writeHead(code, h) { this.statusCode = code; Object.assign(this._headers, h || {}); },
      end(data) { if (data) chunks.push(data); resolve({ status: this.statusCode, body: chunks.join('') }); },
      write(chunk) { chunks.push(chunk); return true; },
      setHeader() {},
      headersSent: false,
      once() {},
      emit() {},
      on() {},
      pipe() {},
      flushHeaders() {},
    };
    // minimal ServerResponse: our handler only uses writeHead/end/(pipe from upstream)
    handler(req, res);
    if (body) { req.emit('data', body); }
    req.emit('end');
    setTimeout(() => resolve({ status: res.statusCode || 0, body: chunks.join('') }), 1500);
  });
}

test('lan-proxy whitelist, host rewrite, lan header, limits', async () => {
  const received = [];
  const upstream = await fakeUpstream(received);
  const port = upstream.address().port;
  const handler = makeHandler(port);
  try {
    // non-whitelisted path -> 404
    let r = await call(handler, { method: 'GET', url: '/api/device/status' });
    assert.equal(r.status, 404);
    r = await call(handler, { method: 'POST', url: '/api/link/request' });
    assert.equal(r.status, 200);
    assert.equal(received.length, 1);
    assert.equal(received[0].headers.host, `127.0.0.1:${port}`);
    assert.equal(received[0].headers['x-demos-lan'], '1');
    assert.equal(received[0].headers['x-forwarded-for'], '192.168.1.20');
    assert.equal(received[0].url, '/api/link/request');
  } finally {
    upstream.close();
  }
});

test('lan-proxy forwards peer sync endpoints (ADR 035)', async () => {
  const received = [];
  const upstream = await fakeUpstream(received);
  const port = upstream.address().port;
  const handler = makeHandler(port);
  try {
    assert.equal((await call(handler, { method: 'GET', url: '/api/storage/sync?limit=500' })).status, 200);
    assert.equal((await call(handler, { method: 'POST', url: '/api/storage/sync', body: '{"objects":[]}' })).status, 200);
    assert.equal((await call(handler, { method: 'GET', url: '/api/storage/peers' })).status, 200);
    assert.equal((await call(handler, { method: 'GET', url: '/api/storage/dht?target=x' })).status, 200);
    assert.equal((await call(handler, { method: 'POST', url: '/api/storage/dht' })).status, 404);
    // Query strings survive; methods outside the whitelist still 404.
    assert.equal(received[0].url, '/api/storage/sync?limit=500');
    assert.equal((await call(handler, { method: 'DELETE', url: '/api/storage/sync' })).status, 404);
    assert.equal((await call(handler, { method: 'GET', url: '/api/storage/status' })).status, 404);
    // M4b-4: ballot-relay endpoints are whitelisted too.
    assert.equal((await call(handler, { method: 'GET', url: '/api/relay/key' })).status, 200);
    assert.equal((await call(handler, { method: 'POST', url: '/api/relay/onion', body: '{}' })).status, 200);
    assert.equal((await call(handler, { method: 'GET', url: '/api/relay/onion' })).status, 404);
    for (const r of received) {
      assert.equal(r.headers['x-demos-lan'], '1');
      assert.equal(r.headers.host, `127.0.0.1:${port}`);
    }
  } finally {
    upstream.close();
  }
});

test('lan-proxy preserves the signed peer target host but not the linking host', async () => {
  const received = [];
  const upstream = await fakeUpstream(received);
  const port = upstream.address().port;
  const handler = makeHandler(port);
  try {
    const headers = { host: '10.0.2.2:3162' };
    await call(handler, { method: 'GET', url: '/api/storage/sync?limit=500', headers });
    assert.equal(received[0].headers.host, headers.host);
    await call(handler, { method: 'POST', url: '/api/relay/onion', headers, body: '{}' });
    assert.equal(received[1].headers.host, headers.host);
    await call(handler, { method: 'POST', url: '/api/link/request', headers });
    assert.equal(received[2].headers.host, `127.0.0.1:${port}`);
  } finally {
    upstream.close();
  }
});

test('lan-proxy rate limit blocks the 31st request in a minute', async () => {
  const upstream = await fakeUpstream([]);
  const handler = makeHandler(upstream.address().port);
  try {
    let last = 0;
    for (let i = 0; i < 31; i++) {
      const r = await call(handler, { method: 'GET', url: '/api/link/status?nonce=x' });
      last = r.status;
    }
    assert.equal(last, 429);
  } finally {
    upstream.close();
  }
});

test('each internet client behind the entry node proxy gets its own limit; LAN clients cannot spoof one', () => {
  const r = (remoteAddress, xff) => ({ socket: { remoteAddress }, headers: xff ? { 'x-forwarded-for': xff } : {} });
  assert.equal(clientIp(r('127.0.0.1', '203.0.113.7')), '203.0.113.7');
  assert.equal(clientIp(r('::1', '1.2.3.4, 203.0.113.8')), '203.0.113.8');
  assert.equal(clientIp(r('::ffff:127.0.0.1', '203.0.113.9')), '203.0.113.9');
  assert.equal(clientIp(r('127.0.0.1')), '127.0.0.1');
  assert.equal(clientIp(r('192.168.1.20', '203.0.113.7')), '192.168.1.20');
});
