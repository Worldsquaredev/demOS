const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { kitResponse } = require('./kit-http.cjs');
const { makeHandler } = require('./lan-proxy.cjs');
const request = (query = '') => new Request(`http://localhost/api/kit/package${query}`);
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demos-kit-http-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'kit'));
  const entry = { platform: 'android-apk', version: '1.0.0', size: 3, sha256: 'a'.repeat(64) };
  const write = (file, value) => fs.writeFileSync(path.join(dir, 'kit', file), JSON.stringify(value));
  write('manifest.json', { releaseId: 'test', packages: [entry] });
  write('kit-status.json', { packages: [{ ...entry, releaseId: 'test', servable: true }] });
  fs.writeFileSync(path.join(dir, 'kit', 'demos-android.apk'), 'apk');
  return { dir, entry, write };
}
test('manifest and status are public JSON; absent kit is 404', async t => {
  const { dir } = fixture(t);
  assert.equal(kitResponse(request(), 'manifest', dir).status, 200);
  assert.equal(kitResponse(request('?full=1'), 'manifest', dir).status, 200);
  assert.equal(kitResponse(request(), 'status', dir).status, 200);
  const absent = kitResponse(request(), 'manifest', path.join(dir, 'absent'));
  assert.equal(absent.status, 404);
  assert.deepEqual(await absent.json(), { error: 'no-kit' });
});
test('streams only mapped, servable entries matched to the current manifest', async t => {
  const { dir, write, entry } = fixture(t);
  const response = kitResponse(request('?platform=android-apk&file=../../secret'), 'package', dir);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-length'), '3');
  assert.equal(await response.text(), 'apk');
  write('kit-status.json', { packages: [{ ...entry, servable: false }] });
  assert.equal(kitResponse(request('?platform=android-apk'), 'package', dir).status, 404);
});
test('unknown, injected and duplicate platform values cannot select a path', t => {
  const { dir } = fixture(t);
  for (const q of ['?platform=../../secret', '?platform=__proto__', '?platform=windows-arm', '?platform=android-apk&platform=windows-x64', '']) {
    assert.equal(kitResponse(request(q), 'package', dir).status, 400);
  }
});
test('changed manifest metadata prevents serving a previously authorized file', t => {
  const { dir, write, entry } = fixture(t);
  write('manifest.json', { releaseId: 'new', packages: [entry] });
  assert.equal(kitResponse(request('?platform=android-apk'), 'package', dir).status, 404);
});
test('LAN proxy admits only GET manifest/package, not status, POST or other kit paths', async () => {
  const upstream = http.createServer((req, res) => res.end(req.url));
  const proxy = http.createServer();
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  proxy.on('request', makeHandler(upstream.address().port));
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  try {
    const base = `http://127.0.0.1:${proxy.address().port}`;
    for (const route of ['/api/kit/manifest', '/api/kit/manifest?full=1', '/api/kit/package?platform=android-apk']) {
      const res = await fetch(base + route);
      assert.equal(res.status, 200);
      assert.equal(await res.text(), route);
    }
    for (const route of ['/api/kit/status', '/api/kit/other']) {
      const res = await fetch(base + route); await res.text(); assert.equal(res.status, 404);
    }
    const post = await fetch(base + '/api/kit/manifest', { method: 'POST' });
    await post.text(); assert.equal(post.status, 404);
  } finally {
    proxy.closeAllConnections(); upstream.closeAllConnections();
    await Promise.all([new Promise(resolve => proxy.close(resolve)), new Promise(resolve => upstream.close(resolve))]);
  }
});
