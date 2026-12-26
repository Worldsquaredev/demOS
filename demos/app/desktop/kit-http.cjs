'use strict';
// Public read-only kit surface. Paths are exclusively platform-mapped, never
// taken from a URL or from a manifest's file field. Status is the startup
// verifier's authorization; match it to the current manifest before serving.
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { KIT_FILES, HELPER_MANIFEST_NAME } = require('./kit.cjs');

function json(value, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
}
function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function kitResponse(request, kind, dataDir = process.env.DEMOS_DATA_DIR) {
  if (kind === 'package') {
    const params = new URL(request.url).searchParams;
    if (!Object.hasOwn(KIT_FILES, params.get('platform') || '') || params.getAll('platform').length !== 1) return json({ error: 'bad-platform' }, 400);
  }
  if (!dataDir) return json({ error: 'no-kit' }, 404);
  const dir = path.join(dataDir, 'kit');
  try {
    const status = readJson(path.join(dir, 'kit-status.json'));
    if (kind === 'status') return json(status);
    const params = new URL(request.url).searchParams;
    const platform = params.get('platform');
    const helper = kind === 'package' && platform === 'linux-helper';
    const full = helper || (kind === 'manifest' && params.get('full') === '1');
    const fullPath = path.join(dir, 'manifest-full.json');
    const helperPath = path.join(dir, HELPER_MANIFEST_NAME);
    const manifest = readJson(full && fs.existsSync(fullPath) ? fullPath
      : helper && fs.existsSync(helperPath) ? helperPath : path.join(dir, 'manifest.json'));
    if (kind === 'manifest') return json(manifest);
    if (!platform || !Object.hasOwn(KIT_FILES, platform) || params.getAll('platform').length !== 1) {
      return json({ error: 'bad-platform' }, 400);
    }
    const entry = manifest.packages.find(p => p.platform === platform);
    const allowed = status.packages.find(p => p.platform === platform && p.servable === true);
    if (!entry || !allowed || entry.sha256 !== allowed.sha256 || entry.size !== allowed.size || entry.version !== allowed.version || manifest.releaseId !== allowed.releaseId) {
      return json({ error: 'no-kit' }, 404);
    }
    const file = path.join(dir, KIT_FILES[platform]);
    // Reject symlinks and changed sizes; digest authorization comes from kit.cjs.
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size !== entry.size) return json({ error: 'no-kit' }, 404);
    return new Response(Readable.toWeb(fs.createReadStream(file)), { headers: {
      'Content-Type': 'application/octet-stream', 'Content-Length': String(stat.size),
      'Content-Disposition': `attachment; filename="${KIT_FILES[platform]}"`,
      'Cache-Control': 'no-store',
    } });
  } catch { return json({ error: 'no-kit' }, 404); }
}
module.exports = { kitResponse };
