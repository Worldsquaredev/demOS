// Share-kit staging + startup adoption (M7a, ADR 027) on fixture binaries.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const rm = require('./release-manifest.cjs');
const { stageKit } = require('./stage-kit.cjs');
const { prepareKit } = require('./kit.cjs');
const { kitResponse } = require('./kit-http.cjs');

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demos-kit-'));
  const keyDir = path.join(dir, 'keys');
  fs.mkdirSync(keyDir);
  const kp = rm.generateKeyPair();
  fs.writeFileSync(path.join(dir, 'dev.key'), JSON.stringify({ alg: 'ed25519', ...kp }));
  fs.writeFileSync(path.join(keyDir, 'dev-release.pub'), `# dev\n${kp.publicKey}\n`);
  const win = path.join(dir, 'setup.exe');
  const apk = path.join(dir, 'app.apk');
  fs.writeFileSync(win, Buffer.alloc(3000, 7));
  fs.writeFileSync(apk, Buffer.alloc(2000, 9));
  const pub = path.join(dir, 'public');
  fs.mkdirSync(pub);
  fs.writeFileSync(path.join(pub, 'NOTICE.txt'), 'notices');
  return { dir, keyDir, kp, win, apk, pub };
}

async function bundleInto(f, out, opts) {
  const { bundle } = await import('../scripts/release-kit.mjs');
  return bundle({ out, keyFile: path.join(f.dir, 'dev.key'), releaseId: 'fixture-1', builtAt: '2026-11-12T00:00:00Z', notice: 'kit notice', windowsVersion: '0.1.0', apkVersion: '0.1.0', ...opts });
}

test('bundle writes both packages with real sha256 + size and a verifying manifest', async () => {
  const f = fixture();
  const out = path.join(f.dir, 'kit');
  const m = await bundleInto(f, out, { windows: f.win, apk: f.apk });
  assert.deepEqual(m.packages.map((p) => [p.platform, p.file, p.size]), [
    ['windows-x64', 'demos-windows-setup.exe', 3000], ['android-apk', 'demos-android.apk', 2000],
  ]);
  assert.equal(m.packages[0].sha256, rm.hashFile(f.win).sha256);
  assert.equal(rm.verifyManifest(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'), [f.kp.publicKey]).ok, true);
  assert.equal(fs.readFileSync(path.join(out, 'NOTICE.txt'), 'utf8'), 'kit notice');
});

test('a staged helper-only kit serves the verified archive; modified bytes are held', async t => {
  const f = fixture();
  t.after(() => fs.rmSync(f.dir, { recursive: true, force: true }));
  const helper = path.join(f.dir, 'helper.tar.gz');
  fs.writeFileSync(helper, 'helper archive fixture');
  const out = path.join(f.dir, 'kit');
  await bundleInto(f, out, { helper, helperVersion: '0.2.0' });
  const install = path.join(f.dir, 'install');
  const runtime = path.join(install, 'runtime');
  const dataDir = path.join(f.dir, 'data');
  stageKit({ target: runtime, kitDir: out, publicDir: f.pub, keysDir: f.keyDir, includeDevKeys: true, log: () => {} });
  const request = new Request('http://127.0.0.1/api/kit/package?platform=linux-helper');
  assert.equal(kitResponse(request, 'package', dataDir).status, 404);
  await prepareKit({ runtimeDir: runtime, installDir: install, dataDir });
  const download = kitResponse(request, 'package', dataDir);
  assert.equal(download.status, 200);
  assert.match(download.headers.get('content-disposition'), /demos-linux-helper\.tar\.gz/);
  assert.equal(await download.text(), 'helper archive fixture');
  for (const dir of [path.join(runtime, 'kit'), path.join(dataDir, 'kit')]) {
    fs.writeFileSync(path.join(dir, 'demos-linux-helper.tar.gz'), 'altered bytes');
  }
  await prepareKit({ runtimeDir: runtime, installDir: install, dataDir });
  assert.equal(kitResponse(request, 'package', dataDir).status, 404);
});

test('a staged mixed kit serves the legacy and full manifests and authorizes the helper', async t => {
  const f = fixture();
  t.after(() => fs.rmSync(f.dir, { recursive: true, force: true }));
  const helper = path.join(f.dir, 'helper.tar.gz');
  fs.writeFileSync(helper, 'helper archive fixture');
  const out = path.join(f.dir, 'kit');
  await bundleInto(f, out, { windows: f.win, helper });
  const runtimeDir = path.join(f.dir, 'install', 'runtime');
  const dataDir = path.join(f.dir, 'data');
  const stage = () => stageKit({ target: runtimeDir, kitDir: out, publicDir: f.pub, keysDir: f.keyDir, includeDevKeys: true, log: () => {} });
  stage();
  const status = await prepareKit({ runtimeDir, dataDir });
  assert.ok(status.packages.some(p => p.platform === 'linux-helper' && p.servable));
  const response = (query, kind) => kitResponse(new Request(`http://localhost/api/kit/${kind}${query}`), kind, dataDir);
  const legacy = await response('', 'manifest').json();
  const full = await response('?full=1', 'manifest').json();
  assert.equal(rm.verifyManifest(legacy, [f.kp.publicKey]).ok, true);
  assert.equal(rm.verifyManifest(full, [f.kp.publicKey]).ok, true);
  assert.deepEqual(legacy.packages.map(p => p.platform), ['windows-x64']);
  assert.deepEqual(full.packages.map(p => p.platform), ['windows-x64', 'linux-helper']);
  assert.equal(await response('?platform=linux-helper', 'package').text(), 'helper archive fixture');
  fs.appendFileSync(path.join(out, 'demos-linux-helper.tar.gz'), 'x');
  assert.throws(stage, /demos-linux-helper\.tar\.gz: size-mismatch/);
});

test('a helper-only bootstrap kit does not hide installers fetched from a legacy peer', async t => {
  const f = fixture();
  t.after(() => fs.rmSync(f.dir, { recursive: true, force: true }));
  const helper = path.join(f.dir, 'helper.tar.gz');
  fs.writeFileSync(helper, 'helper archive fixture');
  const out = path.join(f.dir, 'bootstrap');
  await bundleInto(f, out, { helper, releaseId: 'bootstrap' });
  const runtimeDir = path.join(f.dir, 'install', 'runtime');
  const dataDir = path.join(f.dir, 'data');
  stageKit({ target: runtimeDir, kitDir: out, publicDir: f.pub, keysDir: f.keyDir, includeDevKeys: true, log: () => {} });
  const kitDir = path.join(dataDir, 'kit');
  const incoming = path.join(kitDir, 'incoming');
  const installers = await bundleInto(f, incoming, { windows: f.win, apk: f.apk, releaseId: 'legacy-peer' });
  for (const { file } of installers.packages) {
    fs.renameSync(path.join(incoming, file), path.join(kitDir, file));
  }
  const fullPath = path.join(kitDir, 'manifest-full.json');
  fs.copyFileSync(path.join(out, 'manifest.json'), fullPath);

  await prepareKit({ runtimeDir, dataDir });

  const legacy = JSON.parse(fs.readFileSync(path.join(kitDir, 'manifest.json'), 'utf8'));
  assert.deepEqual(legacy, installers);
  assert.deepEqual(legacy.packages.map(p => p.platform), ['windows-x64', 'android-apk']);
  assert.equal(fs.existsSync(fullPath), false);
  const response = kitResponse(new Request('http://localhost/api/kit/manifest?full=1'), 'manifest', dataDir);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), legacy);

  const helperRequest = new Request('http://localhost/api/kit/package?platform=linux-helper');
  const download = kitResponse(helperRequest, 'package', dataDir);
  assert.equal(download.status, 200);
  assert.equal(await download.text(), 'helper archive fixture');

  for (const dir of [path.join(runtimeDir, 'kit'), kitDir]) {
    fs.appendFileSync(path.join(dir, 'demos-linux-helper.tar.gz'), 'x');
  }
  await prepareKit({ runtimeDir, dataDir });
  assert.equal(fs.existsSync(path.join(kitDir, 'manifest-helper.json')), false);
  assert.equal(kitResponse(helperRequest, 'package', dataDir).status, 404);
});

test('hashFileAsync matches hashFile on a multi-MB file', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'demos-hash-')), 'big.bin');
  fs.writeFileSync(f, Buffer.alloc(5 * 1024 * 1024, 3));
  assert.deepEqual(await rm.hashFileAsync(f), rm.hashFile(f));
});

test('stageKit copies the verified kit and refuses a tampered package', async () => {
  const f = fixture();
  const out = path.join(f.dir, 'kit');
  await bundleInto(f, out, { windows: f.win, apk: f.apk });
  const target = path.join(f.dir, 'runtime');
  const logs = [];
  stageKit({ target, kitDir: out, publicDir: f.pub, keysDir: f.keyDir, includeDevKeys: true, log: (s) => logs.push(s) });
  for (const n of ['demos-windows-setup.exe', 'demos-android.apk', 'manifest.json', 'NOTICE.txt']) {
    assert.ok(fs.existsSync(path.join(target, 'kit', n)), n);
  }
  assert.ok(fs.existsSync(path.join(target, 'release-keys', 'dev-release.pub')));
  assert.match(logs.join('\n'), /release key pending \(M9\)/);
  fs.appendFileSync(path.join(out, 'demos-android.apk'), 'x');
  assert.throws(() => stageKit({ target, kitDir: out, publicDir: f.pub, keysDir: f.keyDir, includeDevKeys: true, log: () => {} }), /size-mismatch/);
});

test('stageKit without a kit dir stages notices only', () => {
  const f = fixture();
  const target = path.join(f.dir, 'runtime');
  const r = stageKit({ target, publicDir: f.pub, keysDir: f.keyDir, includeDevKeys: true, log: () => {} });
  assert.deepEqual(r.packages, []);
  assert.deepEqual(fs.readdirSync(path.join(target, 'kit')), ['NOTICE.txt']);
});

test('prepareKit adopts an adjacent APK and serves only manifest-matching files', async () => {
  const f = fixture();
  // Manifest covers both, but only the installer is bundled; the APK sits beside the install.
  const out = path.join(f.dir, 'kit');
  await bundleInto(f, out, { windows: f.win, apk: f.apk });
  const install = path.join(f.dir, 'install');
  const runtime = path.join(install, 'runtime');
  stageKit({ target: runtime, kitDir: out, publicDir: f.pub, keysDir: f.keyDir, includeDevKeys: true, log: () => {} });
  fs.rmSync(path.join(runtime, 'kit', 'demos-android.apk'));
  fs.mkdirSync(path.join(install, 'kit-adopt'));
  fs.copyFileSync(f.apk, path.join(install, 'kit-adopt', 'demos-android-0.1.0.apk'));
  const data = path.join(f.dir, 'data');
  const s = await prepareKit({ runtimeDir: runtime, dataDir: data });
  const byPlat = Object.fromEntries(s.packages.map((p) => [p.platform, p]));
  assert.equal(byPlat['windows-x64'].servable, true);
  assert.equal(byPlat['android-apk'].servable, true);
  assert.match(byPlat['android-apk'].adoptedFrom, /kit-adopt/);
  assert.equal(byPlat['android-apk'].signer, 'development');
  assert.match(s.notice, /M9/);
  assert.ok(fs.existsSync(path.join(data, 'kit', 'kit-status.json')));
  // Every status names this version's source and license (AGPL 6(e), 13).
  assert.equal(s.source.license, 'AGPL-3.0-or-later');
  assert.equal(s.source.url, require('./source-info.cjs').sourceUrl(s.version));
  assert.match(s.source.url, /^https:\/\//);

  // A tampered adjacent APK is held but never servable.
  const data2 = path.join(f.dir, 'data2');
  fs.writeFileSync(path.join(install, 'kit-adopt', 'demos-android-0.1.0.apk'), Buffer.alloc(2000, 1));
  const s2 = await prepareKit({ runtimeDir: runtime, dataDir: data2 });
  const apk2 = s2.packages.find((p) => p.platform === 'android-apk');
  assert.equal(apk2.servable, false);
  assert.ok(fs.existsSync(path.join(data2, 'kit', 'demos-android.apk')));
});

test('a self-copied installer is servable only with an adjacent final manifest, and the newer version wins', async () => {
  const f = fixture();
  const out = path.join(f.dir, 'kit');
  await bundleInto(f, out, { windows: f.win, apk: f.apk }); // W0 0.1.0
  const install = path.join(f.dir, 'install');
  const runtime = path.join(install, 'runtime');
  stageKit({ target: runtime, kitDir: out, publicDir: f.pub, keysDir: f.keyDir, includeDevKeys: true, log: () => {} });
  const adopt = path.join(install, 'kit-adopt');
  fs.mkdirSync(adopt);
  const w1 = Buffer.alloc(3500, 2);
  fs.writeFileSync(path.join(adopt, 'demos-windows-setup.exe'), w1);
  const data = path.join(f.dir, 'data');
  let s = await prepareKit({ runtimeDir: runtime, dataDir: data });
  assert.equal(s.packages.find((p) => p.platform === 'windows-x64').version, '0.1.0');
  // Final manifest (built after the installer) lists W1 at 0.2.0.
  const finalDir = path.join(f.dir, 'final');
  fs.mkdirSync(finalDir);
  fs.writeFileSync(path.join(finalDir, 'w1.exe'), w1);
  await bundleInto(f, finalDir, { windows: path.join(finalDir, 'w1.exe'), windowsVersion: '0.2.0', releaseId: 'final-2' });
  fs.copyFileSync(path.join(finalDir, 'manifest.json'), path.join(adopt, 'demos-manifest.json'));
  s = await prepareKit({ runtimeDir: runtime, dataDir: data });
  const win = s.packages.find((p) => p.platform === 'windows-x64');
  assert.equal(win.servable, true);
  assert.equal(win.version, '0.2.0');
  assert.equal(win.releaseId, 'final-2');
  assert.equal(rm.hashFile(path.join(data, 'kit', 'demos-windows-setup.exe')).size, 3500);
});

test('prepareKit serves nothing when the signer is not trusted', async () => {
  const f = fixture();
  const out = path.join(f.dir, 'kit');
  await bundleInto(f, out, { windows: f.win });
  const runtime = path.join(f.dir, 'install', 'runtime');
  stageKit({ target: runtime, kitDir: out, publicDir: f.pub, keysDir: f.keyDir, includeDevKeys: true, log: () => {} });
  fs.writeFileSync(path.join(runtime, 'release-keys', 'dev-release.pub'), `${rm.generateKeyPair().publicKey}\n`);
  const s = await prepareKit({ runtimeDir: runtime, dataDir: path.join(f.dir, 'data') });
  assert.equal(s.packages.every((p) => !p.servable), true);
  assert.equal(s.manifests[0].reason, 'untrusted-key');
});

test('release builds stage only release keys: a dev-signed kit is refused unless explicitly allowed (SECURITY.md)', async () => {
  const f = fixture();
  fs.writeFileSync(path.join(f.keyDir, 'release.pub'), `# release\n${rm.generateKeyPair().publicKey}\n`);
  const out = path.join(f.dir, 'kit');
  await bundleInto(f, out, { windows: f.win, apk: f.apk });
  const target = path.join(f.dir, 'runtime');
  assert.throws(() => stageKit({ target, kitDir: out, publicDir: f.pub, keysDir: f.keyDir, log: () => {} }), /untrusted-key/);
  stageKit({ target, publicDir: f.pub, keysDir: f.keyDir, log: () => {} });
  assert.deepEqual(fs.readdirSync(path.join(target, 'release-keys')), ['release.pub']);
  stageKit({ target, kitDir: out, publicDir: f.pub, keysDir: f.keyDir, includeDevKeys: true, log: () => {} });
  assert.deepEqual(fs.readdirSync(path.join(target, 'release-keys')).sort(), ['dev-release.pub', 'release.pub']);
});

test('the desktop accepts the dev key only outside a production server or with DEMOS_ACCEPT_DEV_KITS=1', () => {
  const { acceptDevKits } = require('./kit-fetch.cjs');
  assert.equal(acceptDevKits({ NODE_ENV: 'production' }), false);
  assert.equal(acceptDevKits({ NODE_ENV: 'production', DEMOS_ACCEPT_DEV_KITS: '1' }), true);
  assert.equal(acceptDevKits({ NODE_ENV: 'development' }), true);
});

test('an installed release never trusts a stale development key left in release-keys', () => {
  const { loadTrustedKeys } = require('./kit.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demos-keys-'));
  try {
    const rel = rm.generateKeyPair(); const dev = rm.generateKeyPair();
    fs.writeFileSync(path.join(dir, 'release.pub'), `# release\n${rel.publicKey}\n`);
    fs.writeFileSync(path.join(dir, 'dev-release.pub'), `# dev (left by 0.1.6)\n${dev.publicKey}\n`);
    assert.deepEqual(loadTrustedKeys(dir, { includeDev: false }).map((k) => k.publicKey), [rel.publicKey]);
    assert.equal(loadTrustedKeys(dir, { includeDev: true }).length, 2);
    const saved = { ...process.env };
    try {
      process.env.NODE_ENV = 'production'; delete process.env.DEMOS_ACCEPT_DEV_KITS;
      assert.deepEqual(loadTrustedKeys(dir).map((k) => k.kind), ['release']);
    } finally { process.env.NODE_ENV = saved.NODE_ENV; if (saved.DEMOS_ACCEPT_DEV_KITS !== undefined) process.env.DEMOS_ACCEPT_DEV_KITS = saved.DEMOS_ACCEPT_DEV_KITS; else delete process.env.DEMOS_ACCEPT_DEV_KITS; if (saved.NODE_ENV === undefined) delete process.env.NODE_ENV; }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
