// Build a faithful Next server and bundle the currently installed Windows Node runtime.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
if (process.argv.includes('--dev')) {
  const runtime = path.join(root, 'src-tauri', 'runtime');
  fs.mkdirSync(runtime, { recursive: true });
  fs.writeFileSync(path.join(runtime, 'dev-placeholder.txt'), 'Development uses system Node and desktop/server.cjs');
  process.exit(0);
}
if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('This packaging recipe currently supports Windows x64 only');
const dist = '.next-desktop';
const result = spawnSync(process.execPath, [require.resolve('next/dist/bin/next'), 'build'], {
  cwd: root, stdio: 'inherit', env: { ...process.env, NEXT_OUTPUT_MODE: 'standalone', NEXT_DIST_DIR: dist, DEMOS_DATA_DIR: path.join(root, dist, 'build-data') },
});
if (result.status !== 0) process.exit(result.status || 1);
const standalone = path.join(root, dist, 'standalone');
if (!fs.existsSync(path.join(standalone, 'app', 'server.js'))) throw new Error('Expected standalone/app/server.js (tracing root demos/)');
const target = path.join(root, 'src-tauri', 'runtime');
fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(target, { recursive: true });
fs.cpSync(standalone, target, { recursive: true });
// public/downloads holds git-ignored, stale dev binaries; packages ship only via the verified kit.
const downloads = path.join(root, 'public', 'downloads');
fs.cpSync(path.join(root, 'public'), path.join(target, 'app', 'public'), { recursive: true, filter: (src) => !src.startsWith(downloads) });
fs.cpSync(path.join(root, dist, 'static'), path.join(target, 'app', dist, 'static'), { recursive: true });
fs.copyFileSync(process.execPath, path.join(target, 'node.exe'));
for (const f of ['server.cjs', 'lan-proxy.cjs', 'rendezvous-host.cjs', 'rendezvous-proxy.cjs', 'kit.cjs', 'release-manifest.cjs', 'app-version.cjs', 'source-info.cjs',
  'online-update.cjs', 'update-schedule.cjs', 'update-state.cjs', 'update-scheduler.cjs', 'tor-node.cjs', 'onion-fetch.cjs']) {
  fs.copyFileSync(path.join(__dirname, f), path.join(target, f));
}
// ADR 084: Tor for Windows (Tor Expert Bundle), fetched and hash-checked.
require('./stage-tor.cjs').stageTor({ target }).then(() => {}, (e) => { console.error(e.message); process.exit(1); });
require('./stage-kit.cjs').stageKit({ target, kitDir: process.env.DEMOS_KIT_DIR, publicDir: path.join(root, 'public'), keysDir: __dirname, includeDevKeys: process.env.DEMOS_ACCEPT_DEV_KITS === '1' });
// Never distribute build-time state, identities, or environment secrets.
function scrub(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (/^\.env($|\.)/.test(entry.name) || ['build-data', '.data', 'node-identity.json', 'hybrid-storage.jsonl'].includes(entry.name)) fs.rmSync(file, { recursive: true, force: true });
    else if (entry.isDirectory()) scrub(file);
  }
}
scrub(target);
// sharp (and its LGPL libvips binaries) is Next's image optimizer only, and
// next.config.js sets images.unoptimized: the desktop never loads it. Leaving
// it out means no libvips source to publish with each release
// (docs/legal/DEPENDENCY_LICENSE_AUDIT.md, option b).
function dropSharp(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = path.join(dir, entry.name);
    if (entry.name === 'sharp' && path.basename(dir) === 'node_modules') fs.rmSync(file, { recursive: true, force: true });
    else if (entry.name === '@img' && path.basename(dir) === 'node_modules') fs.rmSync(file, { recursive: true, force: true });
    else dropSharp(file);
  }
}
dropSharp(target);
console.log('Desktop server staged:', target);
