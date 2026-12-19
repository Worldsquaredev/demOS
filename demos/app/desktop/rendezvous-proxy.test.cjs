const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const { once } = require('node:events');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { loadRendezvousHost } = require('./rendezvous-host.cjs');
const { createRendezvousProxy, startRendezvousProxy } = require('./rendezvous-proxy.cjs');
const { makeHandler } = require('./lan-proxy.cjs');

test('host config defaults to off and supports file settings and environment overrides', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demos-rendezvous-host-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'rendezvous-host.json');
  const defaults = { enabled: false, port: 43280, publicOrigin: '', bindHost: '127.0.0.1' };
  assert.deepEqual(loadRendezvousHost(dir, {}), defaults);
  assert.deepEqual(loadRendezvousHost(dir, { DEMOS_RENDEZVOUS_NODE: '1' }), { ...defaults, enabled: true });
  const saved = { enabled: true, port: 45000, publicOrigin: 'https://node.example.org', bindHost: '127.0.0.1' };
  fs.writeFileSync(file, JSON.stringify(saved));
  assert.deepEqual(loadRendezvousHost(dir, {}), saved);
  assert.deepEqual(loadRendezvousHost(dir, {
    DEMOS_RENDEZVOUS_NODE: '0', DEMOS_RENDEZVOUS_PORT: '45001',
    DEMOS_RENDEZVOUS_PUBLIC_ORIGIN: 'https://other.example.org:45001', DEMOS_RENDEZVOUS_BIND_HOST: '0.0.0.0',
  }), { enabled: false, port: 45001, publicOrigin: 'https://other.example.org:45001', bindHost: '0.0.0.0' });
  for (const port of [0, 1023, 43179, 43180, 43181, 43182, 43183, 65536, 43280.5]) {
    fs.writeFileSync(file, JSON.stringify({ ...saved, port }));
    assert.throws(() => loadRendezvousHost(dir, {}), /Rendezvous port/);
    assert.throws(() => loadRendezvousHost(dir, { DEMOS_RENDEZVOUS_PORT: String(port) }), /Rendezvous port/);
    assert.throws(() => startRendezvousProxy(0, { port }), /Rendezvous port/);
  }
  fs.writeFileSync(file, 'not JSON');
  assert.throws(() => loadRendezvousHost(dir, {}), SyntaxError);
});

async function listen(t, server) {
  await new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const { port } = server.address();
  assert.ok(port < 43179 || port > 43183);
  return port;
}

test('omitting bindHost listens only on loopback', async t => {
  const bind = http.Server.prototype.listen;
  const listenMock = t.mock.method(http.Server.prototype, 'listen', function (port, host) {
    assert.equal(port, 43280);
    return bind.call(this, 0, host);
  });
  const proxy = startRendezvousProxy(0);
  await once(proxy, 'listening');
  t.after(() => new Promise(resolve => proxy.close(resolve)));
  const { address, port } = proxy.address();
  assert.equal(listenMock.mock.callCount(), 1);
  assert.equal(address, '127.0.0.1');
  assert.ok(port < 43179 || port > 43183);
});

async function fixture(t) {
  const requests = [];
  const upstream = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    requests.push([req.method, req.url, Buffer.concat(chunks).toString(), req.headers]);
    res.writeHead(req.method === 'POST' ? 201 : 200, { 'Cache-Control': 'no-store' }).end('ok');
  });
  const appPort = await listen(t, upstream);
  const port = await listen(t, createRendezvousProxy(appPort));
  return { requests, port, url: `http://127.0.0.1:${port}` };
}

test('forwards only rendezvous GET and POST, preserving query, proof headers and body', async t => {
  const { requests, url } = await fixture(t);
  const get = await fetch(url + '/api/rendezvous?register=1');
  assert.equal(get.status, 200);
  assert.equal(await get.text(), 'ok');
  assert.equal(get.headers.get('cache-control'), 'no-store');
  const post = await fetch(url + '/api/rendezvous', {
    method: 'POST', body: '{"record":true}',
    headers: { 'content-type': 'application/json', 'x-demos-response-proof': 'proof', cookie: 'not-forwarded' },
  });
  assert.equal(post.status, 201);
  assert.deepEqual(requests.map(entry => entry.slice(0, 3)), [
    ['GET', '/api/rendezvous?register=1', ''], ['POST', '/api/rendezvous', '{"record":true}'],
  ]);
  assert.equal(requests[1][3]['x-demos-response-proof'], 'proof');
  assert.equal(requests[1][3]['x-demos-lan'], '1');
  assert.equal(requests[1][3].cookie, undefined);
  for (const route of ['/api/link/status', '/api/kit/manifest', '/api/storage/dht', '/login', '/api/rendezvous/']) {
    assert.equal((await fetch(url + route)).status, 404);
  }
  assert.equal((await fetch(url + '/api/rendezvous', { method: 'PUT' })).status, 404);
  assert.equal(requests.length, 2);
});

test('rejects declared and chunked bodies above 2 KiB before forwarding', async t => {
  const { requests, port, url } = await fixture(t);
  assert.equal((await fetch(url + '/api/rendezvous', { method: 'POST', body: 'a'.repeat(2048) })).status, 201);
  assert.equal((await fetch(url + '/api/rendezvous', { method: 'POST', body: 'a'.repeat(2049) })).status, 413);
  const status = await new Promise((resolve, reject) => {
    const req = http.request(url + '/api/rendezvous', {
      port, method: 'POST', headers: { 'transfer-encoding': 'chunked' },
    }, res => { res.resume(); resolve(res.statusCode); });
    req.on('error', reject);
    req.write('a'.repeat(2048));
    req.end('b');
  });
  assert.equal(status, 413);
  assert.equal(requests.length, 1);
});

test('rate limits by socket source and does not trust X-Forwarded-For', async t => {
  const { requests, url } = await fixture(t);
  for (let i = 0; i < 60; i++) {
    const response = await fetch(url + '/api/rendezvous');
    assert.equal(response.status, 200);
    await response.text();
  }
  assert.equal((await fetch(url + '/api/rendezvous', {
    headers: { 'x-forwarded-for': '192.0.2.1' },
  })).status, 429);
  assert.equal(requests.length, 60);
});

test('the ordinary LAN proxy does not expose the rendezvous route', async t => {
  const prior = process.env.DEMOS_RENDEZVOUS_NODE;
  process.env.DEMOS_RENDEZVOUS_NODE = '1';
  t.after(() => {
    if (prior === undefined) delete process.env.DEMOS_RENDEZVOUS_NODE;
    else process.env.DEMOS_RENDEZVOUS_NODE = prior;
  });
  const port = await listen(t, http.createServer(makeHandler(0)));
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/rendezvous`)).status, 404);
});
