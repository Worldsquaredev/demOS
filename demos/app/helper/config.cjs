const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_PORT = 43281;
const DEFAULT_BIND_HOST = '0.0.0.0';
const isReservedPort = port => port >= 43179 && port <= 43183;

const values = new Map([
  ['--data-dir', 'dataDir'], ['--port', 'port'], ['--bind-host', 'bindHost'],
  ['--public-origin', 'publicOrigin'], ['--rate-limit', 'rateLimitMax'],
]);
const switches = new Map([
  ['--rendezvous', ['rendezvousEnabled', true]], ['--no-rendezvous', ['rendezvousEnabled', false]],
  ['--lan-discovery', ['lanDiscovery', true]], ['--no-lan-discovery', ['lanDiscovery', false]],
  ['--help', ['help', true]], ['--version', ['version', true]],
]);

function parseArgs(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (values.has(flag)) {
      const value = argv[++i];
      if (value === undefined || value.startsWith('--')) throw new Error(`Missing value for ${flag}`);
      options[values.get(flag)] = value;
    } else if (switches.has(flag)) {
      const [name, value] = switches.get(flag);
      options[name] = value;
    } else {
      throw new Error(`Unknown option: ${flag}`);
    }
  }
  return options;
}

function readFile(dataDir) {
  let raw;
  try {
    raw = fs.readFileSync(path.join(dataDir, 'helper.json'), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
  const settings = JSON.parse(raw);
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
    throw new Error('helper.json must contain a JSON object');
  }
  return settings;
}

function integer(value) {
  return typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
}

function validatePort(value, allowEphemeralPort = false) {
  const port = integer(value);
  if (port === 0 && allowEphemeralPort) return port;
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || isReservedPort(port)) {
    throw new Error('Port must be an integer in 1024–65535 outside 43179–43183');
  }
  return port;
}

function parseOrigin(value) {
  if (value === '') return '';
  if (typeof value === 'string' && /^https?:\/\/[^/?#@\\\s]+\/?$/i.test(value) && URL.canParse(value)) {
    return new URL(value).origin;
  }
  throw new Error('Public origin must be an HTTP(S) origin without credentials, path, query, or hash');
}

function loadHelperConfig({ argv = [], env = process.env, allowEphemeralPort = false } = {}) {
  const cli = parseArgs(argv);
  const dir = cli.dataDir ?? env.DEMOS_DATA_DIR;
  if (typeof dir !== 'string' || !dir.trim()) throw new Error('A data directory is required (--data-dir or DEMOS_DATA_DIR)');
  if (cli.dataDir === undefined && !path.isAbsolute(dir)) throw new Error('DEMOS_DATA_DIR must be absolute');
  const dataDir = path.resolve(dir);
  const file = readFile(dataDir);
  const port = validatePort(cli.port ?? env.DEMOS_HELPER_PORT ?? file.port ?? DEFAULT_PORT, allowEphemeralPort);
  const bindHost = cli.bindHost ?? env.DEMOS_HELPER_BIND_HOST ?? file.bindHost ?? DEFAULT_BIND_HOST;
  if (typeof bindHost !== 'string' || !bindHost.trim()) throw new Error('Bind host must be nonempty');
  const publicOrigin = parseOrigin(cli.publicOrigin ?? env.DEMOS_HELPER_PUBLIC_ORIGIN ??
    env.DEMOS_RENDEZVOUS_PUBLIC_ORIGIN ?? file.publicOrigin ?? '');
  const rendezvousEnabled = cli.rendezvousEnabled ?? (env.DEMOS_RENDEZVOUS_NODE === undefined
    ? file.rendezvousEnabled ?? true : env.DEMOS_RENDEZVOUS_NODE !== '0');
  const lanDiscovery = cli.lanDiscovery ?? (env.DEMOS_LAN_DISCOVERY === undefined
    ? file.lanDiscovery ?? true : env.DEMOS_LAN_DISCOVERY !== '0');
  if (typeof rendezvousEnabled !== 'boolean' || typeof lanDiscovery !== 'boolean') {
    throw new Error('Rendezvous and LAN discovery settings must be booleans');
  }
  const rateLimitMax = integer(cli.rateLimitMax ?? (env.DEMOS_HELPER_RATE_MAX || env.DEMOS_LAN_RATE_MAX ||
    (file.rateLimitMax ?? 120)));
  if (!Number.isSafeInteger(rateLimitMax) || rateLimitMax < 1) throw new Error('Rate limit must be a positive integer');
  return { dataDir, port, bindHost, publicOrigin, rendezvousEnabled, lanDiscovery, rateLimitMax };
}

module.exports = { DEFAULT_PORT, DEFAULT_BIND_HOST, parseArgs, loadHelperConfig, validatePort };
