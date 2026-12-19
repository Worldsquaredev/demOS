const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fork } = require('node:child_process');
const { createServer } = require('node:http');
const { setTimeout: delay } = require('node:timers/promises');

function loadModules() {
  require('ts-node').register({ transpileOnly: true, compilerOptions: {
    module: 'commonjs', moduleResolution: 'node', esModuleInterop: true,
  } });
  require('tsconfig-paths').register({ baseUrl: path.join(__dirname, '..'), paths: { '@/*': ['./*'] } });
  return {
    core: require('../lib/hybrid-storage.ts').default,
    keystore: require('../lib/device/keystore.ts'),
    discovery: require('../../lib/core/records/lab-discovery.ts'),
    sync: require('../api/storage/sync/route.ts').GET,
  };
}

if (process.argv.includes('--worker')) {
  (async () => {
    const { core, keystore } = loadModules();
    assert.equal((await keystore.status()).hasAccount, false);
    assert.equal(fs.existsSync(path.join(process.env.DEMOS_DATA_DIR, 'peers.json')), false);
    assert.equal((await core.query('remote-proof')).length, 0);
    const until = Date.now() + 20_000;
    while ((await core.getStatus()).sync.connectivity !== 'locked' && Date.now() < until) await delay(50);
    assert.equal((await core.getStatus()).sync.connectivity, 'locked');
    process.send({ locked: true });
    await keystore.createLocalAccount({ displayName: 'cold-start-client', deviceLabel: 'proof', pin: 'synthetic-proof' });
    const expected = process.argv.includes('--connected') ? 'connected' : 'unreachable-or-rejected';
    while (Date.now() < until) {
      const { sync } = await core.getStatus();
      if (sync.connectivity === expected) {
        const records = await core.query('remote-proof');
        if (expected === 'connected') {
          assert.equal(records.length, 1);
          assert.equal(await core.verifyData(records[0]), true);
          assert.ok(sync.lastSync);
        } else {
          assert.equal(records.length, 0);
          assert.equal(sync.peer, null);
          assert.equal(sync.lastSync, null);
        }
        assert.equal(fs.existsSync(path.join(process.env.DEMOS_DATA_DIR, 'peers.json')), false);
        await new Promise(resolve => process.send({ sync, cid: records[0]?.cid }, resolve));
        return;
      }
      await delay(50);
    }
    assert.fail(JSON.stringify((await core.getStatus()).sync));
  })().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
} else {
  test('desktop startup: no known peer, unavailable website and an independent lab discovery route', { timeout: 90000 }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demos-discovery-proof-'));
    const services = [];
    const events = [];
    let mode = 'unavailable';
    async function listen(handler) {
      const server = createServer((req, res) => Promise.resolve(handler(req, res)).catch(error => {
        events.push(error.message);
        res.writeHead(500).end();
      }));
      services.push(server);
      await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
      return `http://127.0.0.1:${server.address().port}`;
    }
    try {
      for (const name of ['DEMOS_PEER_URL', 'DEMOS_BOOTSTRAP_PEERS', 'NEXT_PUBLIC_DEMOS_STARTER_PEERS',
        'DEMOS_LAB_DISCOVERY_SERVICES', 'DEMOS_PEER_ALLOWLIST', 'DEMOS_TRUSTED_PEERS']) delete process.env[name];
      Object.assign(process.env, {
        DEMOS_DATA_DIR: path.join(dir, 'peer'), DEMOS_LAN_DISCOVERY: '0',
        DEMOS_OPEN_PEER_SYNC: '1', DEMOS_LAB_DISCOVERY_RESPONDER: '1',
      });
      const { core, keystore, discovery, sync } = loadModules();
      const { generatePrivateKey, privateKeyToAccount } = require('viem/accounts');
      await keystore.createLocalAccount({ displayName: 'synthetic-peer', deviceLabel: 'proof', pin: 'synthetic-proof' });
      const accountId = (await keystore.status()).accountId;
      const record = await core.store({ type: 'remote-proof', id: 'unknown-peer', authorId: accountId, value: 'synthetic' });
      const identity = core.nodeRelayIdentity();
      const remote = await listen(async (req, res) => {
        assert.equal(req.method, 'GET');
        assert.equal(new URL(req.url, 'http://localhost').pathname, '/api/storage/sync');
        const response = await sync(new Request(new URL(req.url, `http://${req.headers.host}`), { headers: req.headers }));
        events.push(`sync:${response.status}`);
        res.writeHead(response.status).end(await response.text());
      });
      assert.equal((await fetch(`${remote}/api/storage/sync?labDiscoveryChallenge=${'0'.repeat(32)}`)).status, 401);
      const down = await listen((_req, res) => { events.push('unavailable entry'); res.writeHead(503).end(); });
      const other = await listen(async (req, res) => {
        events.push('discovery lookup');
        assert.equal(req.method, 'GET');
        assert.equal(req.url, discovery.DISCOVERY_PATH);
        assert.equal(req.headers.authorization, undefined);
        assert.equal(req.headers['x-demos-node-did'], undefined);
        if (mode === 'unavailable') { res.writeHead(503).end(); return; }
        const signer = privateKeyToAccount(mode === 'wrong-identity' ? generatePrivateKey() : identity.privateKey);
        const contact = { origin: remote, did: `did:ethr:${signer.address.toLowerCase()}`, expires: Date.now() + 30_000 };
        const signature = await signer.signMessage({ message: discovery.discoveryAnnouncementMessage(contact) });
        res.end(JSON.stringify([{ ...contact, signature }]));
      });
      const run = (name, connected = false) => new Promise((resolve, reject) => {
        events.length = 0;
        const child = fork(__filename, connected ? ['--worker', '--connected'] : ['--worker'], {
          env: {
            HOME: os.homedir(), PATH: process.env.PATH, DEMOS_DATA_DIR: path.join(dir, name),
            DEMOS_LAN_DISCOVERY: '0', DEMOS_OPEN_PEER_SYNC: '1', DEMOS_SHARE_MOD: '1',
            DEMOS_LAB_DISCOVERY_SERVICES: `${down},${other}`,
          },
          stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
        });
        let result, logs = '', locked = false;
        child.stdout.on('data', chunk => { logs += chunk; });
        child.stderr.on('data', chunk => { logs += chunk; });
        child.on('message', msg => {
          if (msg.locked) locked = events.length === 0;
          else result = msg;
        });
        child.on('error', reject);
        child.on('exit', code => code === 0 && locked && result ? resolve(result) : reject(new Error(logs)));
      });
      await run('no-route');
      assert.ok(events.includes('unavailable entry') && events.includes('discovery lookup'));
      assert.ok(!events.some(entry => entry.startsWith('sync:')));
      mode = 'wrong-identity';
      await run('wrong-responder');
      assert.ok(events.includes('sync:200'));
      mode = 'valid';
      const receipt = await run('good-route', true);
      assert.equal(receipt.sync.peer, remote);
      assert.equal(receipt.cid, record.cid);
      assert.ok(events.includes('unavailable entry') && events.includes('discovery lookup') && events.includes('sync:200'));
    } finally {
      await Promise.all(services.map(server => new Promise(resolve => server.close(resolve))));
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}
