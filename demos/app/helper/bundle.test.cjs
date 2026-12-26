const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const { randomInt } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { generatePrivateKey, privateKeyToAccount } = require('viem/accounts');
const { bundle } = require('./bundle.cjs');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demos-helper-archive-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('helper bundling fails without authentic Node runtime archives', t => {
  const nodeDir = tempDir(t);
  const out = path.join(nodeDir, 'demos-linux-helper.tar.gz');
  assert.throws(() => bundle({ nodeDir, out }), { code: 'ENOENT' });
  fs.writeFileSync(path.join(nodeDir, 'node-v24.22.2-linux-x64.tar.xz'), 'not an official runtime');
  assert.throws(() => bundle({ nodeDir, out }), /runtime checksum does not match/);
  assert.equal(fs.existsSync(out), false);
});

const archive = process.env.DEMOS_HELPER_TEST_BUNDLE;
test('extracted Linux helper starts offline and answers authenticated sync', {
  skip: !archive || process.platform !== 'linux' ? 'requires a Linux host and DEMOS_HELPER_TEST_BUNDLE' : false,
  timeout: 120_000,
}, async t => {
  const dir = tempDir(t);
  execFileSync('tar', ['-xzf', path.resolve(archive), '-C', dir]);
  const root = path.join(dir, 'demos-linux-helper');
  assert.equal(fs.existsSync(path.join(root, 'node_modules')), false);
  for (const arch of ['linux-x64', 'linux-arm64']) {
    assert.ok(fs.statSync(path.join(root, 'node', arch, 'bin/node')).mode & 0o111);
  }
  const port = randomInt(49152, 65536);
  const origin = `http://127.0.0.1:${port}`;
  const child = spawn('/bin/sh', ['run-helper.sh', '--data-dir', path.join(dir, 'data'),
    '--bind-host', '127.0.0.1', '--port', String(port)], {
    cwd: root,
    env: {
      PATH: '/bin:/usr/bin',
      DEMOS_LAN_DISCOVERY: '0',
      DEMOS_TOR_BIN: 'none',
      NEXT_PUBLIC_DEMOS_STARTER_PEERS: '',
      NEXT_PUBLIC_DEMOS_RENDEZVOUS_NODES: '',
    },
  });
  const exited = once(child, 'exit');
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
    await exited;
  });
  await new Promise((resolve, reject) => {
    let output = '';
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', data => {
        output += data;
        if (output.includes('[helper] Listening on')) resolve();
      });
    }
    exited.then(([code]) => reject(new Error(`Helper exited ${code}: ${output}`)), reject);
  });
  const fetchPath = (route, init) => fetch(origin + route, { ...init, signal: AbortSignal.timeout(5_000) });
  const health = await fetchPath('/health');
  assert.equal(health.status, 200);
  const info = await health.json();
  assert.equal(info.mode, 'helper');
  assert.equal(info.hasAccount, false);
  assert.equal(info.sync.connectivity, 'not-configured');
  const route = '/api/storage/sync';
  assert.equal((await fetchPath(route)).status, 401);
  const account = privateKeyToAccount(generatePrivateKey());
  const did = `did:ethr:${account.address.toLowerCase()}`;
  const ts = Date.now();
  const signature = await account.signMessage({ message: `demos-peer-auth:${did}:${ts}:${origin}${route}` });
  const sync = await fetchPath(route, { headers: {
    'x-demos-node-did': did, 'x-demos-node-timestamp': String(ts), 'x-demos-node-signature': signature,
  } });
  assert.equal(sync.status, 200);
  assert.deepEqual((await sync.json()).data, []);
});
