'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const rm = require('./release-manifest.cjs');
const { fetchKit } = require('./kit-fetch.cjs');

function sign(overrides = {}) {
  const kp = rm.generateKeyPair();
  const manifest = rm.signManifest({
    manifestVersion: 1,
    releaseId: 'peer-kit-1',
    builtAt: '2026-11-13T00:00:00Z',
    packages: [{
      platform: 'windows-x64', version: '0.1.0',
      file: 'demos-windows-setup.exe',
      sha256: require('node:crypto').createHash('sha256').update('placeholder').digest('hex'), size: 11,
    }],
    ...overrides,
  }, kp.privateKey);
  return { kp, manifest };
}

function fixture(t, { manifest, fullManifest, rejectFullQuery = false, files = {} }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demos-kit-fetch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const keysDir = path.join(dir, 'keys');
  const dataDir = path.join(dir, 'data');
  fs.mkdirSync(keysDir, { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });
  const requests = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    requests.push(req.url);
    const full = url.searchParams.get('full') === '1';
    if (url.pathname === '/api/kit/manifest' && (full ? !rejectFullQuery && (fullManifest || manifest) : manifest)) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(full && fullManifest ? fullManifest : manifest));
      return;
    }
    if (url.pathname === '/api/kit/package') {
      const name = { 'windows-x64': 'demos-windows-setup.exe', 'android-apk': 'demos-android.apk',
        'linux-helper': 'demos-linux-helper.tar.gz' }[url.searchParams.get('platform')];
      if (name && files[name] !== undefined) {
        res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
        res.end(files[name]);
        return;
      }
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end('{"error":"no-kit"}');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () =>
    resolve({ dir, keysDir, dataDir, server, requests, origin: `http://127.0.0.1:${server.address().port}` })));
}
const close = (server) => new Promise((r) => { server.closeAllConnections(); server.close(r); });

test('happy path: verifies, stores package + manifest, reports development signer', async (t) => {
  const bytes = Buffer.from('fake installer bytes');
  const { kp, manifest } = sign({ packages: [{
    platform: 'windows-x64', version: '0.1.0', file: 'demos-windows-setup.exe',
    size: bytes.length, sha256: require('node:crypto').createHash('sha256').update(bytes).digest('hex'),
  }] });
  const f = await fixture(t, { manifest, rejectFullQuery: true, files: { 'demos-windows-setup.exe': bytes } });
  fs.writeFileSync(path.join(f.keysDir, 'peer.pub'), `${kp.publicKey}\n`);
  try {
    const res = await fetchKit({ origin: f.origin, dataDir: f.dataDir, keysDir: f.keysDir });
    assert.equal(res.ok, true);
    assert.deepEqual(f.requests.slice(0, 2), ['/api/kit/manifest?full=1', '/api/kit/manifest']);
    assert.equal(res.releaseId, 'peer-kit-1');
    assert.equal(res.signer, 'development');
    assert.match(res.notice, /M9/);
    assert.deepEqual(res.packages.filter((p) => p.ok).map((p) => p.platform), ['windows-x64']);
    const kit = path.join(f.dataDir, 'kit');
    assert.deepEqual(fs.readFileSync(path.join(kit, 'demos-windows-setup.exe')), bytes);
    assert.equal(JSON.parse(fs.readFileSync(path.join(kit, 'incoming', 'manifest.json'), 'utf8')).releaseId, 'peer-kit-1');
  } finally { await close(f.server); }
});

test('receives a mixed kit and preserves both independently verified manifests', async t => {
  const { kp, manifest } = sign();
  const helper = Buffer.from('helper archive');
  const fullManifest = rm.signManifest({
    ...manifest,
    packages: [...manifest.packages, {
      platform: 'linux-helper', version: '0.2.0', file: 'demos-linux-helper.tar.gz',
      size: helper.length, sha256: require('node:crypto').createHash('sha256').update(helper).digest('hex'),
    }],
  }, kp.privateKey);
  const f = await fixture(t, { manifest, fullManifest, files: { 'demos-linux-helper.tar.gz': helper } });
  fs.writeFileSync(path.join(f.keysDir, 'peer.pub'), `${kp.publicKey}\n`);
  try {
    const result = await fetchKit({ origin: f.origin, dataDir: f.dataDir, keysDir: f.keysDir, platforms: ['linux-helper'] });
    assert.equal(result.ok, true);
    assert.deepEqual(f.requests, ['/api/kit/manifest?full=1', '/api/kit/package?platform=linux-helper', '/api/kit/manifest']);
    const incoming = path.join(f.dataDir, 'kit', 'incoming');
    const read = (name) => JSON.parse(fs.readFileSync(path.join(incoming, name), 'utf8'));
    assert.deepEqual(read('manifest.json'), manifest);
    assert.deepEqual(read('manifest-full.json'), fullManifest);
    const runtimeDir = path.join(f.dir, 'runtime');
    const bundled = path.join(runtimeDir, 'kit');
    fs.mkdirSync(bundled, { recursive: true });
    fs.cpSync(f.keysDir, path.join(runtimeDir, 'release-keys'), { recursive: true });
    const helperOnly = rm.signManifest({ ...manifest, packages: [fullManifest.packages[1]] }, kp.privateKey);
    fs.writeFileSync(path.join(bundled, 'manifest.json'), JSON.stringify(helperOnly));
    await require('./kit.cjs').prepareKit({ runtimeDir, dataDir: f.dataDir });
    const readServed = (name) => JSON.parse(fs.readFileSync(path.join(f.dataDir, 'kit', name), 'utf8'));
    assert.deepEqual(readServed('manifest.json'), manifest);
    assert.deepEqual(readServed('manifest-full.json'), fullManifest);
  } finally { await close(f.server); }
});

test('tampered bytes are rejected and the temp file is deleted', async (t) => {
  const bytes = Buffer.from('genuine');
  const { kp, manifest } = sign({ packages: [{
    platform: 'windows-x64', version: '0.1.0', file: 'demos-windows-setup.exe',
    size: bytes.length, sha256: require('node:crypto').createHash('sha256').update(bytes).digest('hex'),
  }] });
  const f = await fixture(t, { manifest, files: { 'demos-windows-setup.exe': Buffer.from('tamperd') } });
  fs.writeFileSync(path.join(f.keysDir, 'peer.pub'), `${kp.publicKey}\n`);
  try {
    const res = await fetchKit({ origin: f.origin, dataDir: f.dataDir, keysDir: f.keysDir });
    assert.equal(res.ok, false);
    assert.equal(res.packages[0].ok, false);
    assert.match(res.packages[0].reason, /mismatch|unreachable/);
    const kit = path.join(f.dataDir, 'kit');
    assert.equal(fs.existsSync(path.join(kit, 'demos-windows-setup.exe')), false);
    assert.equal(fs.readdirSync(kit).filter((n) => n.endsWith('.tmp')).length, 0);
  } finally { await close(f.server); }
});

test('a package larger than the signed size is cut off', async (t) => {
  const bytes = Buffer.from('genuine');
  const { kp, manifest } = sign({ packages: [{
    platform: 'windows-x64', version: '0.1.0', file: 'demos-windows-setup.exe',
    size: bytes.length, sha256: require('node:crypto').createHash('sha256').update(bytes).digest('hex'),
  }] });
  const f = await fixture(t, { manifest, files: { 'demos-windows-setup.exe': Buffer.alloc(1024 * 1024) } });
  fs.writeFileSync(path.join(f.keysDir, 'peer.pub'), kp.publicKey);
  try {
    const res = await fetchKit({ origin: f.origin, dataDir: f.dataDir, keysDir: f.keysDir });
    assert.equal(res.packages[0].reason, 'size-mismatch');
    assert.deepEqual(fs.readdirSync(path.join(f.dataDir, 'kit')).filter((n) => n !== 'incoming'), []);
  } finally { await close(f.server); }
});

test('concurrent fetches share one in-flight run (no temp-file collision)', async (t) => {
  const bytes = Buffer.from('fake installer bytes');
  const { kp, manifest } = sign({ packages: [{
    platform: 'windows-x64', version: '0.1.0', file: 'demos-windows-setup.exe',
    size: bytes.length, sha256: require('node:crypto').createHash('sha256').update(bytes).digest('hex'),
  }] });
  const f = await fixture(t, { manifest, files: { 'demos-windows-setup.exe': bytes } });
  fs.writeFileSync(path.join(f.keysDir, 'peer.pub'), `${kp.publicKey}\n`);
  try {
    const p1 = fetchKit({ origin: f.origin, dataDir: f.dataDir, keysDir: f.keysDir });
    const p2 = fetchKit({ origin: f.origin, dataDir: f.dataDir, keysDir: f.keysDir });
    assert.equal(p2, p1);
    const res = await p1;
    assert.equal(res.ok, true);
    const kit = path.join(f.dataDir, 'kit');
    assert.deepEqual(fs.readFileSync(path.join(kit, 'demos-windows-setup.exe')), bytes);
    assert.equal(fs.readdirSync(kit).filter((n) => n.includes('.fetch-') || n.endsWith('.tmp')).length, 0);
    // After the first run settles a new call fetches again.
    const res2 = await fetchKit({ origin: f.origin, dataDir: f.dataDir, keysDir: f.keysDir });
    assert.equal(res2.ok, true);
  } finally { await close(f.server); }
});

test('unsigned/untrusted manifests are refused before any download', async (t) => {
  const { manifest } = sign();
  const f = await fixture(t, { manifest, files: { 'demos-windows-setup.exe': Buffer.from('x') } });
  // No key file written — the signer is untrusted.
  fs.writeFileSync(path.join(f.keysDir, 'other.pub'), `${rm.generateKeyPair().publicKey}\n`);
  try {
    const res = await fetchKit({ origin: f.origin, dataDir: f.dataDir, keysDir: f.keysDir });
    assert.deepEqual(res, { ok: false, reason: 'untrusted-key' });
  } finally { await close(f.server); }
});

test('an older version is still adopted when signature+hashes verify (update gate is M7c)', async (t) => {
  const bytes = Buffer.from('old build');
  const { kp, manifest } = sign({ packages: [{
    platform: 'android-apk', version: '0.0.1', file: 'demos-android.apk',
    size: bytes.length, sha256: require('node:crypto').createHash('sha256').update(bytes).digest('hex'),
  }] });
  const f = await fixture(t, { manifest, files: { 'demos-android.apk': bytes } });
  fs.writeFileSync(path.join(f.keysDir, 'peer.pub'), `${kp.publicKey}\n`);
  try {
    const res = await fetchKit({ origin: f.origin, dataDir: f.dataDir, keysDir: f.keysDir });
    assert.equal(res.ok, true);
    assert.equal(res.packages.find((p) => p.platform === 'android-apk').version, '0.0.1');
    assert.deepEqual(fs.readFileSync(path.join(f.dataDir, 'kit', 'demos-android.apk')), bytes);
  } finally { await close(f.server); }
});

test('missing kit and bad origins fail cleanly', async (t) => {
  const f = await fixture(t, { manifest: null });
  try {
    assert.deepEqual(await fetchKit({ origin: f.origin, dataDir: f.dataDir, keysDir: f.keysDir }), { ok: false, reason: 'no-kit' });
    assert.deepEqual(await fetchKit({ origin: 'http://127.0.0.1:1', dataDir: f.dataDir, keysDir: f.keysDir }), { ok: false, reason: 'manifest-unreachable' });
    await assert.rejects(fetchKit({ origin: 'javascript:alert(1)', dataDir: f.dataDir }), /bad-origin/);
  } finally { await close(f.server); }
});
