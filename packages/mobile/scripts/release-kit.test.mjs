// node --test for the APK-side kit staging script: --release-id /
// --built-at pass-through and the signer notice against the same key
// sources the desktop uses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { stage, signerNotice } from './release-kit.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP = path.resolve(HERE, '../../../demos/app/desktop');
const SHARED = path.resolve(HERE, '../../../demos/app/scripts/release-kit.mjs');
const rm = createRequire(import.meta.url)(path.join(DESKTOP, 'release-manifest.cjs'));

function sharedVerify(manifestFile, filesDir, trustedPubs = []) {
  return spawnSync(process.execPath,
    [SHARED, 'verify', '--manifest', manifestFile, '--files', filesDir, ...trustedPubs.flatMap((p) => ['--trusted', p])],
    { encoding: 'utf8' });
}

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apk-kit-'));
  const kp = rm.generateKeyPair();
  fs.writeFileSync(path.join(dir, 'dev.key'), JSON.stringify({ alg: 'ed25519', ...kp }));
  const win = path.join(dir, 'setup.exe');
  fs.writeFileSync(win, Buffer.alloc(3000, 7));
  return { dir, kp, win };
}

test('stage passes --release-id and --built-at through to the manifest', async () => {
  const f = fixture();
  const out = path.join(f.dir, 'kit');
  const m = await stage({
    windows: f.win, keyFile: path.join(f.dir, 'dev.key'), out,
    releaseId: 'release-42', builtAt: '2026-03-10T00:00:00Z',
  });
  assert.equal(m.releaseId, 'release-42');
  assert.equal(m.builtAt, '2026-03-10T00:00:00Z');
  const onDisk = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'));
  assert.equal(onDisk.releaseId, 'release-42');
});

test('stages the verified helper with the Windows installer in Android assets', async t => {
  const f = fixture();
  t.after(() => fs.rmSync(f.dir, { recursive: true, force: true }));
  const out = path.join(f.dir, 'kit');
  const helper = path.join(f.dir, 'helper.tar.gz');
  fs.writeFileSync(helper, 'helper archive fixture');
  const assets = path.join(f.dir, 'android/app/src/main/assets/kit');
  fs.mkdirSync(path.dirname(assets), { recursive: true });
  const manifest = await stage({
    windows: f.win, helper, helperVersion: '0.2.0', keyFile: path.join(f.dir, 'dev.key'),
    out, androidAssets: true, mobileRoot: f.dir,
  });
  assert.deepEqual(manifest.packages.map(p => p.platform), ['windows-x64', 'linux-helper']);
  const entry = manifest.packages[1];
  assert.equal(entry.version, '0.2.0');
  assert.equal(rm.verifyPackageFile(entry, path.join(assets, 'demos-linux-helper.tar.gz')).ok, true);
  assert.equal(fs.existsSync(path.join(assets, 'demos-android.apk')), false);
  const read = (name) => JSON.parse(fs.readFileSync(path.join(assets, name), 'utf8'));
  assert.deepEqual(read('manifest.json').packages.map(p => p.platform), ['windows-x64']);
  assert.deepEqual(read('manifest-full.json'), manifest);
});

test('signerNotice: development / release / unknown', async () => {
  const f = fixture();
  const m = await stage({ windows: f.win, keyFile: path.join(f.dir, 'dev.key'), out: path.join(f.dir, 'kit') });
  assert.equal(signerNotice(m.signature.publicKey), 'Unknown key');
  const devPub = rm.readPublicKeyFile(path.join(DESKTOP, 'dev-release.pub'));
  assert.equal(signerNotice(devPub), 'Development signature (LAN kits only)');
  assert.equal(signerNotice(rm.RELEASE_PUBLIC_KEYS[0]), `Release signature (permanent key ${rm.RELEASE_PUBLIC_KEYS[0].slice(0, 12)}…)`);
});

test('shared verify CLI reports the signer class (never the stale M9 line)', async () => {
  const f = fixture();
  const { bundle } = await import(pathToFileURL(SHARED).href);
  const out = path.join(f.dir, 'kit');
  bundle({ windows: f.win, keyFile: path.join(f.dir, 'dev.key'), out });
  const manifest = path.join(out, 'manifest.json');

  // Unknown signer, nothing trusted: signature verifies but the key is
  // neither release nor development → Unknown key, exit 1.
  const unknown = sharedVerify(manifest, out);
  assert.equal(unknown.status, 1, unknown.stderr);
  assert.match(unknown.stdout, /Unknown key/);
  assert.doesNotMatch(`${unknown.stdout}${unknown.stderr}`, /pending \(M9\)/);

  // The same key passed via --trusted is an out-of-band assertion: report
  // it as unknown-but-trusted, exit 0 — never mislabel it.
  const pubFile = path.join(f.dir, 'gen.pub');
  fs.writeFileSync(pubFile, `${f.kp.publicKey}\n`);
  const trusted = sharedVerify(manifest, out, [pubFile]);
  assert.equal(trusted.status, 0, trusted.stderr);
  assert.match(trusted.stdout, /Unknown key \(explicitly trusted by --trusted\)/);
});

test('shared verify CLI labels a development-signed kit (when dev key present)', async (t) => {
  const devKeyFile = path.join(DESKTOP, 'dev-release.key');
  if (!fs.existsSync(devKeyFile)) return t.skip('dev-release.key is git-ignored');
  const f = fixture();
  const { bundle } = await import(pathToFileURL(SHARED).href);
  const out = path.join(f.dir, 'kit-dev');
  bundle({ windows: f.win, keyFile: devKeyFile, out });
  const r = sharedVerify(path.join(out, 'manifest.json'), out, [path.join(DESKTOP, 'dev-release.pub')]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Development signature \(LAN kits only\)/);
});
