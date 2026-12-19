// ADR 084: desktop Tor pieces — fetch to .onion through a SOCKS5 proxy (a
// fake Tor here), the torrc, and the pinned Tor download.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const http = require('node:http');
const { onionFetch, isOnionUrl, installOnionFetch } = require('./onion-fetch.cjs');
const { torrc, SOCKS_PORT } = require('./tor-node.cjs');
const { TOR_BUNDLE } = require('./stage-tor.cjs');

const ONION = `${'a'.repeat(56)}.onion`;

/** A fake Tor: accepts SOCKS5 CONNECT to ONION:80 and forwards to a local HTTP server. */
async function fakeTor(httpPort, seen) {
  const server = net.createServer((client) => {
    let stage = 0;
    client.once('data', (hello) => {
      assert.deepEqual([...hello], [5, 1, 0]);
      client.write(Buffer.from([5, 0]));
      client.once('data', (req) => {
        const len = req[4];
        const host = req.subarray(5, 5 + len).toString();
        const port = req.readUInt16BE(5 + len);
        seen.push(`${host}:${port}`);
        if (host !== ONION) { client.end(Buffer.from([5, 4, 0, 1, 0, 0, 0, 0, 0, 0])); return; }
        const upstream = net.connect(httpPort, '127.0.0.1', () => {
          client.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]));
          client.pipe(upstream).pipe(client);
        });
        stage = 1;
      });
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return server;
}

test('fetches an onion URL through SOCKS5 with the onion Host, method, headers and body', async () => {
  const got = [];
  const web = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      got.push({ method: req.method, url: req.url, host: req.headers.host, did: req.headers['x-demos-node-did'], body });
      res.writeHead(200, { 'Content-Type': 'application/json', 'x-demos-response-did': 'did:ethr:0x1' });
      res.end('{"ok":true}');
    });
  });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  const seen = [];
  const tor = await fakeTor(web.address().port, seen);
  try {
    const res = await onionFetch(tor.address().port, `http://${ONION}/api/storage/sync?afterSeq=4`, {
      method: 'POST', headers: { 'x-demos-node-did': 'did:ethr:0xabc', 'Content-Type': 'application/json' }, body: '{"objects":[]}',
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    assert.equal(res.headers.get('x-demos-response-did'), 'did:ethr:0x1');
    assert.deepEqual(seen, [`${ONION}:80`]);
    assert.deepEqual(got, [{ method: 'POST', url: '/api/storage/sync?afterSeq=4', host: ONION, did: 'did:ethr:0xabc', body: '{"objects":[]}' }]);
  } finally { tor.close(); web.close(); }
});

test('reports an unreachable onion service as an error', async () => {
  const tor = await fakeTor(1, []);
  try {
    await assert.rejects(onionFetch(tor.address().port, `http://${'b'.repeat(56)}.onion/x`), /could not reach/);
  } finally { tor.close(); }
});

test('only onion URLs are diverted; other requests keep the original fetch', async () => {
  assert.equal(isOnionUrl(`http://${ONION}/api/storage/sync`), true);
  assert.equal(isOnionUrl('http://192.168.0.26:43180/api/storage/sync'), false);
  assert.equal(isOnionUrl('https://example.onion.evil.test/'), false);
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (u) => { calls.push(String(u)); return new Response('x'); };
  try {
    installOnionFetch(SOCKS_PORT);
    await globalThis.fetch('http://127.0.0.1:1/plain');
    assert.deepEqual(calls, ['http://127.0.0.1:1/plain']);
  } finally { globalThis.fetch = original; }
});

test('torrc publishes only the LAN proxy as the onion service and keeps SOCKS on loopback', () => {
  const conf = torrc('C:\\data', 43180);
  assert.match(conf, /^SocksPort 127\.0\.0\.1:43185$/m);
  assert.match(conf, /^ControlPort 0$/m);
  assert.match(conf, /^HiddenServicePort 80 127\.0\.0\.1:43180$/m);
  assert.doesNotMatch(conf, /43179/);
});

test('Support the network off: Tor runs as a client only (no onion service)', () => {
  const conf = torrc('C:\data', 43180, false);
  assert.match(conf, /^SocksPort 127\.0\.0\.1:43185$/m);
  assert.doesNotMatch(conf, /HiddenService/);
});

test('Support the network is on unless network-support.json says otherwise', () => {
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
  const { supportsNetwork } = require('./tor-node.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demos-support-'));
  try {
    assert.equal(supportsNetwork(dir), true);
    fs.writeFileSync(path.join(dir, 'network-support.json'), JSON.stringify({ support: false }));
    assert.equal(supportsNetwork(dir), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the Tor download is pinned to an exact release and SHA-256', () => {
  assert.match(TOR_BUNDLE.url, /^https:\/\/dist\.torproject\.org\/torbrowser\/16\.0\.4\/tor-expert-bundle-windows-x86_64-16\.0\.4\.tar\.gz$/);
  assert.match(TOR_BUNDLE.sha256, /^[0-9a-f]{64}$/);
});
