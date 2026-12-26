const http = require('node:http');
const { randomInt } = require('node:crypto');
const { existsSync } = require('node:fs');
const path = require('node:path');
const { Worker, parentPort, workerData } = require('node:worker_threads');
const { clientIp } = require('../desktop/lan-proxy.cjs');
const { validatePort } = require('./config.cjs');

const appDir = path.join(__dirname, '..');
const WINDOW_MS = 60_000;
const MAX_TRACKED_IPS = 4096;
const MAX_CONNECTIONS = 256;
const routes = new Set([
  'GET /health', 'GET /api/storage/sync', 'POST /api/storage/sync',
  'GET /api/storage/peers', 'GET /api/storage/dht',
  'GET /api/rendezvous', 'POST /api/rendezvous',
  'GET /api/relay/key', 'POST /api/relay/onion',
]);

function json(res, status, value, headers) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(value));
}

async function readBody(req, limit) {
  if (Number(req.headers['content-length']) > limit) return null;
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

function listen(server, port, host) {
  return new Promise((resolve, reject) => {
    const onError = error => { server.off('listening', onListening); reject(error); };
    const onListening = () => { server.off('error', onError); resolve(server.address()); };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

async function bind(server, port, host) {
  if (port !== 0) return listen(server, port, host);
  for (let attempt = 1; ; attempt++) {
    try {
      return await listen(server, randomInt(49152, 65536), host);
    } catch (error) {
      if (error.code !== 'EADDRINUSE' || attempt === 16) throw error;
    }
  }
}

function closeServer(server) {
  if (!server.listening) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const deadline = setTimeout(() => server.closeAllConnections(), 10_000);
    deadline.unref();
    server.close(error => {
      clearTimeout(deadline);
      if (error) reject(error);
      else resolve();
    });
  });
}

async function startHelper(config) {
  const port = validatePort(config.port, true);
  const hits = new Map();
  let cleanup, worker, closing;
  let did;
  const pending = new Map();
  let sequence = 0;
  const dispatch = payload => new Promise((resolve, reject) => {
    const id = ++sequence;
    worker.postMessage({ id, ...payload });
    pending.set(id, { resolve, reject });
  });
  const server = http.createServer({ headersTimeout: 5_000, requestTimeout: 10_000, connectionsCheckingInterval: 1_000 },
    async (req, res) => {
      const pathname = req.url.split('?')[0];
      if (!routes.has(`${req.method} ${pathname}`) ||
          (pathname === '/api/rendezvous' && !config.rendezvousEnabled)) {
        return json(res, 404, { error: 'not-found' });
      }
      const ip = clientIp(req);
      const now = Date.now();
      let hit = hits.get(ip);
      if (!hit || now >= hit.expires) {
        hits.delete(ip);
        hits.set(ip, hit = { count: 0, expires: now + WINDOW_MS });
        if (hits.size > MAX_TRACKED_IPS) hits.delete(hits.keys().next().value);
      }
      if (hit.count >= config.rateLimitMax) return json(res, 429, { error: 'rate-limited' }, { Connection: 'close' });
      hit.count++;
      if (!did) return json(res, 503, { error: 'unavailable' });

      const host = req.headers.host;
      if (!host || !/^[^/?#@\\\s]+$/.test(host) || !URL.canParse(`http://${host}`)) {
        return json(res, 400, { error: 'invalid-host' }, { Connection: 'close' });
      }
      try {
        const body = req.method === 'POST' ? await readBody(req, pathname === '/api/rendezvous' ? 2048 : 64 * 1024) : undefined;
        if (body === null) return json(res, 413, { error: 'body-too-large' }, { Connection: 'close' });
        const { status, headers, body: response } = await dispatch({
          method: req.method, pathname, url: `http://${host}${req.url}`,
          headers: { ...req.headers, 'x-demos-lan': '1' }, body,
        });
        res.writeHead(status, headers).end(response);
      } catch {
        if (!res.destroyed) json(res, 500, { error: 'internal-error' }, { Connection: 'close' });
      }
    });
  server.maxConnections = MAX_CONNECTIONS;
  server.on('connect', (_req, socket) => {
    socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: 21\r\n\r\n{"error":"not-found"}');
  });

  function close() {
    return closing ??= (async () => {
      clearInterval(cleanup);
      try { await closeServer(server); }
      finally { await worker?.terminate(); }
    })();
  }

  try {
    const bound = await bind(server, port, config.bindHost);

    // The core starts process-global background jobs on import. Give the
    // helper its own runtime so closing it also stops those jobs and sockets.
    const env = {
      ...process.env,
      DEMOS_DATA_DIR: config.dataDir,
      DEMOS_OPEN_PEER_SYNC: process.env.DEMOS_OPEN_PEER_SYNC ?? '1',
      DEMOS_RENDEZVOUS_NODE: config.rendezvousEnabled ? '1' : '0',
      DEMOS_RENDEZVOUS_PUBLIC_ORIGIN: config.publicOrigin,
      DEMOS_PEER_CONTACT_ORIGIN: config.publicOrigin,
      DEMOS_LAN_DISCOVERY: config.lanDiscovery ? '1' : '0',
      PORT: String(bound.port),
      NODE_PATH: [path.join(appDir, 'node_modules'), process.env.NODE_PATH].filter(Boolean).join(path.delimiter),
    };
    delete env.DEMOS_DESKTOP;
    delete env.DEMOS_LAN_PROXY;
    delete env.JEST_WORKER_ID;
    did = await new Promise((resolve, reject) => {
      worker = new Worker(__filename, { env, workerData: { helperRuntime: true } });
      const fail = error => {
        did = undefined;
        reject(error);
        for (const { reject } of pending.values()) reject(error);
        pending.clear();
      };
      worker.on('error', fail);
      worker.on('exit', code => fail(new Error(`Helper runtime exited (${code})`)));
      worker.on('message', message => {
        if (message.ready) return resolve(message.did);
        if (message.startupError) return reject(new Error(message.startupError));
        const request = pending.get(message.id);
        if (!request) return;
        pending.delete(message.id);
        if (message.error) request.reject(new Error(message.error));
        else request.resolve(message);
      });
    });
    cleanup = setInterval(() => {
      const now = Date.now();
      for (const [ip, hit] of hits) if (now >= hit.expires) hits.delete(ip);
    }, WINDOW_MS);
    cleanup.unref();
    return { server, address: bound.address, port: bound.port, did, hasAccount: false, close };
  } catch (error) {
    await close();
    throw error;
  }
}

async function runCore() {
  const started = Date.now();
  const bundle = path.join(__dirname, 'core.bundle.cjs');
  const bundled = existsSync(bundle);
  if (!bundled) {
    require('ts-node').register({ transpileOnly: true, compilerOptions: {
      module: 'commonjs', moduleResolution: 'node', esModuleInterop: true, target: 'es2020',
    } });
    require('tsconfig-paths').register({ baseUrl: appDir, paths: { '@/*': ['./*'] } });
  }
  const { keystore, networkSigner, loadCore, loadHandlers } = require(bundled ? bundle : './core.cjs');
  await keystore.deviceBoot();
  if ((await keystore.status()).hasAccount) throw new Error('Helper data directory already contains a user account');
  const { did, address, privateKey } = networkSigner();
  const core = loadCore();
  await core.setNodeIdentity({ did, privateKey, publicKey: address, createdAt: started, lastUsed: started });
  const handlers = loadHandlers();
  parentPort.on('message', async ({ id, method, pathname, url, headers, body }) => {
    try {
      let response;
      if (pathname === '/health') {
        const { sync } = await core.getStatus();
        response = Response.json({
          ok: true, mode: 'helper', did, hasAccount: false, rendezvous: process.env.DEMOS_RENDEZVOUS_NODE === '1',
          uptimeSec: Math.floor((Date.now() - started) / 1000), sync,
        });
      } else {
        response = await handlers[pathname][method](new Request(url, { method, headers, body }));
      }
      parentPort.postMessage({
        id, status: response.status, headers: Object.fromEntries(response.headers), body: await response.text(),
      });
    } catch (error) {
      parentPort.postMessage({ id, error: error.message });
    }
  });
  parentPort.postMessage({ ready: true, did });
}

if (workerData?.helperRuntime) runCore().catch(error => parentPort.postMessage({ startupError: error.message }));

module.exports = { startHelper };
