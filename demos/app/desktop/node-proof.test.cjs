const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const http = require('node:http');
const { setTimeout: delay } = require('node:timers/promises');

const PIN = 'proof-pin';

async function waitFor(check, deadline) {
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await delay(100);
  }
}

function loadModules() {
  require('ts-node').register({ transpileOnly: true, compilerOptions: { module: 'commonjs', moduleResolution: 'node', esModuleInterop: true } });
  return {
    core: require('../lib/hybrid-storage.ts').default,
    keystore: require('../lib/device/keystore.ts'),
  };
}

if (process.argv.includes('--worker')) {
  (async () => {
    const { core, keystore } = loadModules();
    // First boot: no account → create one. Later boots: locked until unlock.
    let st = await keystore.status();
    if (!st.hasAccount) {
      await keystore.createLocalAccount({ displayName: 'proof', deviceLabel: 'proof-device', pin: PIN });
    } else {
      // Restart semantics: the key file persists but the process is locked.
      if (!st.unlocked) await keystore.unlock(PIN);
    }
    st = await keystore.status();
    const status = await core.getStatus();
    const prior = await core.query('desktop-proof');
    if (!prior.length) {
      await core.store({ type: 'desktop-proof', id: 'local', authorId: st.accountId, value: 'durable' });
    }
    let remote = [];
    let peerDid;
    if (process.env.DEMOS_PEER_URL) {
      const deadline = Date.now() + 20000;
      if (process.argv.includes('--expect-rejection')) {
        const rejected = await waitFor(async () => {
          const { sync } = await core.getStatus();
          assert.notEqual(sync.connectivity, 'connected');
          assert.equal(sync.lastSync, null);
          return sync.connectivity === 'unreachable-or-rejected' ? sync : undefined;
        }, deadline);
        assert.ok(rejected, 'closed peer rejection was reported');
        assert.match(rejected.error, /Peer returned HTTP 403/);
        remote = await core.query('remote-proof');
        assert.equal(remote.length, 0, 'rejected pull stored no remote record');
      } else {
        remote = (await waitFor(async () => {
          const records = await core.query('remote-proof');
          return records.length ? records : undefined;
        }, deadline)) ?? [];
        assert.equal(remote.length, 1, 'signed peer record was pulled');
        assert.equal(await core.verifyData(remote[0]), true);
        const { sync } = await core.getStatus();
        assert.equal(sync.connectivity, 'waiting', 'peer-list response is still held by the fixture');
        assert.equal(sync.lastSync, null);
        process.send({ observedSignedRecord: true });
        const connected = await waitFor(async () => {
          const { sync } = await core.getStatus();
          return sync.connectivity === 'connected' ? sync : undefined;
        }, deadline);
        assert.ok(connected?.lastSync, 'authenticated exchange reached connected within the pull deadline');
        peerDid = connected.peerDid;
      }
    }
    const local = await core.query('desktop-proof');
    assert.equal(await core.verifyData(local[0]), true);
    process.send({ did: status.identity, cid: local[0].cid, prior: prior.length, remote: remote.length, accountId: st.accountId, peerDid });
  })().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
} else {
  test('device keystore: durable account, locked restart, authenticated peer pull', { timeout: 60000 }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demos-desktop-proof-'));
    let server;
    try {
      process.env.DEMOS_DATA_DIR = path.join(dir, 'peer');
      process.env.DEMOS_OPEN_PEER_SYNC = '0';
      delete process.env.DEMOS_PEER_ALLOWLIST;
      const { core, keystore } = loadModules();
      await keystore.createLocalAccount({ displayName: 'peer', deviceLabel: 'peer-device', pin: PIN });
      const peerStatus = await keystore.status();
      const record = await core.store({ type: 'remote-proof', id: 'remote', authorId: peerStatus.accountId, value: 'signed peer content' });
      // Serve the peer's sigchain too — did:demos authorship only verifies
      // once the account's links have replicated.
      const links = await core.query('sigchain-link', { accountId: peerStatus.accountId });
      const { verifyPeerAuth } = require('../lib/peer-auth.ts');
      const { signResponse, RESPONSE_CHALLENGE_HEADER, RESPONSE_DID_HEADER, RESPONSE_PROOF_HEADER } =
        require('../../lib/core/records/dht.ts');
      let authenticatedPulls = 0;
      let authenticatedExchanges = 0;
      let rejectedPulls = 0;
      let releaseExchange;
      const recordObserved = new Promise(resolve => { releaseExchange = resolve; });
      server = http.createServer(async (req, res) => {
        const url = new URL(req.url, `http://${req.headers.host}`);
        const isPull = req.method === 'GET' && url.pathname === '/api/storage/sync';
        const auth = await verifyPeerAuth(new Request(url, { headers: req.headers }));
        res.setHeader('Content-Type', 'application/json');
        if (!auth.ok) {
          if (isPull && auth.status === 403) rejectedPulls++;
          res.writeHead(auth.status);
          res.end(JSON.stringify({ error: auth.error }));
          return;
        }
        if (url.pathname === '/api/storage/peers') {
          // Hold the authenticated response until the worker sees the record.
          await recordObserved;
          if (res.destroyed) return;
          res.once('finish', () => { authenticatedExchanges++; });
          res.end('[]');
          return;
        }
        const body = JSON.stringify({ data: [...links, record] });
        if (isPull) {
          authenticatedPulls++;
          const challenge = req.headers[RESPONSE_CHALLENGE_HEADER];
          assert.match(challenge, /^[0-9a-f]{32}$/);
          const { did, proof } = await signResponse(core.nodeRelayIdentity().privateKey, url.href, challenge, body);
          res.setHeader(RESPONSE_DID_HEADER, did);
          res.setHeader(RESPONSE_PROOF_HEADER, proof);
        }
        res.end(body);
      });
      await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
      const run = (peer, expectRejection = false) => new Promise((resolve, reject) => {
        const args = [__filename, '--worker'];
        if (expectRejection) args.push('--expect-rejection');
        const child = spawn(process.execPath, args, {
          // SHARE_MOD=1: the proof asserts pull+verify of one foreign record;
          // the deterministic D31 share split would hold it only ~1/4 of runs.
          env: { ...process.env, DEMOS_DATA_DIR: path.join(dir, 'desktop'), DEMOS_PEER_URL: peer || '', DEMOS_SHARE_MOD: '1' },
          stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
        });
        let result, logs = '';
        child.stdout.on('data', chunk => { logs += chunk; });
        child.stderr.on('data', chunk => { logs += chunk; });
        child.on('message', message => {
          if (message.observedSignedRecord) releaseExchange();
          else result = message;
        });
        child.on('error', reject);
        child.on('exit', code => code === 0 && result ? resolve(result) : reject(new Error(logs)));
      });
      const first = await run();
      assert.ok(fs.existsSync(path.join(dir, 'desktop', 'device-key.json')), 'device key file persisted');
      const peer = `http://127.0.0.1:${server.address().port}`;
      process.env.DEMOS_TRUSTED_PEERS = (await core.getStatus()).identity;
      const rejected = await run(peer, true);
      assert.equal(rejected.remote, 0);
      assert.ok(rejectedPulls > 0);
      assert.equal(authenticatedPulls, 0);
      assert.equal(authenticatedExchanges, 0);
      process.env.DEMOS_TRUSTED_PEERS = first.did;
      const second = await run(peer);
      assert.equal(first.did, second.did, 'same device DID after restart');
      assert.equal(first.cid, second.cid);
      assert.equal(first.accountId, second.accountId, 'same account DID after restart');
      assert.equal(second.prior, 1);
      assert.equal(second.remote, 1);
      assert.equal(second.peerDid, (await core.getStatus()).identity);
      assert.ok(authenticatedPulls > 0);
      assert.ok(authenticatedExchanges > 0);
      assert.ok(fs.statSync(path.join(dir, 'desktop', 'hybrid-storage.jsonl')).size > 0);
      console.log('Node proof:', { did: second.did, accountId: second.accountId, signedRecordPersisted: true, authenticatedPulls });
    } finally {
      if (server) await new Promise(resolve => server.close(resolve));
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}
