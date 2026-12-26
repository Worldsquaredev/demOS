#!/usr/bin/env node
const { version } = require('../package.json');
const { DEFAULT_PORT, DEFAULT_BIND_HOST, parseArgs, loadHelperConfig } = require('./config.cjs');

const HELP = `Usage: ./run-helper.sh [options] (from the offline bundle)

Run a headless demOS peer, relay, and rendezvous helper without a user account.

Options:
  --data-dir <path>    Required unless DEMOS_DATA_DIR is set
  --port <n>           HTTP port (default: ${DEFAULT_PORT})
  --bind-host <host>   Listen address (default: ${DEFAULT_BIND_HOST})
  --public-origin <url>  Advertised HTTP(S) origin
  --rendezvous         Enable rendezvous (default)
  --no-rendezvous      Disable rendezvous
  --lan-discovery      Enable LAN discovery (default)
  --no-lan-discovery   Disable LAN discovery
  --rate-limit <n>     Requests per IP per minute (default: 120)
  --help               Show this help
  --version            Show the demOS version`;

async function main(argv) {
  const options = parseArgs(argv);
  if (options.help) return console.log(HELP);
  if (options.version) return console.log(version);
  const config = loadHelperConfig({ argv });
  const { startHelper } = require('./server.cjs');
  let signal;
  let helper;
  const shutdown = () => {
    signal = true;
    if (helper) helper.close().catch(fail);
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
  try {
    helper = await startHelper(config);
    if (signal) return await helper.close();
    const host = helper.address.includes(':') ? `[${helper.address}]` : helper.address;
    console.log(`[helper] Listening on ${host}:${helper.port} did=${helper.did} dataDir=${config.dataDir} rendezvous=${config.rendezvousEnabled} publicOrigin=${config.publicOrigin || '(none)'}`);
  } catch (error) {
    process.removeListener('SIGTERM', shutdown);
    process.removeListener('SIGINT', shutdown);
    throw error;
  }
}

function fail(error) {
  console.error(`[helper] ${error.message}`);
  process.exitCode = 1;
}

main(process.argv.slice(2)).catch(fail);
