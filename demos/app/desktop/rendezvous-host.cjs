const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_PORT = 43280;
const DEFAULT_BIND_HOST = '127.0.0.1';

function rendezvousPort(port) {
  const value = typeof port === 'string' && /^\d+$/.test(port) ? Number(port) : port;
  if (!Number.isInteger(value) || value < 1024 || value > 65535 || (value >= 43179 && value <= 43183)) {
    throw new Error('Rendezvous port must be an integer in 1024–65535 outside 43179–43183');
  }
  return value;
}

function readHostFile(dataDir) {
  const file = path.join(dataDir, 'rendezvous-host.json');
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) {
    throw new Error('rendezvous-host.json must contain a JSON object');
  }
  return saved;
}

/** @param {string} dataDir @param {Record<string, string | undefined>} env */
function loadRendezvousHost(dataDir, env = process.env) {
  const saved = readHostFile(dataDir);
  const { enabled: fileEnabled = false, port: filePort = DEFAULT_PORT, bindHost: fileHost = DEFAULT_BIND_HOST } = saved;
  const enabled = env.DEMOS_RENDEZVOUS_NODE === undefined ? fileEnabled : env.DEMOS_RENDEZVOUS_NODE === '1';
  if (typeof enabled !== 'boolean') throw new Error('Rendezvous enabled must be a boolean');
  const port = rendezvousPort(env.DEMOS_RENDEZVOUS_PORT ?? filePort);
  const publicOrigin = env.DEMOS_RENDEZVOUS_PUBLIC_ORIGIN ?? (saved.publicOrigin === undefined ? '' : saved.publicOrigin);
  const bindHost = env.DEMOS_RENDEZVOUS_BIND_HOST ?? fileHost;
  if (typeof bindHost !== 'string' || !bindHost.trim()) throw new Error('Rendezvous bindHost must be a nonempty string');
  if (typeof publicOrigin !== 'string') throw new Error('Rendezvous publicOrigin must be a string');
  return { enabled, port, bindHost, publicOrigin };
}

module.exports = { DEFAULT_PORT, DEFAULT_BIND_HOST, loadRendezvousHost, rendezvousPort };
