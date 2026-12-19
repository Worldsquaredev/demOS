// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2025-2026 Josef Sellers and demOS contributors
// ADR 084: Tor on the desktop. Runs the bundled tor.exe (Tor Expert Bundle)
// as a child process and publishes the LAN proxy (the only door that serves
// peer sync) as this device's onion service, so phones and PCs on any
// network reach it with no port forwarding. Tor's state, including the onion
// key that is this device's Tor identity, lives in app data.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const SOCKS_PORT = 43185;
const ONION_PORT = 80;

function torDir(dataDir) { return path.join(dataDir, 'tor'); }

function onionOrigin(dataDir) {
  try {
    const host = fs.readFileSync(path.join(torDir(dataDir), 'onion-service', 'hostname'), 'utf8').trim();
    return /^[a-z2-7]{56}\.onion$/.test(host) ? `http://${host}` : null;
  } catch { return null; }
}

/** ADR 085: "Support the network" (on unless app-data network-support.json
 *  says otherwise). Off, Tor runs as a client only: this PC still syncs
 *  with others, but nobody can reach it. */
function supportsNetwork(dataDir) {
  try { return JSON.parse(fs.readFileSync(path.join(dataDir, 'network-support.json'), 'utf8')).support !== false; }
  catch { return true; }
}

function torrc(dataDir, lanPort, publish = true) {
  const dir = torDir(dataDir);
  return [
    `DataDirectory ${path.join(dir, 'data')}`,
    `SocksPort 127.0.0.1:${SOCKS_PORT}`,
    'ControlPort 0',
    'Log notice stdout',
    ...(publish ? [
      `HiddenServiceDir ${path.join(dir, 'onion-service')}`,
      `HiddenServicePort ${ONION_PORT} 127.0.0.1:${lanPort}`,
    ] : []),
  ].join('\n') + '\n';
}

/**
 * Start Tor and keep it running (restarts with backoff when it exits).
 * Returns { stop(), status() }, or null when no Tor binary is present
 * (development without DEMOS_TOR_BIN).
 */
function startTorNode({ runtimeDir, dataDir, lanPort, log = console }) {
  const binary = process.env.DEMOS_TOR_BIN || path.join(runtimeDir, 'tor', 'tor.exe');
  if (!fs.existsSync(binary)) return null;
  const dir = torDir(dataDir);
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'onion-service'), { recursive: true });
  const conf = path.join(dir, 'torrc');
  let publish = supportsNetwork(dataDir);
  fs.writeFileSync(conf, torrc(dataDir, lanPort, publish));
  let child = null;
  let stopped = false;
  let bootstrap = 0;
  let lastError = null;
  let delay = 2_000;
  const run = () => {
    if (stopped) return;
    bootstrap = 0;
    child = spawn(binary, ['-f', conf, '--ignore-missing-torrc'], { cwd: dir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const onLine = (chunk) => {
      for (const line of String(chunk).split(/\r?\n/)) {
        const m = /Bootstrapped (\d+)%/.exec(line);
        if (m) { bootstrap = Number(m[1]); if (bootstrap === 100) { delay = 2_000; log.log('[tor] connected'); } }
        if (/\[(err|warn)\]/.test(line)) lastError = line.replace(/^.*?\] /, '').slice(0, 200);
      }
    };
    child.stdout.on('data', onLine);
    child.stderr.on('data', onLine);
    child.on('exit', (code) => {
      child = null;
      if (stopped) return;
      log.warn(`[tor] exited (${code}); restarting in ${Math.round(delay / 1000)} s`);
      setTimeout(run, delay);
      delay = Math.min(delay * 2, 5 * 60_000);
    });
    child.on('error', (e) => { lastError = e.message; });
  };
  run();
  return {
    stop() { stopped = true; if (child) child.kill(); },
    /** Support the network on or off: rewrite torrc and restart Tor. */
    setPublish(next) {
      if (next === publish) return;
      publish = next;
      fs.writeFileSync(conf, torrc(dataDir, lanPort, publish));
      delay = 1_000;
      if (child) child.kill();
    },
    status() {
      return { running: !!child, bootstrap, socksPort: SOCKS_PORT, onion: publish ? onionOrigin(dataDir) : null, publishing: publish, error: lastError };
    },
  };
}

module.exports = { startTorNode, onionOrigin, torrc, supportsNetwork, SOCKS_PORT, ONION_PORT };
