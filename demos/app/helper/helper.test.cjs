const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { generatePrivateKey, privateKeyToAccount } = require('viem/accounts');
const { DEFAULT_PORT, DEFAULT_BIND_HOST, loadHelperConfig, parseArgs } = require('./config.cjs');
const { startHelper } = require('./server.cjs');

function dataDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demos-helper-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('config defaults and precedence: CLI > environment > file', t => {
  const dir = dataDir(t);
  const env = { DEMOS_DATA_DIR: dir };
  assert.deepEqual(loadHelperConfig({ env }), {
    dataDir: dir, port: DEFAULT_PORT, bindHost: DEFAULT_BIND_HOST, publicOrigin: '',
    rendezvousEnabled: true, lanDiscovery: true, rateLimitMax: 120,
  });
  const settings = {
    port: 44000, bindHost: '127.0.0.1', publicOrigin: 'https://file.example/',
    rendezvousEnabled: false, lanDiscovery: false, rateLimitMax: 15,
  };
  fs.writeFileSync(path.join(dir, 'helper.json'), JSON.stringify(settings));
  assert.deepEqual(loadHelperConfig({ env }), { ...settings, dataDir: dir, publicOrigin: 'https://file.example' });
  Object.assign(env, { DEMOS_HELPER_PORT: '44001', DEMOS_RENDEZVOUS_NODE: '1', DEMOS_LAN_DISCOVERY: '0', DEMOS_LAN_RATE_MAX: '20' });
  assert.deepEqual(loadHelperConfig({ env }), {
    ...settings, dataDir: dir, port: 44001, publicOrigin: 'https://file.example',
    rendezvousEnabled: true, rateLimitMax: 20,
  });
  const argv = ['--data-dir', path.relative(process.cwd(), dir), '--port', '44002', '--bind-host', '::1',
    '--public-origin', 'http://cli.example:44002', '--no-rendezvous', '--lan-discovery', '--rate-limit', '25'];
  assert.deepEqual(loadHelperConfig({ argv, env }), {
    dataDir: dir, port: 44002, bindHost: '::1', publicOrigin: 'http://cli.example:44002',
    rendezvousEnabled: false, lanDiscovery: true, rateLimitMax: 25,
  });
  assert.deepEqual(parseArgs(['--help', '--version']), { help: true, version: true });
});

test('config rejects invalid or missing settings and gates ephemeral ports', t => {
  const dir = dataDir(t);
  const load = (...argv) => loadHelperConfig({ argv, env: { DEMOS_DATA_DIR: dir } });
  assert.throws(() => loadHelperConfig({ env: {} }), /data directory is required/);
  assert.throws(() => loadHelperConfig({ env: { DEMOS_DATA_DIR: '.data' } }), /must be absolute/);
  assert.throws(() => load('--data-dir', ''), /data directory is required/);
  assert.throws(() => load('--port', '--help'), /Missing value/);
  assert.throws(() => load('--unknown'), /Unknown option/);
  for (const port of ['0', '1023', '43179', '43180', '43181', '43182', '43183', '65536', '44000.5']) {
    assert.throws(() => load('--port', port), /Port must/);
  }
  assert.equal(loadHelperConfig({ argv: ['--port', '0'], env: { DEMOS_DATA_DIR: dir }, allowEphemeralPort: true }).port, 0);
  for (const origin of ['ftp://example.org', 'https://u@example.org', 'https://example.org/a', 'https://example.org/?', 'https://example.org/#']) {
    assert.throws(() => load('--public-origin', origin), /Public origin must/);
  }
  assert.throws(() => load('--rate-limit', '0'), /positive integer/);
  fs.writeFileSync(path.join(dir, 'helper.json'), 'null');
  assert.throws(() => load(), /JSON object/);
});

function transmit(url, options, chunks = []) {
  return new Promise((resolve, reject) => {
    const request = http.request(url, options, response => {
      response.resume();
      response.on('end', () => resolve(response.statusCode));
    });
    request.on('connect', (response, socket) => {
      socket.destroy();
      resolve(response.statusCode);
    });
    request.on('error', reject);
    for (const chunk of chunks) request.write(chunk);
    request.end();
  });
}

function requestWithHost(url, { body, ...options }) {
  return new Promise((resolve, reject) => {
    const request = http.request(url, options, async response => {
      try {
        const chunks = [];
        for await (const chunk of response) chunks.push(chunk);
        resolve(new Response(Buffer.concat(chunks), { status: response.statusCode, headers: response.headers }));
      } catch (error) {
        reject(error);
      }
    });
    request.on('error', reject);
    request.end(body);
  });
}

test('account-free helper serves the real routes on loopback and keeps its DID after restart', async t => {
  for (const name of Object.keys(process.env)) {
    if (/^(DEMOS_|NEXT_PUBLIC_DEMOS_)/.test(name)) delete process.env[name];
  }
  Object.assign(process.env, {
    DEMOS_TOR_BIN: 'none', DEMOS_LAB_DHT: '1',
    NEXT_PUBLIC_DEMOS_STARTER_PEERS: '', NEXT_PUBLIC_DEMOS_RENDEZVOUS_NODES: '',
  });
  const config = loadHelperConfig({
    argv: ['--data-dir', dataDir(t), '--bind-host', '127.0.0.1', '--port', '0', '--no-lan-discovery',
      '--public-origin', 'https://helper.example.test', '--rate-limit', '40'],
    allowEphemeralPort: true,
  });
  const helper = await startHelper(config);
  t.after(() => helper.close());
  const origin = `http://127.0.0.1:${helper.port}`;
  const request = (route, init) => fetch(origin + route, init);
  assert.equal(helper.address, '127.0.0.1');
  assert.ok(helper.port < 43179 || helper.port > 43183);
  assert.equal(helper.hasAccount, false);
  assert.equal(helper.server.maxConnections, 256);
  const health = await (await request('/health')).json();
  assert.deepEqual({ ...health, uptimeSec: undefined, sync: undefined }, {
    ok: true, mode: 'helper', did: helper.did, hasAccount: false, rendezvous: true, uptimeSec: undefined, sync: undefined,
  });
  assert.ok(Number.isInteger(health.uptimeSec) && health.uptimeSec >= 0);
  assert.equal(health.sync.connectivity, 'not-configured');
  const key = await (await request('/api/relay/key')).json();
  assert.equal(key.did, helper.did);
  assert.match(key.publicKey, /^0[23][0-9a-f]{64}$/i);
  assert.deepEqual(await (await request('/api/rendezvous')).json(), []);
  const { challenge } = await (await request('/api/rendezvous?register=1')).json();
  assert.match(challenge, /^[0-9a-f]{32}$/);
  assert.equal((await request('/api/rendezvous', { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await request('/api/storage/sync')).status, 401);

  process.env.NODE_PATH = [path.join(__dirname, '../node_modules'), process.env.NODE_PATH].filter(Boolean).join(path.delimiter);
  Module._initPaths();
  require('ts-node').register({ transpileOnly: true, compilerOptions: {
    module: 'commonjs', moduleResolution: 'node', esModuleInterop: true, target: 'es2020',
  } });
  const { CryptoUtilsViem } = require('../../lib/hybrid/crypto.ts');
  const { signNodeRecord, signResponse, RESPONSE_CHALLENGE_HEADER, RESPONSE_DID_HEADER, RESPONSE_PROOF_HEADER,
    verifyResponse } = require('../../lib/core/records/dht.ts');
  const { PEER_AUTH_MESSAGE } = require('../../lib/core/records/peer-auth.ts');
  const { RENDEZVOUS_LEASE_MS } = require('../../lib/core/records/rendezvous.ts');
  const { buildOnion } = require('../../lib/core/relay/onion.ts');
  const privateKey = generatePrivateKey();
  const peer = privateKeyToAccount(privateKey);
  const did = `did:ethr:${peer.address.toLowerCase()}`;
  async function authenticated(route, method = 'GET', body) {
    const ts = Date.now();
    const target = new URL(route, config.publicOrigin);
    const signature = await peer.signMessage({ message: PEER_AUTH_MESSAGE(did, ts, target.href) });
    return requestWithHost(origin + route, { method, body, headers: {
      host: target.host, 'x-demos-node-did': did, 'x-demos-node-timestamp': String(ts), 'x-demos-node-signature': signature,
    } });
  }
  const page = await authenticated('/api/storage/sync');
  assert.equal(page.status, 200);
  assert.deepEqual((await page.json()).data, []);
  assert.equal((await authenticated('/api/storage/sync', 'POST', '[]')).status, 400);
  const record = await CryptoUtilsViem.createSignedObject({ type: 'remote-proof', id: 'Synthetic-helper-test', authorId: did },
    privateKey, peer.address);
  const pushed = await authenticated('/api/storage/sync', 'POST', JSON.stringify([record]));
  assert.equal(pushed.status, 200);
  assert.deepEqual((await pushed.json()).cids, [record.cid]);
  assert.equal((await authenticated('/api/storage/peers')).status, 200);
  const dhtPath = `/api/storage/dht?target=${encodeURIComponent(did)}&challenge=${challenge}`;
  const dht = await authenticated(dhtPath);
  assert.equal(dht.status, 200);
  assert.equal(dht.headers.get(RESPONSE_DID_HEADER), helper.did);
  assert.equal(await verifyResponse(helper.did, config.publicOrigin + dhtPath, challenge, await dht.text(),
    dht.headers.get(RESPONSE_PROOF_HEADER)), true);
  const contact = await signNodeRecord(privateKey, 'https://peer.example.test', Date.now(), RENDEZVOUS_LEASE_MS);
  const lease = JSON.stringify(contact);
  const { challenge: leaseChallenge } = await (await request('/api/rendezvous?register=1')).json();
  const { did: leaseDid, proof } = await signResponse(privateKey, config.publicOrigin + '/api/rendezvous', leaseChallenge, lease);
  const registration = await requestWithHost(origin + '/api/rendezvous', { method: 'POST', body: lease, headers: {
    host: new URL(config.publicOrigin).host, [RESPONSE_CHALLENGE_HEADER]: leaseChallenge,
    [RESPONSE_DID_HEADER]: leaseDid, [RESPONSE_PROOF_HEADER]: proof,
  } });
  assert.equal(registration.status, 201);
  assert.deepEqual(await (await request('/api/rendezvous')).json(), [contact]);
  assert.equal((await authenticated('/api/relay/onion', 'POST', 'not-json')).status, 400);
  const onion = buildOnion(record, [{ ...key, origin: config.publicOrigin }]);
  const queued = await authenticated('/api/relay/onion', 'POST', JSON.stringify(onion));
  assert.equal(queued.status, 200);
  assert.equal((await queued.json()).queued, true);

  for (const [route, method] of [['/login', 'GET'], ['/api/device/account', 'POST'], ['/health', 'HEAD'], ['/api/relay/key/', 'GET']]) {
    const response = await request(route, { method });
    assert.equal(response.status, 404);
    if (method !== 'HEAD') assert.deepEqual(await response.json(), { error: 'not-found' });
  }
  assert.equal(await transmit(origin, { method: 'CONNECT', path: 'example.org:443' }), 404);
  assert.equal((await request('/api/rendezvous', { method: 'POST', body: 'x'.repeat(2049) })).status, 413);
  assert.equal(await transmit(origin + '/api/relay/onion', {
    method: 'POST', headers: { 'transfer-encoding': 'chunked' },
  }, ['x'.repeat(64 * 1024), 'x']), 413);
  await helper.close();
  await helper.close();
  assert.equal(helper.server.listening, false);

  const restarted = await startHelper({ ...config, rendezvousEnabled: false, rateLimitMax: 1 });
  t.after(() => restarted.close());
  assert.equal(restarted.did, helper.did);
  assert.equal(restarted.hasAccount, false);
  const restartedOrigin = `http://127.0.0.1:${restarted.port}`;
  assert.equal((await fetch(restartedOrigin + '/api/rendezvous')).status, 404);
  assert.equal((await fetch(restartedOrigin + '/api/rendezvous', { method: 'POST', body: '{}' })).status, 404);
  assert.equal((await fetch(restartedOrigin + '/health')).status, 200);
  assert.equal((await fetch(restartedOrigin + '/health')).status, 429);
  assert.equal((await fetch(restartedOrigin + '/health', { headers: { 'x-forwarded-for': '192.0.2.1' } })).status, 200);
  const persisted = await requestWithHost(restartedOrigin + '/api/storage/sync', { headers: {
    host: new URL(config.publicOrigin).host,
    'x-demos-node-did': did,
    'x-demos-node-timestamp': String((record.timestamp)),
    'x-demos-node-signature': await peer.signMessage({
      message: PEER_AUTH_MESSAGE(did, record.timestamp, config.publicOrigin + '/api/storage/sync'),
    }),
    'x-forwarded-for': '192.0.2.2',
  } });
  assert.equal(persisted.status, 200);
  assert.deepEqual((await persisted.json()).data.map(item => item.cid), [record.cid]);

  // An invalid Host is refused after rate limiting, without reaching the core.
  const agent = new http.Agent({ keepAlive: true, maxSockets: 8 });
  t.after(() => agent.destroy());
  const probe = async client => (await requestWithHost(restartedOrigin + '/health', {
    agent, headers: { host: 'a@b', 'x-forwarded-for': client },
  })).status;
  assert.equal(await probe('first'), 400);
  assert.equal(await probe('first'), 429);
  for (let i = 0; i < 4096; i++) await probe(`client-${i}`);
  assert.equal(await probe('first'), 400);
  await restarted.close();
});
