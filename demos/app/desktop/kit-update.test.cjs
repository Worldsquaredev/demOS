'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const rm = require('./release-manifest.cjs');
const { checkForUpdates, applyUpdate, spawnInstaller } = require('./kit-update.cjs');

function tmpdir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demos-kit-update-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function sign(packages, key) {
  const kp = key ?? rm.generateKeyPair();
  const manifest = rm.signManifest({
    manifestVersion: 1, releaseId: 'update-1', builtAt: '2026-11-13T00:00:00Z', packages,
  }, kp.privateKey);
  return { kp, manifest };
}

function entry(platform, version, bytes) {
  return {
    platform, version,
    file: platform === 'windows-x64' ? 'demos-windows-setup.exe' : 'demos-android.apk',
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    size: bytes.length,
  };
}

function peerServer(t, { manifest, files = {}, hang = false }) {
  const server = http.createServer((req, res) => {
    if (hang) return; // never answers: exercises the bounded timeout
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
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    t.after(() => new Promise((r) => { server.closeAllConnections(); server.close(r); }));
    resolve(`http://127.0.0.1:${server.address().port}`);
  }));
}

function keysDirFor(t, kp) {
  const dir = path.join(tmpdir(t), 'keys');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'peer.pub'), `${kp.publicKey}\n`);
  return dir;
}

test('update-check lists only verified+newer; tampered/older/equal/unreachable are skipped', async (t) => {
  const bytes = Buffer.from('new installer');
  const good = sign([entry('windows-x64', '0.2.0', bytes)]);
  const goodKeys = keysDirFor(t, good.kp);
  const goodOrigin = await peerServer(t, { manifest: good.manifest, files: { 'demos-windows-setup.exe': bytes } });

  // Same bytes, signature broken by a post-sign edit → untrusted/invalid.
  const tampered = { ...good.manifest, releaseId: 'edited-after-signing' };
  const tamperedOrigin = await peerServer(t, { manifest: tampered });

  const older = sign([entry('windows-x64', '0.0.9', bytes)], good.kp);
  const olderOrigin = await peerServer(t, { manifest: older.manifest });
  const equal = sign([entry('windows-x64', '0.1.0', bytes)], good.kp);
  const equalOrigin = await peerServer(t, { manifest: equal.manifest });

  const deadOrigin = 'http://127.0.0.1:1'; // nothing listens

  const res = await checkForUpdates({
    peers: [goodOrigin, tamperedOrigin, olderOrigin, equalOrigin, deadOrigin].map((origin) => ({ origin })),
    current: '0.1.0',
    keysDir: goodKeys,
  });
  assert.equal(res.current, '0.1.0');
  assert.deepEqual(res.updates, [{
    platform: 'windows-x64', version: '0.2.0', origin: goodOrigin,
    releaseId: 'update-1', signer: 'development', notice: rm.DEV_SIGNATURE_NOTICE,
  }]);
  const reasons = res.errors.map((e) => e.reason).sort();
  assert.deepEqual(reasons, ['bad-signature', 'unreachable']);
});

test('update-check keeps the highest offer across peers and survives a hung peer', async (t) => {
  const bytes = Buffer.from('x');
  const a = sign([entry('windows-x64', '0.2.0', bytes)]);
  const b = sign([entry('windows-x64', '0.3.0', bytes)], a.kp);
  const keysDir = keysDirFor(t, a.kp);
  const aOrigin = await peerServer(t, { manifest: a.manifest });
  const bOrigin = await peerServer(t, { manifest: b.manifest });
  const hungOrigin = await peerServer(t, { manifest: null, hang: true });
  const res = await checkForUpdates({
    peers: [{ origin: aOrigin }, { origin: bOrigin }, { origin: hungOrigin }],
    current: '0.1.0', keysDir, timeoutMs: 250,
  });
  assert.deepEqual(res.updates.map((u) => `${u.version}@${u.origin}`), [`0.3.0@${bOrigin}`]);
  assert.equal(res.errors[0].reason, 'timeout');
});

test('applyUpdate verifies, stores and reports the newer package', async (t) => {
  const bytes = Buffer.from('real installer bytes');
  const { kp, manifest } = sign([entry('windows-x64', '0.2.0', bytes)]);
  const keysDir = keysDirFor(t, kp);
  const dataDir = path.join(tmpdir(t), 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const origin = await peerServer(t, { manifest, files: { 'demos-windows-setup.exe': bytes } });
  const res = await applyUpdate({ origin, platform: 'windows-x64', dataDir, current: '0.1.0', keysDir });
  assert.equal(res.ok, true);
  assert.equal(res.version, '0.2.0');
  assert.equal(res.signer, 'development');
  assert.match(res.notice, /M9/);
  assert.equal(fs.readFileSync(res.file).toString(), bytes.toString());
  // A second apply against the same offer now refuses: not newer anymore.
  const again = await applyUpdate({ origin, platform: 'windows-x64', dataDir, current: '0.2.0', keysDir });
  assert.deepEqual(again, { ok: false, reason: 'not-newer' });
});

test('applyUpdate refuses tampered packages and unknown platforms', async (t) => {
  const bytes = Buffer.from('good');
  const { kp, manifest } = sign([entry('windows-x64', '0.2.0', bytes)]);
  const keysDir = keysDirFor(t, kp);
  const dataDir = path.join(tmpdir(t), 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const origin = await peerServer(t, { manifest, files: { 'demos-windows-setup.exe': Buffer.from('evil') } });
  const res = await applyUpdate({ origin, platform: 'windows-x64', dataDir, current: '0.1.0', keysDir });
  assert.deepEqual(res, { ok: false, reason: 'sha256-mismatch' });
  assert.deepEqual(await applyUpdate({ origin, platform: 'plan9', dataDir, current: '0.1.0', keysDir }), { ok: false, reason: 'bad-platform' });
});

test('spawnInstaller spawns detached in update mode, without /S, and unrefs', async (t) => {
  const calls = [];
  const child = spawnInstaller('C:\\kit\\demos-windows-setup.exe', {
    spawnImpl: (file, args, opts) => {
      calls.push({ file, args, opts });
      return { unref() { calls.push({ unref: true }); } };
    },
  });
  assert.equal(typeof child, 'object');
  assert.deepEqual(calls, [
    { file: 'C:\\kit\\demos-windows-setup.exe', args: ['/UPDATE'], opts: { detached: true, stdio: 'ignore' } },
    { unref: true },
  ]);
  // Interactive on purpose: no /S — the installer UI is the second confirmation.
  assert.equal(calls[0].args.includes('/S'), false);
});

test('the configured NSIS template skips uninstall choices in update mode without skipping the wizard', () => {
  const { bundle } = require('../src-tauri/tauri.conf.json');
  const template = fs.readFileSync(path.resolve(__dirname, '../src-tauri', bundle.windows.nsis.template), 'utf8');
  assert.match(template, /Function \.onInit\s+[\s\S]*?\${GetOptions} \$CMDLINE "\/UPDATE" \$UpdateMode\s+\${IfNot} \${Errors}\s+StrCpy \$UpdateMode 1/);
  const page = template.match(/^Function PageReinstall\r?\n([\s\S]*?)^FunctionEnd/m)?.[1];
  assert.match(page, /^\s*\${If} \$UpdateMode = 1\s+Abort\s+\${EndIf}/);
  assert.match(page, /\$\(uninstallBeforeInstalling\)[\s\S]*nsDialogs::Show/);
  assert.match(template, /!insertmacro MUI_PAGE_WELCOME[\s\S]*Page custom PageReinstall PageLeaveReinstall[\s\S]*!insertmacro MUI_PAGE_DIRECTORY[\s\S]*!insertmacro MUI_PAGE_INSTFILES/);
});
