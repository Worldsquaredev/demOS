// Runs under the bundled Node runtime, not a system Node installation.
const fs = require('node:fs');
const path = require('node:path');
if (!process.env.DEMOS_DATA_DIR || !path.isAbsolute(process.env.DEMOS_DATA_DIR)) {
  throw new Error('Desktop requires an absolute app-data directory');
}
fs.mkdirSync(process.env.DEMOS_DATA_DIR, { recursive: true });
const { loadRendezvousHost } = require('./rendezvous-host.cjs');
const rendezvousHost = loadRendezvousHost(process.env.DEMOS_DATA_DIR);
delete process.env.DEMOS_RENDEZVOUS_LISTENER;
process.env.DEMOS_RENDEZVOUS_HOST_OVERRIDDEN = ['NODE', 'PORT', 'PUBLIC_ORIGIN', 'BIND_HOST']
  .some(key => process.env[`DEMOS_RENDEZVOUS_${key}`] !== undefined) ? '1' : '0';
// An entry node serves sync on its public HTTPS name (the same origin as its
// rendezvous service): peers learn and sign that address.
if (rendezvousHost.publicOrigin && process.env.DEMOS_PEER_CONTACT_ORIGIN === undefined) {
  process.env.DEMOS_PEER_CONTACT_ORIGIN = rendezvousHost.publicOrigin;
  // Every internet client has its own limit (lan-proxy clientIp); an entry
  // node answers many of them, so it allows each a little more.
  if (process.env.DEMOS_LAN_RATE_MAX === undefined) process.env.DEMOS_LAN_RATE_MAX = '120';
}
if (rendezvousHost.enabled) {
  process.env.DEMOS_RENDEZVOUS_NODE = '1';
  process.env.DEMOS_RENDEZVOUS_PUBLIC_ORIGIN = rendezvousHost.publicOrigin;
}
if (!process.env.NEXTAUTH_SECRET) {
  const secretFile = path.join(process.env.DEMOS_DATA_DIR, 'nextauth-secret');
  if (!fs.existsSync(secretFile)) {
    fs.writeFileSync(secretFile, require('node:crypto').randomBytes(32).toString('base64url'), { mode: 0o600 });
  }
  process.env.NEXTAUTH_SECRET = fs.readFileSync(secretFile, 'utf8').trim();
}
if (!process.env.NEXTAUTH_URL) {
  process.env.NEXTAUTH_URL = `http://127.0.0.1:${process.env.PORT || 43179}`;
}
const peerFile = path.join(process.env.DEMOS_DATA_DIR, 'peer-url.txt');
if (!process.env.DEMOS_PEER_URL && fs.existsSync(peerFile)) {
  process.env.DEMOS_PEER_URL = fs.readFileSync(peerFile, 'utf8').trim();
}
if (process.env.DEMOS_PEER_URL) {
  const url = new URL(process.env.DEMOS_PEER_URL);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('Peer must be an HTTP(S) origin without credentials or path');
  }
}
process.env.DEMOS_DESKTOP = '1';
// ADR 035: installed nodes sync public content with any validly
// signed peer by default; DEMOS_OPEN_PEER_SYNC=0 restores the
// deny-by-default allowlist behaviour.
if (process.env.DEMOS_OPEN_PEER_SYNC === undefined) process.env.DEMOS_OPEN_PEER_SYNC = '1';
// Where the staged runtime lives (kit/, release-keys/) — kit fetch rescan.
process.env.DEMOS_RUNTIME_DIR = __dirname;
process.env.HOSTNAME = '127.0.0.1';
// ADR 084: Tor always on. The LAN proxy (peer sync only) becomes this
// device's onion service; .onion requests go through Tor's SOCKS port.
const torNode = require('./tor-node.cjs').startTorNode({
  runtimeDir: __dirname, dataDir: process.env.DEMOS_DATA_DIR, lanPort: Number(process.env.DEMOS_LAN_PORT || 43180),
});
if (torNode) {
  // The Next server's settings route switches "Support the network".
  globalThis.__demosTorNode = torNode;
  process.env.DEMOS_TOR_DIR = path.join(process.env.DEMOS_DATA_DIR, 'tor');
  require('./onion-fetch.cjs').installOnionFetch(require('./tor-node.cjs').SOCKS_PORT);
}
const { startLanProxy } = require('./lan-proxy.cjs');
const { startRendezvousProxy } = require('./rendezvous-proxy.cjs');
let rendezvousProxy;
function startProxies(port) {
  startLanProxy(port);
  if (!rendezvousHost.enabled) return;
  rendezvousProxy = startRendezvousProxy(port, rendezvousHost);
  rendezvousProxy.on('listening', () => {
    const { address, port: boundPort } = rendezvousProxy.address();
    process.env.DEMOS_RENDEZVOUS_LISTENER = JSON.stringify({ bindHost: address, port: boundPort });
    console.log(`[rendezvous-proxy] listening on ${address}:${boundPort}`);
  });
  rendezvousProxy.on('close', () => delete process.env.DEMOS_RENDEZVOUS_LISTENER);
  rendezvousProxy.on('error', error => console.error('[rendezvous-proxy]', error.message));
}
if (process.env.DEMOS_DESKTOP_DEV === '1') {
  const next = require('next');
  const http = require('node:http');
  const port = Number(process.env.PORT);
  const app = next({ dev: true, dir: path.resolve(__dirname, '..') });
  app.prepare().then(() => {
    http.createServer(app.getRequestHandler()).listen(port, '127.0.0.1');
    startProxies(port);
  });
} else {
  process.env.NODE_ENV = 'production';
  process.chdir(path.join(__dirname, 'app'));
  require(path.join(__dirname, 'app', 'server.js'));
  startProxies(Number(process.env.PORT));
  // Share kit (M7a, ADR 027): assemble <data>/kit from the bundled kit and
  // installer-adopted files; only manifest-verified files are servable.
  const dataDir = process.env.DEMOS_DATA_DIR;
  setImmediate(() => {
    require('./kit.cjs').prepareKit({ runtimeDir: __dirname, dataDir })
      .then((s) => console.log(`[kit] ${s.packages.map((p) => `${p.file}: ${p.servable ? `servable ${p.version} (${p.signer})` : 'held, not servable'}`).join('; ') || 'no packages'}`))
      .catch((e) => console.error(`[kit] ${e instanceof Error ? e.message : String(e)}`));
  });
  // Daily 09:00 online update check + background download (M7d) — the
  // node's minute timer runs even while demOS is only in the tray.
  setImmediate(() => {
    try {
      require('./update-scheduler.cjs').startUpdateScheduler({ dataDir });
    } catch (e) {
      console.error(`[updates] ${e instanceof Error ? e.message : String(e)}`);
    }
  });
}
// Rust closes stdin if the app is terminated, including crashes.
process.stdin.resume();
function shutdown() {
  torNode?.stop();
  if (!rendezvousProxy?.listening) process.exit(0);
  rendezvousProxy.close(() => process.exit(0));
  rendezvousProxy.closeAllConnections();
}
process.stdin.on('end', shutdown);
process.on('SIGTERM', shutdown);
