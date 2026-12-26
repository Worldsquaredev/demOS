const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { startLanProxy } = require('./lan-proxy.cjs');
const ou = require('./online-update.cjs');

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const close = (server) => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); });

function post(port, chunks) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/api/storage/sync' }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on('error', reject);
    for (const c of chunks) req.write(c);
    req.end();
  });
}

test('lan-proxy bounds bodies in bytes and forwards split characters intact', async (t) => {
  const received = [];
  const upstream = http.createServer((req, res) => {
    const parts = [];
    req.on('data', (c) => parts.push(c));
    req.on('end', () => { received.push(Buffer.concat(parts)); res.end('{}'); });
  });
  await listen(upstream);
  process.env.DEMOS_LAN_PORT = '0';
  const proxy = startLanProxy(upstream.address().port);
  await new Promise((resolve) => proxy.once('listening', resolve));
  t.after(async () => { await close(proxy); await close(upstream); });
  const { port } = proxy.address();

  assert.equal(proxy.headersTimeout, 10_000);
  assert.equal(proxy.requestTimeout, 30_000);

  const bytes = Buffer.from('é');
  assert.equal(await post(port, [bytes.subarray(0, 1), bytes.subarray(1)]), 200);
  assert.deepEqual(received[0], bytes);

  // 40k two-byte characters: under 64k characters, over 64k bytes.
  assert.equal(await post(port, ['é'.repeat(40_000)]), 413);
  assert.equal(received.length, 1);
});

test('online update stops a download that outgrows the offered size', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'demos-limit-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  let cancelled = false;
  const body = new ReadableStream({
    pull(c) { c.enqueue(new Uint8Array(1024)); },
    cancel() { cancelled = true; },
  });
  const offer = {
    version: '9.9.9', url: 'https://example.test/demos-windows-setup.exe',
    size: 2048, sha256: crypto.createHash('sha256').update('x').digest('hex'),
  };
  const result = await ou.downloadOnlineUpdate({ dataDir, offer, fetchImpl: async () => ({ ok: true, status: 200, body }) });
  assert.deepEqual(result, { ok: false, reason: 'size-mismatch' });
  assert.equal(cancelled, true);
  assert.deepEqual(fs.readdirSync(path.join(dataDir, 'kit', 'online')), []);
});
