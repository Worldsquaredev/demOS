/**
 * Harness for the loopback-only starter-free discovery lab (dht-lab.test.cjs
 * and the phone lab in packages/mobile). Each desktop node is a child process
 * with its own DEMOS_DATA_DIR serving the real sync, peers and DHT route
 * handlers on 127.0.0.1. Starter addresses are loopback ports with nothing
 * listening, the real LAN beacon is off (DEMOS_LAN_DISCOVERY=0) and no port
 * in 43179–43183 is ever bound.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { createSocket } = require('node:dgram');
const { fork } = require('node:child_process');
const { createServer } = require('node:http');
const { setTimeout: delay } = require('node:timers/promises');

const RESERVED = port => port >= 43179 && port <= 43183;

async function freePort() {
  for (;;) {
    const port = await new Promise((resolve, reject) => {
      const s = net.createServer();
      s.once('error', reject);
      s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
    });
    if (!RESERVED(port)) return port;
  }
}

async function runNode() {
  const port = Number(process.env.PORT);
  const forge = process.argv.includes('--forge');
  require('ts-node').register({ transpileOnly: true, compilerOptions: {
    module: 'commonjs', moduleResolution: 'node', esModuleInterop: true, target: 'es2020',
  } });
  require('tsconfig-paths').register({ baseUrl: path.join(__dirname, '..'), paths: { '@/*': ['./*'] } });
  const core = require('../lib/hybrid-storage.ts').default;
  const keystore = require('../lib/device/keystore.ts');
  const dht = require('../../lib/core/records/dht.ts');
  const { discoveryAnnouncementMessage } = require('../../lib/core/records/lab-discovery.ts');
  const desktopDht = require('../lib/network/dht.ts');
  const { listCandidates } = require('../lib/network/discovery.ts');
  const routes = {
    '/api/storage/sync': require('../api/storage/sync/route.ts').GET,
    '/api/storage/peers': require('../api/storage/peers/route.ts').GET,
    '/api/storage/dht': require('../api/storage/dht/route.ts').GET,
  };
  const rendezvous = require('../api/rendezvous/route.ts');
  const { generatePrivateKey, privateKeyToAccount } = require('viem/accounts');
  const forger = generatePrivateKey();
  const server = createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://x').pathname;
    const route = pathname === '/api/rendezvous' ? rendezvous[req.method] :
      req.method === 'GET' && routes[pathname];
    if (!route) { res.writeHead(404).end(); return; }
    if (pathname === '/api/storage/sync' && process.env.LAB_NO_SYNC === '1') {
      res.writeHead(503).end();
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const response = await route(new Request(new URL(req.url, `http://${req.headers.host}`), {
      method: req.method, headers: req.headers,
      ...(chunks.length ? { body: Buffer.concat(chunks) } : {}),
    }));
    const body = await response.text();
    const headers = Object.fromEntries(response.headers);
    // The impostor answers from the origin it announced, but cannot sign
    // with the key it announced: it signs with some other key.
    if (forge && headers[dht.RESPONSE_PROOF_HEADER]) {
      const url = new URL(req.url, `http://${req.headers.host}`);
      const challenge = url.searchParams.get('challenge') ?? req.headers[dht.RESPONSE_CHALLENGE_HEADER];
      headers[dht.RESPONSE_PROOF_HEADER] = (await dht.signResponse(forger, url.href, challenge, body)).proof;
    }
    process.send({ event: { node: process.env.LAB_NAME, from: req.headers['x-demos-node-did'], path: pathname, method: req.method,
      status: response.status, proven: !forge && Boolean(headers[dht.RESPONSE_PROOF_HEADER]),
      offered: Boolean(req.headers[dht.DHT_NODE_HEADER]) } });
    res.writeHead(response.status, headers).end(body);
  });
  server.listen(port, '127.0.0.1', async () => {
    await keystore.createLocalAccount({ displayName: `lab-${process.env.LAB_NAME}`, deviceLabel: 'lab', pin: 'synthetic-lab' });
    const signer = core.nodeRelayIdentity();
    const accountId = (await keystore.status()).accountId;
    const record = await core.store({ type: 'remote-proof', id: `lab-${process.env.LAB_NAME}`, authorId: accountId, value: 'synthetic' });
    process.on('message', async msg => {
      if (msg.learn) await desktopDht.learnNode(signer, msg.learn);
      if (msg.status) {
        const { sync } = await core.getStatus();
        const held = (await core.query('remote-proof')).map(r => r.data.id);
        process.send({ status: { sync, held,
          nodes: (await desktopDht.routingNodes(signer)).map(r => r.did),
          candidates: listCandidates().map(c => c.did) } });
      }
    });
    const origin = `http://127.0.0.1:${port}`;
    const ready = { did: signer.did, accountId, origin, cid: record.cid,
      record: await dht.signNodeRecord(signer.privateKey, origin) };
    if (process.env.DEMOS_LAB_DISCOVERY_RESPONDER === '1') {
      const contact = { origin, did: signer.did, expires: Date.now() + 60_000 };
      const signature = await privateKeyToAccount(signer.privateKey)
        .signMessage({ message: discoveryAnnouncementMessage(contact) });
      ready.announcement = { ...contact, signature };
    }
    process.send({ ready });
  });
}

/** A lab of desktop nodes sharing a loopback beacon relay and one set of
 *  offline starters. `log` lines are the human-readable transcript. */
async function createLab({ noStarters = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demos-dht-lab-'));
  const children = new Map();
  const events = [];
  const transcript = [];
  const log = line => { transcript.push(line); console.log(`[lab] ${line}`); };
  const relay = createSocket('udp4');
  await new Promise((resolve, reject) => {
    relay.once('error', reject);
    relay.bind(0, '127.0.0.1', resolve);
  });
  const beacon = relay.address().port;
  if (RESERVED(beacon)) {
    relay.close();
    throw new Error('reserved beacon port');
  }
  const beaconPeers = new Set();
  relay.on('message', (message, remote) => {
    if (remote.address !== '127.0.0.1' || !beaconPeers.has(remote.port)) return;
    for (const port of beaconPeers) {
      if (port !== remote.port) relay.send(message, port, '127.0.0.1', () => {});
    }
  });
  const starters = noStarters ? [] : [await freePort(), await freePort(), await freePort()];
  const commonEnv = {
    HOME: os.homedir(), PATH: process.env.PATH,
    DEMOS_LAN_DISCOVERY: '0', DEMOS_OPEN_PEER_SYNC: '1', DEMOS_SHARE_MOD: '1', DEMOS_LAB_DHT: '1',
    // Empty, not absent: a lab node must never fall back to the real entry node.
    ...(noStarters ? { NEXT_PUBLIC_DEMOS_STARTER_PEERS: '' } : {
      NEXT_PUBLIC_DEMOS_STARTER_PEERS: `https://127.0.0.1:${starters[0]},https://127.0.0.1:${starters[1]}`,
      DEMOS_BOOTSTRAP_PEERS: `http://127.0.0.1:${starters[2]}`,
    }),
    DEMOS_LAB_BEACON_INTERVAL_MS: '1000',
  };
  const start = async (name, { beacon: beaconOn = false, forge = false, registryResponder = false,
    rendezvousNode = false, rendezvousOrigin, noSync = false, rendezvousOff = false, sharingOff = false } = {}) => {
    let port;
    do { port = await freePort(); } while (port === beacon || starters.includes(port));
    if (RESERVED(port)) throw new Error('reserved port');
    if (beaconOn) beaconPeers.add(port);
    const dataDir = path.join(dir, name);
    if (rendezvousOff || sharingOff) {
      fs.mkdirSync(dataDir, { recursive: true });
      if (rendezvousOff) fs.writeFileSync(path.join(dataDir, 'rendezvous-settings.json'), '{"enabled":false}');
      if (sharingOff) fs.writeFileSync(path.join(dataDir, 'peer-contact-settings.json'), '{"enabled":false}');
    }
    const child = fork(__filename, forge ? ['--node', '--forge'] : ['--node'], {
      env: { ...commonEnv, LAB_NAME: name, PORT: String(port), DEMOS_DATA_DIR: dataDir,
        DEMOS_LAB_DHT_ORIGIN: `http://127.0.0.1:${port}`,
        ...(rendezvousNode ? { DEMOS_RENDEZVOUS_NODE: '1', DEMOS_LAB_RENDEZVOUS_NODE: '1' } : {}),
        ...(rendezvousOrigin ? { DEMOS_LAB_RENDEZVOUS_NODES: rendezvousOrigin } : {}),
        ...(noSync ? { LAB_NO_SYNC: '1' } : {}),
        ...(registryResponder ? {
          DEMOS_LAB_DISCOVERY_RESPONDER: '1',
          DEMOS_PEER_URL: `http://127.0.0.1:${starters[2]}`,
        } : {}),
        ...(beaconOn ? { DEMOS_LAB_BEACON_PORT: String(beacon) } : {}) },
      execArgv: [],
      cwd: path.join(__dirname, '..'),
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    let logs = '';
    child.stdout.on('data', c => { logs += c; });
    child.stderr.on('data', c => { logs += c; });
    const node = { name, child, port, logs: () => logs, waiters: [] };
    child.on('message', msg => {
      if (msg.event) events.push(msg.event);
      for (const w of node.waiters.splice(0)) w(msg);
    });
    children.set(name, node);
    const ready = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${name} did not start\n${logs}`)), 60_000);
      child.once('exit', code => { clearTimeout(timer); reject(new Error(`${name} exited ${code}\n${logs}`)); });
      const wait = msg => msg.ready ? (clearTimeout(timer), resolve(msg.ready)) : node.waiters.push(wait);
      node.waiters.push(wait);
    });
    Object.assign(node, ready);
    log(`${name} up at ${ready.origin} (${ready.did.slice(0, 18)}…)${beaconOn ? ' with loopback beacon' : ''}${forge ? ' [impostor]' : ''}`);
    return node;
  };
  const status = node => new Promise(resolve => {
    const wait = msg => msg.status ? resolve(msg.status) : node.waiters.push(wait);
    node.waiters.push(wait);
    node.child.send({ status: true });
  });
  const stop = async node => {
    beaconPeers.delete(node.port);
    if (node.child.exitCode === null && node.child.signalCode === null) {
      const exited = new Promise(resolve => node.child.once('exit', resolve));
      node.child.kill('SIGKILL');
      await exited;
    }
    children.delete(node.name);
    log(`${node.name} stopped`);
  };
  /** Poll `read` until `predicate` holds; fail with `what` and the last value. */
  const until = async (read, predicate, ms, what) => {
    const deadline = Date.now() + ms;
    let last;
    while (Date.now() < deadline) {
      last = await read();
      if (predicate(last)) return last;
      await delay(500);
    }
    throw new Error(`${what}: ${JSON.stringify(last?.sync ?? last)}`);
  };
  /** Network C → D → E → C: each knows only the next node. */
  const network = async () => {
    const c = await start('C'), d = await start('D'), e = await start('E');
    c.child.send({ learn: d.record }); d.child.send({ learn: e.record }); e.child.send({ learn: c.record });
    return { c, d, e };
  };
  const close = async () => {
    await Promise.all([...children.values()].map(stop));
    await new Promise(resolve => relay.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  };
  return { dir, starters, events, transcript, children, log, start, status, stop, until, network, close };
}

if (require.main === module && process.argv.includes('--node')) void runNode();

module.exports = { RESERVED, freePort, createLab };
