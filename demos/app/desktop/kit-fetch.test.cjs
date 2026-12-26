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

function fixture(t, { manifest, files = {} }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demos-kit-fetch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const keysDir = path.join(dir, 'keys');
  const dataDir = path.join(dir, 'data');
  fs.mkdirSync(keysDir, { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/api/kit/manifest' && manifest) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(manifest));
      return;
    }
    if (url.pathname === '/api/kit/package') {
      const name = { 'windows-x64': 'demos-windows-setup.exe', 'android-apk': 'demos-android.apk' }[url.searchParams.get('platform')];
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
    resolve({ dir, keysDir, dataDir, server, origin: `http://127.0.0.1:${server.address().port}` })));
}
const close = (server) => new Promise((r) => { server.closeAllConnections(); server.close(r); });

test('happy path: verifies, stores package + manifest, reports development signer', async (t) => {
  const bytes = Buffer.from('fake installer bytes');
  const { kp, manifest } = sign({ packages: [{
    platform: 'windows-x64', version: '0.1.0', file: 'demos-windows-setup.exe',
    size: bytes.length, sha256: require('node:crypto').createHash('sha256').update(bytes).digest('hex'),
  }] });
  const f = await fixture(t, { manifest, files: { 'demos-windows-setup.exe': bytes } });
  fs.writeFileSync(path.join(f.keysDir, 'peer.pub'), `${kp.publicKey}\n`);
  try {
    const res = await fetchKit({ origin: f.origin, dataDir: f.dataDir, keysDir: f.keysDir });
    assert.equal(res.ok, true);
    assert.equal(res.releaseId, 'peer-kit-1');
    assert.equal(res.signer, 'development');
    assert.match(res.notice, /M9/);
    assert.deepEqual(res.packages.filter((p) => p.ok).map((p) => p.platform), ['windows-x64']);
    const kit = path.join(f.dataDir, 'kit');
    assert.deepEqual(fs.readFileSync(path.join(kit, 'demos-windows-setup.exe')), bytes);
    assert.equal(JSON.parse(fs.readFileSync(path.join(kit, 'incoming', 'manifest.json'), 'utf8')).releaseId, 'peer-kit-1');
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
